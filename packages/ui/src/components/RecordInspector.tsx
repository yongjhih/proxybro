import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isSensitiveHeader,
  maskSecretValue,
  type StreamCloseMode,
  type TrafficRecord
} from '@proxybro/core';
import {
  ArchiveIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  PlusIcon,
  RadioIcon,
  RefreshCwIcon,
  SendIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
  UnplugIcon
} from 'lucide-react';
import { BodyViewerEditor } from './BodyViewerEditor';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Separator } from './ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';
import type { AppMessages } from '../i18n/messages';

export interface ResendOverrides {
  readonly method?: string;
  readonly url?: string;
  readonly headers?: Record<string, string | string[]>;
  readonly body?: string;
}

interface EditableKvRow {
  readonly key: string;
  readonly value: string;
  readonly enabled: boolean;
}

const RESEND_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

function parseQueryRowsFromUrl(rawUrl: string): EditableKvRow[] {
  try {
    const parsed = new URL(rawUrl);
    const out: EditableKvRow[] = [];
    parsed.searchParams.forEach((value, key) => {
      out.push({ key, value, enabled: true });
    });
    return out;
  } catch {
    return [];
  }
}

function applyQueryRowsToUrl(rawUrl: string, rows: readonly EditableKvRow[]): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.search = '';
    for (const r of rows) {
      if (r.enabled && r.key.trim()) {
        parsed.searchParams.append(r.key.trim(), r.value);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function headersToEditableRows(headers: Record<string, string | string[]>): EditableKvRow[] {
  const out: EditableKvRow[] = [];
  for (const [key, rawVal] of Object.entries(headers)) {
    const lk = key.toLowerCase();
    if (lk === 'host' || lk === 'content-length') continue;
    out.push({ key, value: Array.isArray(rawVal) ? rawVal.join(', ') : rawVal, enabled: true });
  }
  return out;
}

interface RecordInspectorProps {
  readonly record?: TrafficRecord;
  readonly selectedFrameId?: string;
  readonly onSelectFrame?: (frameId?: string) => void;
  readonly onJumpToSelected?: () => void;
  readonly vimMode?: boolean;
  readonly onToggleVimMode?: () => void;
  readonly messages: AppMessages;
  readonly onOpenMockEditor?: (mockId?: string) => void;
  readonly onSaveDirectMock?: (
    record: TrafficRecord,
    params: { readonly body: string; readonly status: number }
  ) => Promise<string | void>;
  readonly onResend: (record: TrafficRecord, overrides?: ResendOverrides) => void;
  readonly onOpenInWorkbench?: (record: TrafficRecord) => void;
  readonly onToggleArchive: (record: TrafficRecord) => void;
  readonly onDelete: (record: TrafficRecord) => void;
  readonly onSendStream: (recordId: string, direction: 'in' | 'out', data: string) => void;
  readonly onCloseStream: (recordId: string, mode: StreamCloseMode) => void;
}

function HeaderSection({
  title,
  headers,
  messages
}: {
  title: string;
  headers: Record<string, string | string[]>;
  messages: AppMessages;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const entries = Object.entries(headers);

  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-foreground">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <div className="divide-y rounded-md border bg-card">
          {entries.map(([key, rawVal]) => {
            const val = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
            const sensitive = isSensitiveHeader(key);
            const isShown = Boolean(revealed[key]);
            return (
              <div key={key} className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-xs">
                <span className="shrink-0 font-mono font-medium text-muted-foreground">{key}</span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="break-all font-mono text-foreground">
                    {sensitive && !isShown ? maskSecretValue(val) : val}
                  </span>
                  {sensitive && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={isShown ? messages.hideSecret : messages.revealSecret}
                      title={isShown ? messages.hideSecret : messages.revealSecret}
                      onClick={() => setRevealed((prev) => ({ ...prev, [key]: !prev[key] }))}
                    >
                      {isShown ? <EyeOffIcon /> : <EyeIcon />}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RecordInspector({
  record,
  selectedFrameId,
  onSelectFrame,
  onJumpToSelected,
  vimMode,
  onToggleVimMode,
  messages,
  onOpenMockEditor,
  onSaveDirectMock,
  onResend,
  onOpenInWorkbench,
  onToggleArchive,
  onDelete,
  onSendStream,
  onCloseStream
}: RecordInspectorProps) {
  const [injectText, setInjectText] = useState('');
  const isStreamRecord = record?.kind === 'ws' || record?.kind === 'sse';
  const [activeTab, setActiveTab] = useState<string>(isStreamRecord ? 'stream' : 'body');
  const [addingMock, setAddingMock] = useState(false);
  const [addedMockId, setAddedMockId] = useState<string | null>(null);
  const [editResendOpen, setEditResendOpen] = useState(false);
  const [resendMethod, setResendMethod] = useState('GET');
  const [resendUrl, setResendUrl] = useState('');
  const [resendQueryRows, setResendQueryRows] = useState<EditableKvRow[]>([]);
  const [resendHeaderRows, setResendHeaderRows] = useState<EditableKvRow[]>([]);
  const [resendBody, setResendBody] = useState('');
  const editedDraftRef = useRef<{ body: string; status: number } | null>(null);

  useEffect(() => {
    if (!record) return;
    setActiveTab(record.kind === 'ws' || record.kind === 'sse' ? 'stream' : 'body');
    setAddedMockId(null);
    setEditResendOpen(false);
    editedDraftRef.current = {
      body: record.responseBody?.content ?? '',
      status: record.status ?? 200
    };
  }, [record?.id, record?.kind, selectedFrameId]);

  const openEditResend = () => {
    if (!record) return;
    setResendMethod(record.method.toUpperCase());
    setResendUrl(record.url);
    setResendQueryRows(parseQueryRowsFromUrl(record.url));
    setResendHeaderRows(headersToEditableRows(record.requestHeaders));
    setResendBody(record.requestBody?.content ?? '');
    setEditResendOpen((prev) => !prev);
  };

  const handleResendUrlChange = (nextUrl: string) => {
    setResendUrl(nextUrl);
    setResendQueryRows(parseQueryRowsFromUrl(nextUrl));
  };

  const handleResendQueryRowsChange = (nextRows: EditableKvRow[]) => {
    setResendQueryRows(nextRows);
    setResendUrl((cur) => applyQueryRowsToUrl(cur, nextRows));
  };

  const handleSubmitEditedResend = () => {
    if (!record) return;
    const headers: Record<string, string> = {};
    for (const row of resendHeaderRows) {
      if (row.enabled && row.key.trim()) {
        headers[row.key.trim()] = row.value;
      }
    }
    const finalUrl = applyQueryRowsToUrl(resendUrl.trim() || record.url, resendQueryRows);
    onResend(record, {
      method: resendMethod,
      url: finalUrl,
      headers,
      ...(resendMethod !== 'GET' && resendMethod !== 'HEAD' ? { body: resendBody } : {})
    });
    setEditResendOpen(false);
  };

  const handleDraftChange = useCallback((params: { readonly body: string; readonly status: number }) => {
    editedDraftRef.current = { body: params.body, status: params.status };
  }, []);

  const handleDirectAddMock = async () => {
    if (!record || !onSaveDirectMock) return;
    setAddingMock(true);
    try {
      const payload = editedDraftRef.current ?? {
        body: record.responseBody?.content ?? '',
        status: record.status ?? 200
      };
      const createdId = await onSaveDirectMock(record, payload);
      setAddedMockId(typeof createdId === 'string' ? createdId : 'created');
    } finally {
      setAddingMock(false);
    }
  };

  if (!record) {
    return (
      <aside className="flex min-h-0 flex-1 items-center justify-center bg-card p-6 text-center">
        <p className="max-w-xs text-xs text-muted-foreground">{messages.selectRecordHint}</p>
      </aside>
    );
  }

  const totalTiming = Math.max(1, record.timing.totalMs);
  const waitPct = Math.round((record.timing.waitingMs / totalTiming) * 100);
  const dlPct = Math.max(0, 100 - waitPct);
  const isStream = record.kind === 'ws' || record.kind === 'sse';

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="flex flex-col gap-2 border-b px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              {record.seq !== undefined &&
                (onJumpToSelected ? (
                  <button
                    type="button"
                    data-testid="inspector-record-seq"
                    title={messages.jumpToSelected}
                    onClick={onJumpToSelected}
                    className="inline-flex h-5 cursor-pointer items-center rounded-full border border-border px-2 font-mono text-[11px] font-medium text-primary tabular-nums transition-colors hover:border-primary/60 hover:bg-primary/10"
                  >
                    #{record.seq}
                  </button>
                ) : (
                  <Badge variant="outline" data-testid="inspector-record-seq" className="font-mono text-[11px] text-primary tabular-nums">
                    #{record.seq}
                  </Badge>
                ))}
              <Badge variant="secondary" className="font-mono text-[11px]">
                {record.method}
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {record.error ? 'ERR' : (record.status ?? '…')}
              </Badge>
              <span className="text-xs text-muted-foreground">{record.client.label}</span>
            </div>
            <p className="truncate font-mono text-xs text-foreground" title={record.url}>
              {record.url}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            disabled={addingMock}
            data-testid="inspector-direct-mock-btn"
            onClick={() => void handleDirectAddMock()}
          >
            {addedMockId ? <CheckIcon data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
            {addedMockId ? messages.bodySavedToMock : messages.actionMockFromResponse}
          </Button>
          {addedMockId && onOpenMockEditor && (
            <Button
              size="xs"
              variant="outline"
              data-testid="inspector-edit-created-mock-btn"
              onClick={() => onOpenMockEditor(addedMockId === 'created' ? undefined : addedMockId)}
            >
              <PencilIcon data-icon="inline-start" />
              {messages.editMock}
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => onResend(record)}>
            <RefreshCwIcon data-icon="inline-start" />
            {messages.actionResend}
          </Button>
          <Button
            size="xs"
            variant={editResendOpen ? 'secondary' : 'outline'}
            data-testid="inspector-edit-resend-btn"
            onClick={openEditResend}
          >
            <SlidersHorizontalIcon data-icon="inline-start" />
            {messages.actionEditResend}
          </Button>
          {onOpenInWorkbench && (
            <Button
              size="xs"
              variant="outline"
              data-testid="inspector-open-workbench-btn"
              onClick={() => onOpenInWorkbench(record)}
            >
              <SendIcon data-icon="inline-start" />
              {messages.actionOpenInWorkbench}
            </Button>
          )}
          {record.archived && (
            <>
              <Button size="xs" variant="outline" onClick={() => onToggleArchive(record)}>
                <ArchiveIcon data-icon="inline-start" />
                {messages.actionUnarchive}
              </Button>
              <Button size="xs" variant="destructive" onClick={() => onDelete(record)}>
                <Trash2Icon data-icon="inline-start" />
                {messages.actionDelete}
              </Button>
            </>
          )}
        </div>

        {editResendOpen && (
          <div
            data-testid="inspector-edit-resend-panel"
            className="flex flex-col gap-2 rounded-md border bg-sidebar/60 p-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">{messages.resendEditorTitle}</span>
              <Button size="xs" variant="ghost" onClick={() => setEditResendOpen(false)}>
                ×
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Resend method"
                data-testid="resend-method-select"
                value={resendMethod}
                onChange={(e) => setResendMethod(e.target.value)}
                className="h-7 rounded-md border border-input bg-background px-1.5 font-mono text-xs font-semibold"
              >
                {RESEND_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <Input
                aria-label="Resend URL"
                data-testid="resend-url-input"
                value={resendUrl}
                onChange={(e) => handleResendUrlChange(e.target.value)}
                className="h-7 min-w-44 flex-1 font-mono text-xs"
              />
            </div>

            {/* Editable Query Params (live synced with URL) */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-muted-foreground">
                  {messages.resendQueryParams} ({resendQueryRows.length})
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  data-testid="resend-add-query-btn"
                  onClick={() =>
                    handleResendQueryRowsChange([...resendQueryRows, { key: '', value: '', enabled: true }])
                  }
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.resendAddQuery}
                </Button>
              </div>
              {resendQueryRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={row.enabled}
                    aria-label={`Enable query ${row.key || idx}`}
                    onChange={(e) =>
                      handleResendQueryRowsChange(
                        resendQueryRows.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r))
                      )
                    }
                  />
                  <Input
                    data-testid={`resend-query-key-${idx}`}
                    value={row.key}
                    onChange={(e) =>
                      handleResendQueryRowsChange(
                        resendQueryRows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r))
                      )
                    }
                    placeholder="key"
                    className="h-7 w-28 font-mono text-[11px]"
                  />
                  <Input
                    data-testid={`resend-query-val-${idx}`}
                    value={row.value}
                    onChange={(e) =>
                      handleResendQueryRowsChange(
                        resendQueryRows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                      )
                    }
                    placeholder="value"
                    className="h-7 flex-1 font-mono text-[11px]"
                  />
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Remove query ${idx}`}
                    onClick={() => handleResendQueryRowsChange(resendQueryRows.filter((_, i) => i !== idx))}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              ))}
            </div>

            {/* Editable Request Headers */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-muted-foreground">
                  {messages.requestHeaders} ({resendHeaderRows.length})
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  data-testid="resend-add-header-btn"
                  onClick={() =>
                    setResendHeaderRows((prev) => [...prev, { key: '', value: '', enabled: true }])
                  }
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.resendAddHeader}
                </Button>
              </div>
              <div className="flex max-h-32 flex-col gap-1 overflow-y-auto">
                {resendHeaderRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      aria-label={`Enable header ${row.key || idx}`}
                      onChange={(e) =>
                        setResendHeaderRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r))
                        )
                      }
                    />
                    <Input
                      data-testid={`resend-header-key-${idx}`}
                      value={row.key}
                      onChange={(e) =>
                        setResendHeaderRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r))
                        )
                      }
                      placeholder="Header-Name"
                      className="h-7 w-32 font-mono text-[11px]"
                    />
                    <Input
                      data-testid={`resend-header-val-${idx}`}
                      value={row.value}
                      onChange={(e) =>
                        setResendHeaderRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                        )
                      }
                      placeholder="value"
                      className="h-7 flex-1 font-mono text-[11px]"
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Remove header ${idx}`}
                      onClick={() => setResendHeaderRows((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            {resendMethod !== 'GET' && resendMethod !== 'HEAD' && (
              <Textarea
                data-testid="resend-body-textarea"
                value={resendBody}
                onChange={(e) => setResendBody(e.target.value)}
                rows={3}
                placeholder='{"key":"value"}'
                className="font-mono text-[11px]"
              />
            )}

            <div className="flex justify-end gap-1.5">
              <Button size="xs" variant="ghost" onClick={() => setEditResendOpen(false)}>
                {messages.cancel}
              </Button>
              <Button size="xs" data-testid="resend-submit-btn" onClick={handleSubmitEditedResend}>
                <SendIcon data-icon="inline-start" />
                {messages.resendSendEdited}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="border-b px-3 py-1.5">
          <TabsList>
            <TabsTrigger value="body">{messages.tabBody}</TabsTrigger>
            <TabsTrigger value="headers">{messages.tabHeaders}</TabsTrigger>
            <TabsTrigger value="overview">{messages.tabOverview}</TabsTrigger>
            {isStream && <TabsTrigger value="stream">{messages.tabStream}</TabsTrigger>}
            <TabsTrigger value="mutations">
              {messages.tabMutations} ({record.mutations.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-md border bg-background p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingWaiting}</span>
                <span className="font-mono tabular-nums">{record.timing.waitingMs} ms</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingDownloading}</span>
                <span className="font-mono tabular-nums">{record.timing.downloadingMs} ms</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between font-medium">
                <span>{messages.timingTotal}</span>
                <span className="font-mono tabular-nums">{record.timing.totalMs} ms</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                <span style={{ width: `${waitPct}%` }} className="bg-primary" />
                <span style={{ width: `${dlPct}%` }} className="bg-status-ok" />
              </div>
            </div>

            {record.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                {record.error}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">{messages.tabMutations}</h3>
              {record.mutations.length === 0 ? (
                <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {record.mutations.map((m, idx) => (
                    <li
                      key={`${m.ruleId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-mutation">
                        [{m.kind}] {m.summary}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="headers" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <HeaderSection title={messages.requestHeaders} headers={record.requestHeaders} messages={messages} />
            <HeaderSection title={messages.responseHeaders} headers={record.responseHeaders} messages={messages} />
          </div>
        </TabsContent>

        <TabsContent value="body" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <BodyViewerEditor
              title={messages.responseBody}
              {...(record.responseBody ? { body: record.responseBody } : {})}
              editable={true}
              hideInlineMockButton={true}
              defaultStatus={record.status ?? 200}
              {...(vimMode !== undefined ? { vimMode } : {})}
              {...(onToggleVimMode ? { onToggleVimMode } : {})}
              messages={messages}
              onDraftChange={handleDraftChange}
              {...(onSaveDirectMock
                ? {
                    onSaveDirectMock: async (params) => {
                      const createdId = await onSaveDirectMock(record, params);
                      setAddedMockId(typeof createdId === 'string' ? createdId : 'created');
                    }
                  }
                : {})}
            />
            <Separator />
            <BodyViewerEditor
              title={messages.requestBody}
              {...(record.requestBody ? { body: record.requestBody } : {})}
              editable={false}
              messages={messages}
            />
          </div>
        </TabsContent>

        {isStream && (
          <TabsContent value="stream" className="min-h-0 flex-1 overflow-y-auto p-3">
            <div className="flex flex-col gap-3">
              {(() => {
                const frames = record.frames ?? [];
                const activeFrameIdx = selectedFrameId
                  ? frames.findIndex((f) => f.id === selectedFrameId)
                  : -1;
                const activeFrame = activeFrameIdx >= 0 ? frames[activeFrameIdx] : undefined;
                if (!activeFrame) return null;
                return (
                  <div
                    data-testid="inspector-selected-frame"
                    className="flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/[0.03] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="font-mono text-[11px] text-primary tabular-nums">
                          #{record.seq ?? '?'}.{activeFrameIdx + 1}
                        </Badge>
                        <span className="font-mono font-semibold">
                          {activeFrame.direction === 'in' ? '↓ IN' : '↑ OUT'} · {activeFrame.opcode}
                          {activeFrame.event ? ` · ${activeFrame.event}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {new Date(activeFrame.timestamp).toLocaleTimeString()}
                        </span>
                        {onSelectFrame && (
                          <Button size="xs" variant="ghost" onClick={() => onSelectFrame(undefined)}>
                            {messages.streamShowAllFrames}
                          </Button>
                        )}
                      </div>
                    </div>
                    <BodyViewerEditor
                      title={messages.streamFrameSelected}
                      body={{
                        encoding: activeFrame.opcode === 'binary' ? 'base64' : 'utf8',
                        content: activeFrame.data,
                        byteLength: activeFrame.data.length,
                        truncated: false
                      }}
                      editable={false}
                      messages={messages}
                    />
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  value={injectText}
                  onChange={(e) => setInjectText(e.target.value)}
                  placeholder={messages.streamInjectPlaceholder}
                  className="flex-1 text-xs"
                />
                <Button
                  size="xs"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'in', injectText);
                    setInjectText('');
                  }}
                >
                  <SendIcon data-icon="inline-start" />
                  {messages.streamSendToClient}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'out', injectText);
                    setInjectText('');
                  }}
                >
                  {messages.streamSendToServer}
                </Button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="destructive" onClick={() => onCloseStream(record.id, 'tcp_reset')}>
                  <UnplugIcon data-icon="inline-start" />
                  {messages.streamCloseReset}
                </Button>
                {record.kind === 'ws' && (
                  <Button size="xs" variant="outline" onClick={() => onCloseStream(record.id, 'ws_close')}>
                    <RadioIcon data-icon="inline-start" />
                    {messages.streamCloseWs}
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {(record.frames ?? []).map((frame, idx) => {
                  const isFocused = frame.id === selectedFrameId;
                  return (
                    <button
                      key={frame.id}
                      type="button"
                      onClick={() => onSelectFrame?.(isFocused ? undefined : frame.id)}
                      className={`w-full rounded-md border p-2 text-left text-xs transition-colors ${
                        isFocused
                          ? 'border-primary bg-primary/10'
                          : 'bg-background hover:bg-muted/60'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-mono font-medium">
                          #{record.seq ?? '?'}.{idx + 1} · {frame.direction === 'in' ? 'IN' : 'OUT'} · {frame.opcode}
                          {frame.event ? ` · ${frame.event}` : ''}
                        </span>
                        <span className="tabular-nums">{new Date(frame.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <pre className="overflow-x-auto font-mono whitespace-pre-wrap break-words text-foreground">
                        {frame.data}
                      </pre>
                    </button>
                  );
                })}
              </div>
            </div>
          </TabsContent>
        )}

        <TabsContent value="mutations" className="min-h-0 flex-1 overflow-y-auto p-3">
          {record.mutations.length === 0 ? (
            <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.mutations.map((m, idx) => (
                <li key={`${m.ruleId}-${idx}`} className="flex flex-col gap-1 rounded-md border bg-background p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary">{m.kind}</Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                  </div>
                  <p className="font-mono text-foreground">{m.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
