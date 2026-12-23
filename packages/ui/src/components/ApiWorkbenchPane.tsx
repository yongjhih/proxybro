import { useEffect, useMemo, useState } from 'react';
import {
  buildEnvVariableMap,
  interpolateTemplate,
  toCurlCommand,
  type ApiAssertion,
  type ApiAssertionOperator,
  type ApiAssertionSource,
  type ApiCollection,
  type ApiCollectionRunResult,
  type ApiEnvVariable,
  type ApiEnvironment,
  type ApiHttpMethod,
  type ApiRequestItem,
  type ApiRunItemResult,
  type ApiVarExtractor,
  type WorkbenchAiSkillName,
  type WorkbenchAiSkillResult
} from '@proxybro/core';
import {
  CheckCircle2Icon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  PlayIcon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  SparklesIcon,
  Trash2Icon,
  Wand2Icon,
  XCircleIcon
} from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Separator } from './ui/separator';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';
import type { AppMessages } from '../i18n/messages';
import { cn } from '../lib/utils';

const HTTP_METHODS: readonly ApiHttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const ASSERTION_SOURCES: readonly ApiAssertionSource[] = ['status', 'latencyMs', 'header', 'jsonPath', 'bodyContains'];
const ASSERTION_OPERATORS: readonly ApiAssertionOperator[] = [
  'eq',
  'neq',
  'contains',
  'exists',
  'type',
  'matches',
  'gte',
  'lte'
];

export interface ApiWorkbenchPaneProps {
  readonly collections: readonly ApiCollection[];
  readonly environments: readonly ApiEnvironment[];
  readonly activeEnvironmentId: string | null;
  readonly draftRequest: ApiRequestItem;
  readonly activeCollectionId: string | null;
  readonly connected: boolean;
  readonly messages: AppMessages;
  readonly onChangeDraft: (next: ApiRequestItem) => void;
  readonly onSelectRequest: (collectionId: string, request: ApiRequestItem) => void;
  readonly onCreateCollection: (name: string) => Promise<ApiCollection | void>;
  readonly onDeleteCollection: (id: string) => Promise<void>;
  readonly onSaveRequest: (collectionId: string, request: ApiRequestItem) => Promise<void>;
  readonly onDeleteRequest: (collectionId: string, requestId: string) => Promise<void>;
  readonly onSelectEnvironment: (envId: string | null) => Promise<void>;
  readonly onUpsertEnvironment: (input: {
    readonly id?: string;
    readonly name: string;
    readonly variables: readonly ApiEnvVariable[];
  }) => Promise<ApiEnvironment | void>;
  readonly onSendRequest: (request: ApiRequestItem, viaProxy: boolean) => Promise<ApiRunItemResult>;
  readonly onRunCollection: (collectionId: string, viaProxy: boolean) => Promise<ApiCollectionRunResult>;
  readonly onImportSource: (source: string) => Promise<{ format: string; collection: ApiCollection }>;
  readonly onRunAiSkill: (input: {
    readonly skill: WorkbenchAiSkillName;
    readonly request: ApiRequestItem;
    readonly response?: ApiRunItemResult['response'];
    readonly missingVars?: readonly string[];
  }) => Promise<WorkbenchAiSkillResult>;
  readonly onCreateMockFromSuggestion: (
    mock: NonNullable<WorkbenchAiSkillResult['suggestedMock']>
  ) => Promise<void>;
}

interface HeaderRow {
  readonly key: string;
  readonly value: string;
}

function headersToRows(headers: Readonly<Record<string, string>>): HeaderRow[] {
  const entries = Object.entries(headers).map(([key, value]) => ({ key, value }));
  return entries.length > 0 ? entries : [{ key: '', value: '' }];
}

function rowsToHeaders(rows: readonly HeaderRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.key.trim()) out[r.key.trim()] = r.value;
  }
  return out;
}

function parseWbQueryRows(rawUrl: string): HeaderRow[] {
  const qIdx = rawUrl.indexOf('?');
  if (qIdx < 0) return [{ key: '', value: '' }];
  const search = rawUrl.slice(qIdx + 1);
  const params = new URLSearchParams(search);
  const rows: HeaderRow[] = [];
  params.forEach((value, key) => rows.push({ key, value }));
  return rows.length > 0 ? rows : [{ key: '', value: '' }];
}

function applyWbQueryRows(rawUrl: string, rows: readonly HeaderRow[]): string {
  const qIdx = rawUrl.indexOf('?');
  const base = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const params = new URLSearchParams();
  for (const r of rows) {
    if (r.key.trim()) params.append(r.key.trim(), r.value);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function ApiWorkbenchPane({
  collections,
  environments,
  activeEnvironmentId,
  draftRequest,
  activeCollectionId,
  connected,
  messages,
  onChangeDraft,
  onSelectRequest,
  onCreateCollection,
  onDeleteCollection,
  onSaveRequest,
  onDeleteRequest,
  onSelectEnvironment,
  onUpsertEnvironment,
  onSendRequest,
  onRunCollection,
  onImportSource,
  onRunAiSkill,
  onCreateMockFromSuggestion
}: ApiWorkbenchPaneProps) {
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>(() => headersToRows(draftRequest.headers));
  const [queryRows, setQueryRows] = useState<HeaderRow[]>(() => parseWbQueryRows(draftRequest.url));
  const [viaProxy, setViaProxy] = useState(true);
  const [sending, setSending] = useState(false);
  const [runningColId, setRunningColId] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<ApiRunItemResult | null>(null);
  const [collectionRun, setCollectionRun] = useState<ApiCollectionRunResult | null>(null);
  const [newColName, setNewColName] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [showEnvEditor, setShowEnvEditor] = useState(false);
  const [envDraftName, setEnvDraftName] = useState('Local');
  const [envDraftVars, setEnvDraftVars] = useState<ApiEnvVariable[]>([
    { key: 'baseUrl', value: 'http://127.0.0.1:8888', enabled: true }
  ]);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<number, boolean>>({});
  const [aiResult, setAiResult] = useState<WorkbenchAiSkillResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    setHeaderRows(headersToRows(draftRequest.headers));
    setQueryRows(parseWbQueryRows(draftRequest.url));
  }, [draftRequest.id, draftRequest.headers, draftRequest.url]);

  const activeEnv = useMemo(
    () => environments.find((e) => e.id === activeEnvironmentId) ?? null,
    [environments, activeEnvironmentId]
  );

  const envMap = useMemo(() => buildEnvVariableMap(activeEnv), [activeEnv]);
  const urlPreview = useMemo(() => interpolateTemplate(draftRequest.url, envMap), [draftRequest.url, envMap]);

  const updateHeaders = (nextRows: HeaderRow[]) => {
    setHeaderRows(nextRows);
    onChangeDraft({ ...draftRequest, headers: rowsToHeaders(nextRows) });
  };

  const updateQueryRows = (nextRows: HeaderRow[]) => {
    setQueryRows(nextRows);
    onChangeDraft({ ...draftRequest, url: applyWbQueryRows(draftRequest.url, nextRows) });
  };

  const handleSend = async () => {
    setSending(true);
    setCollectionRun(null);
    try {
      const res = await onSendRequest(draftRequest, viaProxy);
      setLastRun(res);
    } finally {
      setSending(false);
    }
  };

  const handleSave = async () => {
    let targetColId = activeCollectionId ?? collections[0]?.id ?? null;
    if (!targetColId) {
      const created = await onCreateCollection('Default Collection');
      targetColId = created?.id ?? 'col-default';
    }
    await onSaveRequest(targetColId, draftRequest);
    setSaveNotice(messages.workbenchSaved);
    setTimeout(() => setSaveNotice(null), 1600);
  };

  const handleRunAiSkill = async (skill: WorkbenchAiSkillName) => {
    setAiBusy(true);
    try {
      const res = await onRunAiSkill({
        skill,
        request: draftRequest,
        ...(lastRun?.response ? { response: lastRun.response } : {}),
        ...(urlPreview.missingVars.length > 0 ? { missingVars: urlPreview.missingVars } : {})
      });
      setAiResult(res);
    } finally {
      setAiBusy(false);
    }
  };

  const handleApplyAiSuggestion = async () => {
    if (!aiResult) return;
    if (aiResult.suggestedAssertions && aiResult.suggestedAssertions.length > 0) {
      onChangeDraft({ ...draftRequest, assertions: aiResult.suggestedAssertions });
    }
    if (aiResult.suggestedRequest) {
      const next: ApiRequestItem = {
        ...draftRequest,
        ...aiResult.suggestedRequest,
        headers: aiResult.suggestedRequest.headers ?? draftRequest.headers
      };
      onChangeDraft(next);
      setHeaderRows(headersToRows(next.headers));
    }
    if (aiResult.suggestedEnvVars && aiResult.suggestedEnvVars.length > 0) {
      const existingVars = activeEnv ? [...activeEnv.variables] : [];
      for (const v of aiResult.suggestedEnvVars) {
        const idx = existingVars.findIndex((e) => e.key === v.key);
        if (idx >= 0) existingVars[idx] = v;
        else existingVars.push(v);
      }
      await onUpsertEnvironment({
        ...(activeEnv ? { id: activeEnv.id } : {}),
        name: activeEnv?.name ?? 'Default Env',
        variables: existingVars
      });
    }
    if (aiResult.suggestedMock) {
      await onCreateMockFromSuggestion(aiResult.suggestedMock);
    }
    setSaveNotice(messages.workbenchAiApplied);
    setTimeout(() => setSaveNotice(null), 1800);
  };

  const openEnvEditor = (env: ApiEnvironment | null) => {
    if (env) {
      setEnvDraftName(env.name);
      setEnvDraftVars(env.variables.length > 0 ? [...env.variables] : [{ key: '', value: '', enabled: true }]);
    } else {
      setEnvDraftName('Staging');
      setEnvDraftVars([{ key: 'baseUrl', value: 'https://api.example.com', enabled: true }]);
    }
    setRevealedSecrets({});
    setShowEnvEditor(true);
  };

  const addAssertion = () => {
    const next: ApiAssertion = {
      id: `a-${Date.now().toString(36)}`,
      name: 'Status is 200',
      source: 'status',
      operator: 'eq',
      expected: '200',
      enabled: true
    };
    onChangeDraft({ ...draftRequest, assertions: [...draftRequest.assertions, next] });
  };

  const addExtractor = () => {
    const next: ApiVarExtractor = {
      id: `ex-${Date.now().toString(36)}`,
      variableKey: 'authToken',
      source: 'jsonPath',
      path: '$.token',
      secret: true
    };
    onChangeDraft({ ...draftRequest, extractors: [...draftRequest.extractors, next] });
  };

  const formattedResponseBody = useMemo(() => {
    const raw = lastRun?.response?.body ?? '';
    if (!raw) return '';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }, [lastRun?.response?.body]);

  return (
    <div
      data-testid="api-workbench-pane"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background md:flex-row"
    >
      {/* Left Rail: Environments + Collections Tree + Importer */}
      <aside className="flex w-full shrink-0 flex-col gap-2.5 overflow-y-auto border-b bg-sidebar p-3 text-xs md:w-64 md:border-r md:border-b-0 lg:w-72">
        {/* Environment Switcher */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sidebar-foreground">{messages.workbenchEnvs}</span>
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant="ghost"
                data-testid="workbench-edit-env-btn"
                onClick={() => openEnvEditor(activeEnv)}
              >
                {activeEnv ? messages.workbenchEditEnv : messages.workbenchNewEnv}
              </Button>
            </div>
          </div>
          <select
            aria-label={messages.workbenchEnvs}
            data-testid="workbench-env-select"
            value={activeEnvironmentId ?? ''}
            onChange={(e) => void onSelectEnvironment(e.target.value || null)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="">{messages.workbenchNoEnv}</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name} ({env.variables.length})
              </option>
            ))}
          </select>

          {showEnvEditor && (
            <div
              data-testid="workbench-env-editor"
              className="flex flex-col gap-2 rounded-md border bg-card p-2.5"
            >
              <Input
                value={envDraftName}
                onChange={(e) => setEnvDraftName(e.target.value)}
                placeholder="Environment name"
                className="h-7 text-xs"
              />
              {envDraftVars.map((v, idx) => {
                const shown = !v.secret || Boolean(revealedSecrets[idx]);
                return (
                  <div key={idx} className="flex items-center gap-1">
                    <Input
                      value={v.key}
                      onChange={(e) =>
                        setEnvDraftVars((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, key: e.target.value } : row))
                        )
                      }
                      placeholder="key"
                      className="h-7 w-24 font-mono text-[11px]"
                    />
                    <Input
                      type={shown ? 'text' : 'password'}
                      value={v.value}
                      onChange={(e) =>
                        setEnvDraftVars((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row))
                        )
                      }
                      placeholder="value"
                      className="h-7 min-w-0 flex-1 font-mono text-[11px]"
                    />
                    {v.secret && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={shown ? messages.hideSecret : messages.revealSecret}
                        onClick={() => setRevealedSecrets((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                      >
                        {shown ? <EyeOffIcon /> : <EyeIcon />}
                      </Button>
                    )}
                    <Button
                      size="icon-xs"
                      variant={v.secret ? 'secondary' : 'ghost'}
                      title="Secret"
                      aria-label="Toggle secret"
                      onClick={() =>
                        setEnvDraftVars((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, secret: !row.secret } : row))
                        )
                      }
                    >
                      *
                    </Button>
                  </div>
                );
              })}
              <div className="flex items-center justify-between gap-1">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setEnvDraftVars((prev) => [...prev, { key: '', value: '', enabled: true }])}
                >
                  <PlusIcon data-icon="inline-start" />
                  Var
                </Button>
                <div className="flex items-center gap-1">
                  <Button size="xs" variant="ghost" onClick={() => setShowEnvEditor(false)}>
                    {messages.cancel}
                  </Button>
                  <Button
                    size="xs"
                    data-testid="workbench-save-env-btn"
                    onClick={async () => {
                      await onUpsertEnvironment({
                        ...(activeEnv && activeEnv.name === envDraftName ? { id: activeEnv.id } : {}),
                        name: envDraftName,
                        variables: envDraftVars.filter((r) => r.key.trim())
                      });
                      setShowEnvEditor(false);
                    }}
                  >
                    {messages.save}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <Separator />

        {/* Collections Header + Import Toggle */}
        <div className="flex items-center justify-between gap-1">
          <span className="font-semibold text-sidebar-foreground">{messages.workbenchCollections}</span>
          <Button
            size="xs"
            variant="outline"
            data-testid="workbench-toggle-import-btn"
            onClick={() => {
              setShowImport((v) => !v);
              setImportMsg(null);
            }}
          >
            <DownloadIcon data-icon="inline-start" />
            {messages.workbenchImport}
          </Button>
        </div>

        {showImport && (
          <div data-testid="workbench-import-panel" className="flex flex-col gap-1.5 rounded-md border bg-card p-2">
            <Textarea
              data-testid="workbench-import-textarea"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={messages.workbenchImportPlaceholder}
              rows={4}
              className="font-mono text-[11px]"
            />
            {importMsg && <p className="text-[11px] text-status-err">{importMsg}</p>}
            <div className="flex justify-end gap-1">
              <Button size="xs" variant="ghost" onClick={() => setShowImport(false)}>
                {messages.cancel}
              </Button>
              <Button
                size="xs"
                data-testid="workbench-import-submit-btn"
                onClick={async () => {
                  try {
                    setImportMsg(null);
                    const res = await onImportSource(importText);
                    if (res.collection.requests[0]) {
                      onSelectRequest(res.collection.id, res.collection.requests[0]);
                    }
                    setImportText('');
                    setShowImport(false);
                  } catch (err) {
                    setImportMsg(err instanceof Error ? err.message : String(err));
                  }
                }}
              >
                {messages.workbenchImportAction}
              </Button>
            </div>
          </div>
        )}

        {/* Quick Create Collection */}
        <div className="flex items-center gap-1">
          <Input
            data-testid="workbench-new-collection-input"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder={messages.workbenchNewCollectionPlaceholder}
            className="h-7 bg-background text-xs"
          />
          <Button
            size="icon-xs"
            variant="outline"
            aria-label={messages.workbenchNewCollectionPlaceholder}
            data-testid="workbench-create-collection-btn"
            onClick={async () => {
              const name = newColName.trim() || 'API Collection';
              await onCreateCollection(name);
              setNewColName('');
            }}
          >
            <PlusIcon />
          </Button>
        </div>

        {/* Collections List */}
        <div className="flex flex-1 flex-col gap-2">
          {collections.length === 0 ? (
            <p className="rounded-md border border-dashed p-3 text-center text-[11px] text-muted-foreground">
              {messages.workbenchEmptyCollections}
            </p>
          ) : (
            collections.map((col) => (
              <div
                key={col.id}
                data-testid={`workbench-collection-${col.id}`}
                className="flex flex-col gap-1 rounded-md border bg-card p-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <FolderIcon className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">{col.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">({col.requests.length})</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      title={messages.workbenchRunCollection}
                      aria-label={messages.workbenchRunCollection}
                      data-testid={`workbench-run-col-${col.id}`}
                      disabled={runningColId === col.id || col.requests.length === 0}
                      onClick={async () => {
                        setRunningColId(col.id);
                        try {
                          const run = await onRunCollection(col.id, viaProxy);
                          setCollectionRun(run);
                        } finally {
                          setRunningColId(null);
                        }
                      }}
                    >
                      <PlayIcon className="text-status-ok" />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Delete ${col.name}`}
                      onClick={() => void onDeleteCollection(col.id)}
                    >
                      <Trash2Icon className="text-muted-foreground" />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-col gap-0.5 pl-1">
                  {col.requests.map((req) => {
                    const active = req.id === draftRequest.id;
                    return (
                      <div key={req.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectRequest(col.id, req)}
                          className={cn(
                            'flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] transition-colors',
                            active ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
                          )}
                        >
                          <span className="shrink-0 font-mono text-[10px] font-semibold">{req.method}</span>
                          <span className="truncate">{req.name}</span>
                        </button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Delete ${req.name}`}
                          onClick={() => void onDeleteRequest(col.id, req.id)}
                        >
                          <Trash2Icon className="size-3 text-muted-foreground" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Right Area: Request Composer + AI Skills Bar + Response & Assertions */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Request URL & Action Bar */}
        <div className="flex flex-col gap-2 border-b bg-card p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              aria-label="Request name"
              value={draftRequest.name}
              onChange={(e) => onChangeDraft({ ...draftRequest, name: e.target.value })}
              className="h-7 w-48 text-xs font-medium"
              placeholder="Request name"
            />
            <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>{messages.workbenchViaProxy}</span>
              <Switch checked={viaProxy} onCheckedChange={setViaProxy} />
            </label>
            <Button
              size="xs"
              variant="outline"
              data-testid="workbench-copy-curl-btn"
              onClick={async () => {
                const curl = toCurlCommand(draftRequest, envMap);
                try {
                  await navigator.clipboard?.writeText(curl);
                } catch {}
                setCopiedCurl(true);
                setTimeout(() => setCopiedCurl(false), 1500);
              }}
            >
              <CopyIcon data-icon="inline-start" />
              {copiedCurl ? messages.copiedLink : 'cURL'}
            </Button>
            <Button size="xs" variant="outline" data-testid="workbench-save-request-btn" onClick={() => void handleSave()}>
              <SaveIcon data-icon="inline-start" />
              {saveNotice ?? messages.save}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="HTTP Method"
              data-testid="workbench-method-select"
              value={draftRequest.method}
              onChange={(e) => onChangeDraft({ ...draftRequest, method: e.target.value as ApiHttpMethod })}
              className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs font-semibold text-foreground"
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <Input
              aria-label="Request URL"
              data-testid="workbench-url-input"
              value={draftRequest.url}
              onChange={(e) => onChangeDraft({ ...draftRequest, url: e.target.value })}
              placeholder="{{baseUrl}}/v1/endpoint"
              className="h-8 min-w-52 flex-1 font-mono text-xs"
            />
            <Button
              size="sm"
              disabled={sending || !draftRequest.url.trim()}
              data-testid="workbench-send-btn"
              onClick={() => void handleSend()}
            >
              <SendIcon data-icon="inline-start" />
              {sending ? messages.workbenchSending : messages.workbenchSend}
            </Button>
          </div>

          {draftRequest.url.includes('{{') && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <span className="truncate font-mono">→ {urlPreview.rendered}</span>
              {urlPreview.missingVars.length > 0 && (
                <Badge variant="outline" className="text-[10px] text-status-warn">
                  Missing: {urlPreview.missingVars.join(', ')}
                </Badge>
              )}
            </div>
          )}

          {/* Postman Agent Mode / Postbot-Style AI Skills Strip */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-sidebar/60 px-2.5 py-1.5 text-xs">
            <span className="flex items-center gap-1 font-semibold text-primary">
              <SparklesIcon className="size-3.5" />
              {messages.workbenchAiSkills}
            </span>
            {(
              [
                { id: 'gen-tests', label: '/gen-tests' },
                { id: 'parameterize', label: '/parameterize' },
                { id: 'diagnose', label: '/diagnose' },
                { id: 'to-mock', label: '/to-mock' }
              ] as const
            ).map((s) => (
              <Button
                key={s.id}
                size="xs"
                variant="outline"
                disabled={aiBusy}
                data-testid={`workbench-ai-skill-${s.id}`}
                onClick={() => void handleRunAiSkill(s.id)}
                className="font-mono text-[11px]"
              >
                <Wand2Icon data-icon="inline-start" className="size-3" />
                {s.label}
              </Button>
            ))}
            {!connected && (
              <span className="ml-auto text-[10px] text-muted-foreground">{messages.previewMode}</span>
            )}
          </div>

          {aiResult && (
            <div
              data-testid="workbench-ai-result"
              className="flex flex-col gap-1.5 rounded-md border border-primary/40 bg-primary/5 p-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-foreground">{aiResult.summary}</p>
                <div className="flex shrink-0 items-center gap-1">
                  {(aiResult.suggestedAssertions ||
                    aiResult.suggestedRequest ||
                    aiResult.suggestedEnvVars?.length ||
                    aiResult.suggestedMock) && (
                    <Button
                      size="xs"
                      data-testid="workbench-ai-apply-btn"
                      onClick={() => void handleApplyAiSuggestion()}
                    >
                      {messages.workbenchAiApply}
                    </Button>
                  )}
                  <Button size="xs" variant="ghost" onClick={() => setAiResult(null)}>
                    ×
                  </Button>
                </div>
              </div>
              {aiResult.findings && aiResult.findings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {aiResult.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Split Editor (Top/Left) + Response/Runner Results (Bottom/Right) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y overflow-hidden lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          {/* Request Tabs */}
          <div className="flex min-h-0 flex-col overflow-hidden p-3">
            <Tabs defaultValue="body" className="flex min-h-0 flex-1 flex-col">
              <TabsList className="w-fit shrink-0">
                <TabsTrigger value="params">
                  {messages.workbenchParams} ({queryRows.filter((q) => q.key.trim()).length})
                </TabsTrigger>
                <TabsTrigger value="body">{messages.tabBody}</TabsTrigger>
                <TabsTrigger value="headers">
                  {messages.tabHeaders} ({Object.keys(draftRequest.headers).length})
                </TabsTrigger>
                <TabsTrigger value="tests">
                  {messages.workbenchAssertions} ({draftRequest.assertions.length})
                </TabsTrigger>
                <TabsTrigger value="extractors">
                  {messages.workbenchExtractors} ({draftRequest.extractors.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="params" className="mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
                {queryRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <Input
                      value={row.key}
                      onChange={(e) =>
                        updateQueryRows(queryRows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                      }
                      placeholder="param"
                      className="h-7 w-40 font-mono text-xs"
                    />
                    <Input
                      value={row.value}
                      onChange={(e) =>
                        updateQueryRows(queryRows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                      }
                      placeholder="value or {{var}}"
                      className="h-7 flex-1 font-mono text-xs"
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Remove param"
                      onClick={() => updateQueryRows(queryRows.filter((_, i) => i !== idx))}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
                <Button
                  size="xs"
                  variant="outline"
                  className="w-fit"
                  onClick={() => updateQueryRows([...queryRows, { key: '', value: '' }])}
                >
                  <PlusIcon data-icon="inline-start" />
                  Param
                </Button>
              </TabsContent>

              <TabsContent value="body" className="mt-2 flex min-h-0 flex-1 flex-col">
                <Textarea
                  data-testid="workbench-body-textarea"
                  value={draftRequest.body ?? ''}
                  onChange={(e) => onChangeDraft({ ...draftRequest, body: e.target.value })}
                  placeholder='{"key": "value"}'
                  className="min-h-40 flex-1 resize-none font-mono text-xs"
                />
              </TabsContent>

              <TabsContent value="headers" className="mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
                {headerRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <Input
                      value={row.key}
                      onChange={(e) =>
                        updateHeaders(headerRows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                      }
                      placeholder="Header-Name"
                      className="h-7 w-40 font-mono text-xs"
                    />
                    <Input
                      value={row.value}
                      onChange={(e) =>
                        updateHeaders(headerRows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                      }
                      placeholder="value or {{var}}"
                      className="h-7 flex-1 font-mono text-xs"
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Remove header"
                      onClick={() => updateHeaders(headerRows.filter((_, i) => i !== idx))}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
                <Button
                  size="xs"
                  variant="outline"
                  className="w-fit"
                  onClick={() => updateHeaders([...headerRows, { key: '', value: '' }])}
                >
                  <PlusIcon data-icon="inline-start" />
                  Header
                </Button>
              </TabsContent>

              <TabsContent value="tests" className="mt-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {draftRequest.assertions.map((a, idx) => (
                  <div key={a.id} className="flex flex-wrap items-center gap-1 rounded-md border bg-card p-1.5 text-xs">
                    <select
                      aria-label="Assertion source"
                      value={a.source}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draftRequest,
                          assertions: draftRequest.assertions.map((row, i) =>
                            i === idx ? { ...row, source: e.target.value as ApiAssertionSource } : row
                          )
                        })
                      }
                      className="h-7 rounded border bg-background px-1.5 text-[11px]"
                    >
                      {ASSERTION_SOURCES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    {(a.source === 'header' || a.source === 'jsonPath') && (
                      <Input
                        value={a.target ?? ''}
                        onChange={(e) =>
                          onChangeDraft({
                            ...draftRequest,
                            assertions: draftRequest.assertions.map((row, i) =>
                              i === idx ? { ...row, target: e.target.value } : row
                            )
                          })
                        }
                        placeholder={a.source === 'jsonPath' ? '$.id' : 'content-type'}
                        className="h-7 w-28 font-mono text-[11px]"
                      />
                    )}
                    <select
                      aria-label="Assertion operator"
                      value={a.operator}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draftRequest,
                          assertions: draftRequest.assertions.map((row, i) =>
                            i === idx ? { ...row, operator: e.target.value as ApiAssertionOperator } : row
                          )
                        })
                      }
                      className="h-7 rounded border bg-background px-1.5 font-mono text-[11px]"
                    >
                      {ASSERTION_OPERATORS.map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </select>
                    {a.operator !== 'exists' && (
                      <Input
                        value={a.expected ?? ''}
                        onChange={(e) =>
                          onChangeDraft({
                            ...draftRequest,
                            assertions: draftRequest.assertions.map((row, i) =>
                              i === idx ? { ...row, expected: e.target.value } : row
                            )
                          })
                        }
                        placeholder="expected"
                        className="h-7 min-w-20 flex-1 font-mono text-[11px]"
                      />
                    )}
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Remove assertion"
                      onClick={() =>
                        onChangeDraft({
                          ...draftRequest,
                          assertions: draftRequest.assertions.filter((_, i) => i !== idx)
                        })
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
                <Button size="xs" variant="outline" className="w-fit" onClick={addAssertion}>
                  <PlusIcon data-icon="inline-start" />
                  {messages.workbenchAddAssertion}
                </Button>
              </TabsContent>

              <TabsContent value="extractors" className="mt-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {draftRequest.extractors.map((ex, idx) => (
                  <div key={ex.id} className="flex flex-wrap items-center gap-1 rounded-md border bg-card p-1.5 text-xs">
                    <Input
                      value={ex.variableKey}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draftRequest,
                          extractors: draftRequest.extractors.map((row, i) =>
                            i === idx ? { ...row, variableKey: e.target.value } : row
                          )
                        })
                      }
                      placeholder="varName"
                      className="h-7 w-28 font-mono text-[11px]"
                    />
                    <select
                      aria-label="Extractor source"
                      value={ex.source}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draftRequest,
                          extractors: draftRequest.extractors.map((row, i) =>
                            i === idx ? { ...row, source: e.target.value as 'jsonPath' | 'header' } : row
                          )
                        })
                      }
                      className="h-7 rounded border bg-background px-1.5 text-[11px]"
                    >
                      <option value="jsonPath">jsonPath</option>
                      <option value="header">header</option>
                    </select>
                    <Input
                      value={ex.path}
                      onChange={(e) =>
                        onChangeDraft({
                          ...draftRequest,
                          extractors: draftRequest.extractors.map((row, i) =>
                            i === idx ? { ...row, path: e.target.value } : row
                          )
                        })
                      }
                      placeholder="$.token"
                      className="h-7 min-w-28 flex-1 font-mono text-[11px]"
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Remove extractor"
                      onClick={() =>
                        onChangeDraft({
                          ...draftRequest,
                          extractors: draftRequest.extractors.filter((_, i) => i !== idx)
                        })
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
                <Button size="xs" variant="outline" className="w-fit" onClick={addExtractor}>
                  <PlusIcon data-icon="inline-start" />
                  {messages.workbenchAddExtractor}
                </Button>
              </TabsContent>
            </Tabs>
          </div>

          {/* Response & Collection Runner Results */}
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto bg-card/50 p-3 text-xs">
            {collectionRun ? (
              <div data-testid="workbench-collection-run-results" className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{collectionRun.collectionName}</span>
                  <Badge
                    variant="outline"
                    className={cn(
                      'font-mono text-[11px]',
                      collectionRun.passed ? 'text-status-ok' : 'text-status-err'
                    )}
                  >
                    {collectionRun.passedRequests}/{collectionRun.totalRequests} requests ·{' '}
                    {collectionRun.passedAssertions}/{collectionRun.totalAssertions} assertions
                  </Badge>
                </div>
                {collectionRun.items.map((item) => (
                  <div key={item.requestId} className="rounded-md border bg-card p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium">
                        {item.passed ? (
                          <CheckCircle2Icon className="size-3.5 text-status-ok" />
                        ) : (
                          <XCircleIcon className="size-3.5 text-status-err" />
                        )}
                        <span className="font-mono">{item.method}</span> {item.requestName}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {item.response ? `${item.response.status} · ${item.durationMs}ms` : item.error}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : lastRun ? (
              <div data-testid="workbench-response-panel" className="flex min-h-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {lastRun.response ? (
                    <>
                      <Badge
                        variant="outline"
                        className={cn(
                          'font-mono',
                          lastRun.response.status < 400 ? 'text-status-ok' : 'text-status-err'
                        )}
                      >
                        {lastRun.response.status} {lastRun.response.statusText}
                      </Badge>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {lastRun.durationMs} ms · {lastRun.response.byteLength} B
                      </span>
                    </>
                  ) : (
                    <Badge variant="outline" className="text-status-err">
                      {lastRun.error ?? 'Error'}
                    </Badge>
                  )}
                </div>

                {lastRun.assertions.length > 0 && (
                  <div className="flex flex-col gap-1 rounded-md border bg-card p-2">
                    {lastRun.assertions.map((ar) => (
                      <div key={ar.assertionId} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5">
                          {ar.passed ? (
                            <CheckCircle2Icon className="size-3.5 text-status-ok" />
                          ) : (
                            <XCircleIcon className="size-3.5 text-status-err" />
                          )}
                          {ar.name}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {ar.passed ? ar.actual : ar.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {Object.keys(lastRun.extractedVars).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    {Object.entries(lastRun.extractedVars).map(([k, v]) => (
                      <Badge key={k} variant="secondary" className="font-mono text-[10px]">
                        {`{{${k}}}`} = {v.slice(0, 24)}
                      </Badge>
                    ))}
                  </div>
                )}

                <pre className="min-h-36 flex-1 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs leading-relaxed">
                  {formattedResponseBody || lastRun.error || '—'}
                </pre>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-center text-muted-foreground">
                <p className="max-w-xs">{messages.workbenchEmptyResponse}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
