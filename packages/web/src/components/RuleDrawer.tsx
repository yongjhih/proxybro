import { useState } from 'react';
import type {
  HeaderRule,
  MockRule,
  NetworkProfile,
  PairedSessionView,
  ProxySettings,
  SecurityPolicy,
  StreamRule
} from '@proxybro/core';
import { DownloadIcon, FingerprintIcon, LockIcon, PlusIcon, ShieldCheckIcon, Trash2Icon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import type { AppMessages } from '@/i18n/messages';

export interface MockDraft {
  name: string;
  method: string;
  urlPattern: string;
  action: 'respond' | 'block' | 'forward';
  status: string;
  body: string;
  delayMs: string;
  forwardTo: string;
  clients: string;
}

interface RuleDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialTab?: 'mocks' | 'headers' | 'streams' | 'security' | 'settings';
  readonly initialMockDraft?: MockDraft | null;
  readonly mocks: readonly MockRule[];
  readonly headers: readonly HeaderRule[];
  readonly streamRules: readonly StreamRule[];
  readonly settings: ProxySettings | null;
  readonly sessions: readonly PairedSessionView[];
  readonly isLoopbackHost: boolean;
  readonly proxyUrl: string;
  readonly apiKey: string;
  readonly messages: AppMessages;
  readonly onCreateMock: (payload: Record<string, unknown>) => Promise<void>;
  readonly onToggleMock: (mock: MockRule) => Promise<void>;
  readonly onDeleteMock: (id: string) => Promise<void>;
  readonly onCreateHeaderRule: (payload: Record<string, unknown>) => Promise<void>;
  readonly onDeleteHeaderRule: (id: string) => Promise<void>;
  readonly onCreateStreamRule: (payload: Record<string, unknown>) => Promise<void>;
  readonly onDeleteStreamRule: (id: string) => Promise<void>;
  readonly onUpdateSecurityPolicy: (patch: Partial<SecurityPolicy>) => Promise<void>;
  readonly onRevokeSession: (sessionId: string) => Promise<void>;
  readonly onOpenRemotePairing: () => void;
  readonly onUpdateConnection: (url: string, key: string) => void;
  readonly onSelectNetworkProfile: (profileId: string | null, customProfile?: NetworkProfile) => Promise<void>;
}

const EMPTY_MOCK: MockDraft = {
  name: '',
  method: 'GET',
  urlPattern: 'https://api.example.com/v1/*',
  action: 'respond',
  status: '200',
  body: '{"ok":true}',
  delayMs: '0',
  forwardTo: '',
  clients: ''
};

function buildScope(clientsCsv: string) {
  const trimmed = clientsCsv.trim();
  if (!trimmed) return { mode: 'all' };
  const clients = trimmed
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  return { mode: 'selected', clients };
}

export function RuleDrawer({
  open,
  onOpenChange,
  initialTab = 'mocks',
  initialMockDraft,
  mocks,
  headers,
  streamRules,
  settings,
  sessions,
  isLoopbackHost,
  proxyUrl,
  apiKey,
  messages,
  onCreateMock,
  onToggleMock,
  onDeleteMock,
  onCreateHeaderRule,
  onDeleteHeaderRule,
  onCreateStreamRule,
  onDeleteStreamRule,
  onUpdateSecurityPolicy,
  onRevokeSession,
  onOpenRemotePairing,
  onUpdateConnection,
  onSelectNetworkProfile
}: RuleDrawerProps) {
  const [mockDraft, setMockDraft] = useState<MockDraft>(initialMockDraft ?? EMPTY_MOCK);
  const [customLatency, setCustomLatency] = useState('500');
  const [customDownKbps, setCustomDownKbps] = useState('64');
  const [customUpKbps, setCustomUpKbps] = useState('32');
  const [hdrPattern, setHdrPattern] = useState('https://api.example.com/**');
  const [hdrOp, setHdrOp] = useState<'put' | 'remove'>('put');
  const [hdrName, setHdrName] = useState('x-env');
  const [hdrValue, setHdrValue] = useState('content-qa');
  const [hdrClients, setHdrClients] = useState('');

  const [strmPattern, setStrmPattern] = useState('wss://stream.example.com/**');
  const [strmAction, setStrmAction] = useState<'replace' | 'drop' | 'delay' | 'reply'>('drop');
  const [strmMatch, setStrmMatch] = useState('heartbeat');
  const [strmReplacement, setStrmReplacement] = useState('');

  const [connUrl, setConnUrl] = useState(proxyUrl);
  const [connKey, setConnKey] = useState(apiKey);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeDraft = initialMockDraft && mockDraft === EMPTY_MOCK ? initialMockDraft : mockDraft;

  const runGuarded = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{messages.dialogRulesTitle}</DialogTitle>
          <DialogDescription>{messages.dialogRulesDesc}</DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
            {messages.validationErrorPrefix}
            {errorMsg}
          </div>
        )}

        <Tabs defaultValue={initialTab} className="flex flex-col gap-3">
          <TabsList className="flex-wrap">
            <TabsTrigger value="mocks">{messages.tabMocks}</TabsTrigger>
            <TabsTrigger value="headers">{messages.tabHeaderRules}</TabsTrigger>
            <TabsTrigger value="streams">{messages.tabStreamRules}</TabsTrigger>
            <TabsTrigger value="security">{messages.tabSecurity}</TabsTrigger>
            <TabsTrigger value="settings">{messages.tabSettings}</TabsTrigger>
          </TabsList>

          <TabsContent value="mocks" className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3">
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldMethod}</span>
                <Input
                  value={activeDraft.method}
                  onChange={(e) => setMockDraft({ ...activeDraft, method: e.target.value })}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldAction}</span>
                <select
                  value={activeDraft.action}
                  onChange={(e) =>
                    setMockDraft({
                      ...activeDraft,
                      action: e.target.value as 'respond' | 'block' | 'forward'
                    })
                  }
                  className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="respond">respond (mock)</option>
                  <option value="forward">forward (forwardTo)</option>
                  <option value="block">block (network error)</option>
                </select>
              </label>

              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldPattern}</span>
                <Input
                  value={activeDraft.urlPattern}
                  onChange={(e) => setMockDraft({ ...activeDraft, urlPattern: e.target.value })}
                />
              </label>

              {activeDraft.action === 'respond' && (
                <>
                  <label className="flex flex-col gap-1 text-xs">
                    <span>{messages.fieldStatus}</span>
                    <Input
                      type="number"
                      value={activeDraft.status}
                      onChange={(e) => setMockDraft({ ...activeDraft, status: e.target.value })}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span>{messages.fieldDelay}</span>
                    <Input
                      type="number"
                      value={activeDraft.delayMs}
                      onChange={(e) => setMockDraft({ ...activeDraft, delayMs: e.target.value })}
                    />
                  </label>
                  <label className="col-span-2 flex flex-col gap-1 text-xs">
                    <span>{messages.fieldBody}</span>
                    <Textarea
                      rows={3}
                      value={activeDraft.body}
                      onChange={(e) => setMockDraft({ ...activeDraft, body: e.target.value })}
                      className="font-mono text-xs"
                    />
                  </label>
                </>
              )}

              {activeDraft.action === 'forward' && (
                <label className="col-span-2 flex flex-col gap-1 text-xs">
                  <span>{messages.fieldForwardTo}</span>
                  <Input
                    value={activeDraft.forwardTo}
                    onChange={(e) => setMockDraft({ ...activeDraft, forwardTo: e.target.value })}
                    placeholder="https://staging.example.com/v2/"
                  />
                </label>
              )}

              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldClients}</span>
                <Input
                  value={activeDraft.clients}
                  onChange={(e) => setMockDraft({ ...activeDraft, clients: e.target.value })}
                  placeholder="lan:192.168.1.42, local:Chrome"
                />
              </label>

              <div className="col-span-2 flex justify-end">
                <Button
                  size="sm"
                  onClick={() =>
                    void runGuarded(async () => {
                      await onCreateMock({
                        name: activeDraft.name || `${activeDraft.method} ${activeDraft.urlPattern}`,
                        method: activeDraft.method,
                        urlPattern: activeDraft.urlPattern,
                        action: activeDraft.action,
                        clientScope: buildScope(activeDraft.clients),
                        ...(activeDraft.action === 'respond'
                          ? { status: Number(activeDraft.status || 200), body: activeDraft.body }
                          : {}),
                        ...(Number(activeDraft.delayMs) > 0 ? { delayMs: Number(activeDraft.delayMs) } : {}),
                        ...(activeDraft.action === 'forward' ? { forwardTo: activeDraft.forwardTo } : {})
                      });
                      setMockDraft(EMPTY_MOCK);
                    })
                  }
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.addMock}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {mocks.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {m.action === 'forward' ? 'FWD' : m.action === 'block' ? 'BLOCK' : m.status}
                      </Badge>
                      <span className="truncate font-mono font-medium">{m.urlPattern}</span>
                    </div>
                    <span className="text-muted-foreground tabular-nums">
                      {m.clientScope.mode === 'all' ? messages.allClients : m.clientScope.clients.join(', ')} ·{' '}
                      {m.hitCount} {messages.hits}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch checked={m.enabled} onCheckedChange={() => void runGuarded(() => onToggleMock(m))} />
                    <Button size="icon-xs" variant="ghost" onClick={() => void runGuarded(() => onDeleteMock(m.id))}>
                      <Trash2Icon />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="headers" className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3">
              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldPattern}</span>
                <Input value={hdrPattern} onChange={(e) => setHdrPattern(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldOperation}</span>
                <select
                  value={hdrOp}
                  onChange={(e) => setHdrOp(e.target.value as 'put' | 'remove')}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="put">put</option>
                  <option value="remove">remove</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldHeaderName}</span>
                <Input value={hdrName} onChange={(e) => setHdrName(e.target.value)} />
              </label>
              {hdrOp === 'put' && (
                <label className="col-span-2 flex flex-col gap-1 text-xs">
                  <span>{messages.fieldHeaderValue}</span>
                  <Input value={hdrValue} onChange={(e) => setHdrValue(e.target.value)} />
                </label>
              )}
              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldClients}</span>
                <Input value={hdrClients} onChange={(e) => setHdrClients(e.target.value)} />
              </label>
              <div className="col-span-2 flex justify-end">
                <Button
                  size="sm"
                  onClick={() =>
                    void runGuarded(() =>
                      onCreateHeaderRule({
                        urlPattern: hdrPattern,
                        operation: hdrOp,
                        headerName: hdrName,
                        ...(hdrOp === 'put' ? { headerValue: hdrValue } : {}),
                        clientScope: buildScope(hdrClients)
                      })
                    )
                  }
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.addHeaderRule}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {headers.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-mono font-medium">
                      {h.operation} {h.headerName}
                      {h.headerValue ? `: ${h.headerValue}` : ''}
                    </span>
                    <span className="truncate text-muted-foreground">{h.urlPattern}</span>
                  </div>
                  <Button size="icon-xs" variant="ghost" onClick={() => void runGuarded(() => onDeleteHeaderRule(h.id))}>
                    <Trash2Icon />
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="streams" className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5 rounded-md border bg-muted/30 p-3">
              <label className="col-span-2 flex flex-col gap-1 text-xs">
                <span>{messages.fieldPattern}</span>
                <Input value={strmPattern} onChange={(e) => setStrmPattern(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldAction}</span>
                <select
                  value={strmAction}
                  onChange={(e) => setStrmAction(e.target.value as 'replace' | 'drop' | 'delay' | 'reply')}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="drop">drop</option>
                  <option value="replace">replace</option>
                  <option value="delay">delay</option>
                  <option value="reply">reply</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.fieldMatch}</span>
                <Input value={strmMatch} onChange={(e) => setStrmMatch(e.target.value)} />
              </label>
              {(strmAction === 'replace' || strmAction === 'reply') && (
                <label className="col-span-2 flex flex-col gap-1 text-xs">
                  <span>{messages.fieldReplacement}</span>
                  <Input value={strmReplacement} onChange={(e) => setStrmReplacement(e.target.value)} />
                </label>
              )}
              <div className="col-span-2 flex justify-end">
                <Button
                  size="sm"
                  onClick={() =>
                    void runGuarded(() =>
                      onCreateStreamRule({
                        urlPattern: strmPattern,
                        action: strmAction,
                        match: strmMatch,
                        ...(strmAction === 'replace' ? { replacement: strmReplacement } : {}),
                        ...(strmAction === 'reply' ? { replyPayload: strmReplacement } : {})
                      })
                    )
                  }
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.addStreamRule}
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              {streamRules.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
                >
                  <span className="truncate font-mono">
                    [{s.action}] {s.urlPattern} ({s.match || '*'})
                  </span>
                  <Button size="icon-xs" variant="ghost" onClick={() => void runGuarded(() => onDeleteStreamRule(s.id))}>
                    <Trash2Icon />
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="security" className="flex flex-col gap-3">
            <div className="flex items-center gap-2 rounded-md border border-status-warn/40 bg-status-warn/10 p-2.5 text-xs text-foreground">
              <LockIcon className="size-4 shrink-0 text-status-warn" />
              <span>{messages.securityLoopbackOnlyBanner}</span>
            </div>

            {settings && (
              <div className="flex flex-col gap-3 rounded-md border bg-card p-3 text-xs">
                <label className="flex items-center justify-between gap-3">
                  <span>{messages.securityRequireRemoteAuth}</span>
                  <Switch
                    disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                    checked={settings.security.requireRemoteAuth}
                    onCheckedChange={(checked) =>
                      void runGuarded(() => onUpdateSecurityPolicy({ requireRemoteAuth: Boolean(checked) }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>{messages.securityRequireMutualPasskey}</span>
                  <Switch
                    disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                    checked={settings.security.requireMutualPasskey}
                    onCheckedChange={(checked) =>
                      void runGuarded(() => onUpdateSecurityPolicy({ requireMutualPasskey: Boolean(checked) }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>{messages.securityRequireWritePasskey}</span>
                  <Switch
                    disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                    checked={settings.security.requireWritePasskey}
                    onCheckedChange={(checked) =>
                      void runGuarded(() => onUpdateSecurityPolicy({ requireWritePasskey: Boolean(checked) }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>{messages.securityRequireLoopbackWritePasskey}</span>
                  <Switch
                    disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                    checked={settings.security.requireLoopbackWritePasskey}
                    onCheckedChange={(checked) =>
                      void runGuarded(() => onUpdateSecurityPolicy({ requireLoopbackWritePasskey: Boolean(checked) }))
                    }
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{messages.securityWriteGraceSeconds}</span>
                    <Input
                      type="number"
                      min={0}
                      disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                      defaultValue={String(settings.security.writePasskeyGraceSeconds)}
                      onBlur={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        void runGuarded(() => onUpdateSecurityPolicy({ writePasskeyGraceSeconds: val }));
                      }}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{messages.securitySessionTtlMinutes}</span>
                    <Input
                      type="number"
                      min={1}
                      disabled={!isLoopbackHost && !settings.security.allowRemoteSecurityViaMutualPasskey}
                      defaultValue={String(settings.security.sessionTtlMinutes)}
                      onBlur={(e) => {
                        const val = Math.max(1, Number(e.target.value) || 60);
                        void runGuarded(() => onUpdateSecurityPolicy({ sessionTtlMinutes: val }));
                      }}
                    />
                  </label>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheckIcon className="size-3.5 text-primary" />
                  {messages.securityPairedSessions}
                </span>
                {!isLoopbackHost && (
                  <Button size="xs" onClick={onOpenRemotePairing}>
                    <FingerprintIcon data-icon="inline-start" />
                    {messages.pairRemoteButton}
                  </Button>
                )}
              </div>
              {sessions.length === 0 ? (
                <p className="text-muted-foreground">{messages.securityNoSessions}</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1.5"
                  >
                    <div className="flex flex-col">
                      <span className="font-medium">{s.clientLabel}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{s.clientIp}</span>
                    </div>
                    {isLoopbackHost && (
                      <Button
                        size="xs"
                        variant="destructive"
                        onClick={() => void runGuarded(() => onRevokeSession(s.id))}
                      >
                        {messages.securityRevoke}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          <TabsContent value="settings" className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5 rounded-md border bg-muted/30 p-3">
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.proxyUrlLabel}</span>
                <Input value={connUrl} onChange={(e) => setConnUrl(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span>{messages.apiKeyLabel}</span>
                <Input
                  type="password"
                  value={connKey}
                  onChange={(e) => setConnKey(e.target.value)}
                  placeholder="x-proxybro-key"
                />
                <span className="text-[11px] text-muted-foreground">{messages.apiKeyMemoryHint}</span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a
                  href={`${connUrl || ''}/ca.pem`}
                  download="proxybro-ca.pem"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <DownloadIcon className="size-3.5" />
                  {messages.caDownload}
                </a>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={onOpenRemotePairing}>
                    <FingerprintIcon data-icon="inline-start" />
                    {messages.pairRemoteButton}
                  </Button>
                  <Button size="sm" onClick={() => onUpdateConnection(connUrl, connKey)}>
                    {messages.reconnect}
                  </Button>
                </div>
              </div>
            </div>

            {settings && (
              <div className="flex flex-col gap-3 rounded-md border bg-card p-3 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="font-medium">{messages.networkProfileLabel}</span>
                  <select
                    value={settings.activeNetworkProfileId ?? ''}
                    onChange={(e) => void runGuarded(() => onSelectNetworkProfile(e.target.value || null))}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    <option value="">{messages.networkProfileNone}</option>
                    {settings.networkProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.offline
                          ? `${p.name} (offline)`
                          : `${p.name} (+${p.latencyMs}ms${p.downloadBps ? `, ${Math.round(p.downloadBps / 1000)} KB/s` : ''})`}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{messages.networkProfileLatency}</span>
                    <Input
                      type="number"
                      min={0}
                      value={customLatency}
                      onChange={(e) => setCustomLatency(e.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{messages.networkProfileDownKbps}</span>
                    <Input
                      type="number"
                      min={1}
                      value={customDownKbps}
                      onChange={(e) => setCustomDownKbps(e.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{messages.networkProfileUpKbps}</span>
                    <Input
                      type="number"
                      min={1}
                      value={customUpKbps}
                      onChange={(e) => setCustomUpKbps(e.target.value)}
                    />
                  </label>
                </div>
                <div className="flex justify-end">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const latencyMs = Math.max(0, Number(customLatency) || 0);
                      const downloadBps = Math.max(1, Number(customDownKbps) || 64) * 1000;
                      const uploadBps = Math.max(1, Number(customUpKbps) || 32) * 1000;
                      void runGuarded(() =>
                        onSelectNetworkProfile('custom-slow', {
                          id: 'custom-slow',
                          name: `Custom (${latencyMs}ms)`,
                          latencyMs,
                          downloadBps,
                          uploadBps
                        })
                      );
                    }}
                  >
                    {messages.networkProfileCustomAdd}
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
