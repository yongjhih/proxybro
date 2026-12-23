import { useEffect, useState } from 'react';
import {
  DEFAULT_FAILOVER_RELAY,
  type FailoverRelayConfig,
  type HeaderRule,
  type NetworkProfile,
  type PairedSessionView,
  type ProxySettings,
  type RestGroupKeyMode,
  type SecurityPolicy,
  type StreamGroupKeyMode,
  type StreamRule
} from '@proxybro/core';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FingerprintIcon,
  LockIcon,
  PaletteIcon,
  PlusIcon,
  ServerIcon,
  ShieldCheckIcon,
  TerminalIcon,
  Trash2Icon
} from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from './ui/dialog';
import { Input } from './ui/input';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import type { AppMessages } from '../i18n/messages';
import type { FoldLayoutMode, InspectorPosition, SyntaxTheme, ThemePreset } from '../lib/ui-prefs';
import type { LayoutPosture } from '../hooks/use-layout-posture';

export interface ProxyServerEndpoint {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly enabled: boolean;
  readonly online?: boolean;
}

interface RuleDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly mode?: 'settings' | 'rules';
  readonly initialTab?: 'headers' | 'streams' | 'security' | 'appearance' | 'settings';
  readonly headers: readonly HeaderRule[];
  readonly streamRules: readonly StreamRule[];
  readonly settings: ProxySettings | null;
  readonly sessions: readonly PairedSessionView[];
  readonly isLoopbackHost: boolean;
  readonly proxyUrl: string;
  readonly defaultProxyPort: number;
  readonly apiKey: string;
  readonly servers: readonly ProxyServerEndpoint[];
  readonly activeServerId: string;
  readonly themePreset: ThemePreset;
  readonly syntaxTheme: SyntaxTheme;
  readonly inspectorPosition: InspectorPosition;
  readonly foldLayoutMode: FoldLayoutMode;
  readonly detectedPosture: LayoutPosture;
  readonly sidebarCollapsed: boolean;
  readonly inspectorCollapsed: boolean;
  readonly timelineCollapsed: boolean;
  readonly restGroupKeyMode: RestGroupKeyMode;
  readonly streamGroupKeyMode: StreamGroupKeyMode;
  readonly streamGroupJsonFields: string;
  readonly messages: AppMessages;
  readonly onChangeThemePreset: (preset: ThemePreset) => void;
  readonly onChangeSyntaxTheme: (theme: SyntaxTheme) => void;
  readonly onChangeInspectorPosition: (pos: InspectorPosition) => void;
  readonly onChangeFoldLayoutMode: (mode: FoldLayoutMode) => void;
  readonly onToggleSidebarCollapsed: () => void;
  readonly onToggleInspectorCollapsed: () => void;
  readonly onToggleTimelineCollapsed: () => void;
  readonly onChangeRestGroupKeyMode: (mode: RestGroupKeyMode) => void;
  readonly onChangeStreamGroupKeyMode: (mode: StreamGroupKeyMode) => void;
  readonly onChangeStreamGroupJsonFields: (fields: string) => void;
  readonly onCreateHeaderRule: (payload: Record<string, unknown>) => Promise<void>;
  readonly onDeleteHeaderRule: (id: string) => Promise<void>;
  readonly onCreateStreamRule: (payload: Record<string, unknown>) => Promise<void>;
  readonly onDeleteStreamRule: (id: string) => Promise<void>;
  readonly onUpdateSecurityPolicy: (patch: Partial<SecurityPolicy>) => Promise<void>;
  readonly onRevokeSession: (sessionId: string) => Promise<void>;
  readonly onOpenRemotePairing: () => void;
  readonly onUpdateConnection: (url: string, key: string, defaultPort?: number) => void;
  readonly onAddServer: (name: string, url: string, apiKey?: string) => void;
  readonly onRemoveServer: (id: string) => void;
  readonly onToggleServer: (id: string) => void;
  readonly onSelectPrimaryServer: (id: string) => void;
  readonly onUpdateFailoverRelay: (config: FailoverRelayConfig) => Promise<void>;
  readonly onSelectNetworkProfile: (profileId: string | null, customProfile?: NetworkProfile) => Promise<void>;
}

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
  mode = 'settings',
  initialTab = 'settings',
  headers,
  streamRules,
  settings,
  sessions,
  isLoopbackHost,
  proxyUrl,
  defaultProxyPort,
  apiKey,
  servers,
  activeServerId,
  themePreset,
  syntaxTheme,
  inspectorPosition,
  foldLayoutMode,
  detectedPosture,
  sidebarCollapsed,
  inspectorCollapsed,
  timelineCollapsed,
  restGroupKeyMode,
  streamGroupKeyMode,
  streamGroupJsonFields,
  messages,
  onChangeThemePreset,
  onChangeSyntaxTheme,
  onChangeInspectorPosition,
  onChangeFoldLayoutMode,
  onToggleSidebarCollapsed,
  onToggleInspectorCollapsed,
  onToggleTimelineCollapsed,
  onChangeRestGroupKeyMode,
  onChangeStreamGroupKeyMode,
  onChangeStreamGroupJsonFields,
  onCreateHeaderRule,
  onDeleteHeaderRule,
  onCreateStreamRule,
  onDeleteStreamRule,
  onUpdateSecurityPolicy,
  onRevokeSession,
  onOpenRemotePairing,
  onUpdateConnection,
  onAddServer,
  onRemoveServer,
  onToggleServer,
  onSelectPrimaryServer,
  onUpdateFailoverRelay,
  onSelectNetworkProfile
}: RuleDrawerProps) {
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [customLatency, setCustomLatency] = useState('500');
  const [customDownKbps, setCustomDownKbps] = useState('64');
  const [customUpKbps, setCustomUpKbps] = useState('32');
  const [newServerName, setNewServerName] = useState('');
  const [newServerUrl, setNewServerUrl] = useState('');
  const [newServerKey, setNewServerKey] = useState('');
  const [newRelayName, setNewRelayName] = useState('');
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [copiedMcpCmd, setCopiedMcpCmd] = useState<string | null>(null);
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
  const [connPort, setConnPort] = useState(String(defaultProxyPort));
  const [connKey, setConnKey] = useState(apiKey);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setConnUrl(proxyUrl);
  }, [proxyUrl]);

  useEffect(() => {
    setConnPort(String(defaultProxyPort));
  }, [defaultProxyPort]);

  const applyPortToUrl = (rawPort: string) => {
    setConnPort(rawPort);
    const portNum = Number(rawPort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return;
    try {
      const base = connUrl.trim() ? new URL(connUrl.trim()) : new URL(`http://127.0.0.1:${portNum}`);
      base.port = String(portNum);
      setConnUrl(base.origin);
    } catch {
      setConnUrl(`http://127.0.0.1:${portNum}`);
    }
  };

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  const runGuarded = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const isRulesMode = mode === 'rules';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid={isRulesMode ? 'rules-dialog' : 'settings-dialog'}
        className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>{isRulesMode ? messages.dialogRulesTitle : messages.dialogSettingsTitle}</DialogTitle>
          <DialogDescription>
            {isRulesMode ? messages.dialogRulesDesc : messages.dialogSettingsDesc}
          </DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
            {messages.validationErrorPrefix}
            {errorMsg}
          </div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col gap-3">
          <TabsList className="flex-wrap">
            {isRulesMode ? (
              <>
                <TabsTrigger value="headers">{messages.tabHeaderRules}</TabsTrigger>
                <TabsTrigger value="streams">{messages.tabStreamRules}</TabsTrigger>
              </>
            ) : (
              <>
                <TabsTrigger value="settings">{messages.tabSettings}</TabsTrigger>
                <TabsTrigger value="appearance">{messages.tabAppearance}</TabsTrigger>
                <TabsTrigger value="security">{messages.tabSecurity}</TabsTrigger>
              </>
            )}
          </TabsList>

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

          <TabsContent value="appearance" className="flex flex-col gap-4 text-xs">
            {/* Theme Style Preset (including Proxyman-like macOS Native Studio) & Syntax Highlight Palette */}
            <div className="flex flex-col gap-3 rounded-md border bg-card p-3">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <PaletteIcon className="size-3.5 text-primary" />
                <span>{messages.themePresetLabel}</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">{messages.themePresetLabel}</span>
                  <select
                    data-testid="theme-preset-select"
                    value={themePreset}
                    onChange={(e) => onChangeThemePreset(e.target.value as ThemePreset)}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="default">{messages.themePresetDefault}</option>
                    <option value="macos-studio">{messages.themePresetMacosStudio}</option>
                    <option value="midnight">{messages.themePresetMidnight}</option>
                    <option value="paper">{messages.themePresetPaper}</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">{messages.syntaxThemeLabel}</span>
                  <select
                    data-testid="syntax-theme-select"
                    value={syntaxTheme}
                    onChange={(e) => onChangeSyntaxTheme(e.target.value as SyntaxTheme)}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="default">proxybro Balanced</option>
                    <option value="vivid">One Vivid</option>
                    <option value="monokai">Monokai</option>
                    <option value="dracula">Dracula</option>
                    <option value="github">GitHub Clean</option>
                  </select>
                </label>
              </div>

              {/* Live Syntax Swatch Preview */}
              <div
                data-testid="syntax-preview-swatch"
                className="rounded-md border bg-background px-2.5 py-2 font-mono text-[11px] leading-5"
              >
                <span className="text-syn-directive font-semibold">data:</span>{' '}
                <span>{'{ '}</span>
                <span className="text-syn-key font-medium">&quot;status&quot;:</span>{' '}
                <span className="text-syn-string">&quot;ok&quot;</span>,{' '}
                <span className="text-syn-key font-medium">&quot;latency&quot;:</span>{' '}
                <span className="text-syn-number">42</span>,{' '}
                <span className="text-syn-key font-medium">&quot;mocked&quot;:</span>{' '}
                <span className="text-syn-boolean font-medium">true</span>,{' '}
                <span className="text-syn-key font-medium">&quot;err&quot;:</span>{' '}
                <span className="text-syn-null italic">null</span>
                <span>{' }'}</span>
              </div>
            </div>

            {/* Pane Layout Position & Collapsible Visibility */}
            <div className="flex flex-col gap-2.5 rounded-md border bg-card p-3">
              <span className="font-semibold text-foreground">{messages.layoutSectionTitle}</span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">{messages.inspectorPositionLabel}</span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'left', label: messages.positionLeft },
                      { id: 'bottom', label: messages.positionBottom },
                      { id: 'right', label: messages.positionRight }
                    ] as const
                  ).map((pos) => (
                    <Button
                      key={pos.id}
                      size="xs"
                      variant={inspectorPosition === pos.id ? 'default' : 'outline'}
                      data-testid={`inspector-pos-${pos.id}`}
                      onClick={() => onChangeInspectorPosition(pos.id)}
                    >
                      {pos.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5 border-t pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{messages.foldLayoutLabel}</span>
                  <Badge variant="outline" data-testid="settings-detected-posture" className="text-[10px]">
                    {detectedPosture === 'fold-book'
                      ? messages.postureLabelFoldBook
                      : detectedPosture === 'fold-tabletop'
                        ? messages.postureLabelFoldTabletop
                        : detectedPosture === 'tablet-portrait'
                          ? messages.postureLabelTabletPortrait
                          : detectedPosture === 'tablet-landscape'
                            ? messages.postureLabelTabletLandscape
                            : detectedPosture === 'phone'
                              ? messages.postureLabelPhone
                              : messages.postureLabelDesktop}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">{messages.foldLayoutHint}</p>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'auto', label: messages.foldLayoutAuto },
                      { id: 'book', label: messages.foldLayoutBook },
                      { id: 'tabletop', label: messages.foldLayoutTabletop },
                      { id: 'tablet-split', label: messages.foldLayoutTabletSplit }
                    ] as const
                  ).map((opt) => (
                    <Button
                      key={opt.id}
                      size="xs"
                      variant={foldLayoutMode === opt.id ? 'default' : 'outline'}
                      data-testid={`fold-layout-mode-${opt.id}`}
                      onClick={() => onChangeFoldLayoutMode(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between gap-2">
                <span>{messages.toggleSidebarLabel}</span>
                <Switch
                  data-testid="settings-show-sidebar-switch"
                  checked={!sidebarCollapsed}
                  onCheckedChange={() => onToggleSidebarCollapsed()}
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>{messages.toggleTimelineLabel}</span>
                <Switch
                  data-testid="settings-show-timeline-switch"
                  checked={!timelineCollapsed}
                  onCheckedChange={() => onToggleTimelineCollapsed()}
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>{messages.toggleInspectorLabel}</span>
                <Switch
                  data-testid="settings-show-inspector-switch"
                  checked={!inspectorCollapsed}
                  onCheckedChange={() => onToggleInspectorCollapsed()}
                />
              </label>
            </div>

            {/* Configurable Grouping Key Rules (Stream Event Group Key + Optional REST Group Key) */}
            <div
              data-testid="grouping-settings-section"
              className="flex flex-col gap-2.5 rounded-md border bg-card p-3"
            >
              <span className="font-semibold text-foreground">{messages.groupingSectionTitle}</span>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground">{messages.streamGroupKeyLabel}</span>
                <select
                  data-testid="stream-group-mode-select"
                  value={streamGroupKeyMode}
                  onChange={(e) => onChangeStreamGroupKeyMode(e.target.value as StreamGroupKeyMode)}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                >
                  <option value="auto">{messages.streamGroupModeAuto}</option>
                  <option value="event_only">{messages.streamGroupModeEventOnly}</option>
                  <option value="json_fields">{messages.streamGroupModeJsonFields}</option>
                  <option value="exact_payload">{messages.streamGroupModeExact}</option>
                </select>
              </label>

              {streamGroupKeyMode === 'json_fields' && (
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">{messages.streamGroupFieldsLabel}</span>
                  <Input
                    data-testid="stream-group-fields-input"
                    value={streamGroupJsonFields}
                    onChange={(e) => onChangeStreamGroupJsonFields(e.target.value)}
                    placeholder="type, symbol, event, data.step"
                    className="h-7 font-mono text-xs"
                  />
                </label>
              )}

              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground">{messages.restGroupKeyLabel}</span>
                <select
                  data-testid="rest-group-mode-select"
                  value={restGroupKeyMode}
                  onChange={(e) => onChangeRestGroupKeyMode(e.target.value as RestGroupKeyMode)}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                >
                  <option value="default">{messages.restGroupModeDefault}</option>
                  <option value="endpoint_status">{messages.restGroupModeEndpointStatus}</option>
                  <option value="endpoint">{messages.restGroupModeEndpoint}</option>
                  <option value="host">{messages.restGroupModeHost}</option>
                </select>
              </label>
            </div>
          </TabsContent>

          <TabsContent value="settings" className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5 rounded-md border bg-muted/30 p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_132px]">
                <label className="flex flex-col gap-1 text-xs">
                  <span>{messages.proxyUrlLabel}</span>
                  <Input
                    data-testid="connection-proxy-url-input"
                    value={connUrl}
                    onChange={(e) => {
                      const next = e.target.value;
                      setConnUrl(next);
                      try {
                        const u = new URL(next.trim());
                        if (u.port) setConnPort(u.port);
                      } catch {
                        // ignore partial url
                      }
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span>{messages.defaultProxyPortLabel}</span>
                  <Input
                    type="number"
                    min={1}
                    max={65535}
                    data-testid="default-proxy-port-input"
                    value={connPort}
                    onChange={(e) => applyPortToUrl(e.target.value)}
                    className="font-mono"
                  />
                </label>
              </div>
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
                  <Button
                    size="sm"
                    data-testid="connection-save-reconnect-btn"
                    onClick={() => {
                      const p = Number(connPort);
                      const validPort = Number.isInteger(p) && p >= 1 && p <= 65535 ? p : undefined;
                      onUpdateConnection(connUrl, connKey, validPort);
                    }}
                  >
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

            {/* Multi-Proxy Server Connections */}
            <div
              data-testid="multi-server-section"
              className="flex flex-col gap-2.5 rounded-md border bg-card p-3 text-xs"
            >
              <div className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5 font-semibold text-foreground">
                  <ServerIcon className="size-3.5 text-primary" />
                  {messages.multiServersTitle}
                </span>
                <p className="text-[11px] text-muted-foreground">{messages.multiServersHint}</p>
              </div>

              <div className="flex flex-col gap-1.5">
                {servers.map((srv) => {
                  const isPrimary = srv.id === activeServerId;
                  return (
                    <div
                      key={srv.id}
                      data-testid="multi-server-item"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/25 px-2.5 py-1.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Switch
                          checked={srv.enabled}
                          disabled={isPrimary}
                          aria-label={srv.name}
                          onCheckedChange={() => onToggleServer(srv.id)}
                        />
                        <div className="flex min-w-0 flex-col">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-foreground">{srv.name}</span>
                            {isPrimary && (
                              <Badge variant="secondary" className="h-4 px-1.5 text-[10px] text-primary">
                                {messages.multiServerPrimary}
                              </Badge>
                            )}
                            <Badge
                              variant="outline"
                              className={
                                srv.online
                                  ? 'h-4 px-1.5 text-[10px] text-status-ok'
                                  : 'h-4 px-1.5 text-[10px] text-muted-foreground'
                              }
                            >
                              {srv.online ? messages.multiServerOnline : messages.multiServerOffline}
                            </Badge>
                          </div>
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {srv.url || 'http://127.0.0.1:8888'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {!isPrimary && (
                          <Button
                            size="xs"
                            variant="outline"
                            data-testid={`server-set-primary-${srv.id}`}
                            onClick={() => onSelectPrimaryServer(srv.id)}
                          >
                            {messages.multiServerSetPrimary}
                          </Button>
                        )}
                        {!isPrimary && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`Remove ${srv.name}`}
                            onClick={() => onRemoveServer(srv.id)}
                          >
                            <Trash2Icon />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Input
                  data-testid="multi-server-name-input"
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  placeholder={messages.multiServerNamePlaceholder}
                  className="h-7 text-xs"
                />
                <Input
                  data-testid="multi-server-url-input"
                  value={newServerUrl}
                  onChange={(e) => setNewServerUrl(e.target.value)}
                  placeholder={messages.multiServerUrlPlaceholder}
                  className="h-7 font-mono text-xs"
                />
                <Input
                  type="password"
                  value={newServerKey}
                  onChange={(e) => setNewServerKey(e.target.value)}
                  placeholder="x-proxybro-key (opt)"
                  className="h-7 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="multi-server-add-btn"
                  onClick={() => {
                    const url = newServerUrl.trim();
                    if (!url) return;
                    const name = newServerName.trim() || url.replace(/^https?:\/\//, '');
                    onAddServer(name, url, newServerKey.trim() || undefined);
                    setNewServerName('');
                    setNewServerUrl('');
                    setNewServerKey('');
                  }}
                >
                  <PlusIcon data-icon="inline-start" />
                  {messages.multiServerAddBtn}
                </Button>
              </div>
            </div>

            {/* Proxy Server Failover Relay on Request Failure */}
            {settings && (() => {
              const relay = settings.failoverRelay ?? DEFAULT_FAILOVER_RELAY;
              return (
                <div
                  data-testid="failover-relay-section"
                  className="flex flex-col gap-2.5 rounded-md border bg-card p-3 text-xs"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-foreground">{messages.failoverRelayTitle}</span>
                    <p className="text-[11px] text-muted-foreground">{messages.failoverRelayDesc}</p>
                  </div>

                  <label className="flex items-center justify-between gap-2">
                    <span>{messages.failoverRelayEnable}</span>
                    <Switch
                      data-testid="failover-relay-enable-switch"
                      checked={relay.enabled}
                      onCheckedChange={(checked) =>
                        void runGuarded(() => onUpdateFailoverRelay({ ...relay, enabled: checked }))
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{messages.failoverRelayOnError}</span>
                    <Switch
                      data-testid="failover-relay-on-error-switch"
                      checked={relay.onNetworkError}
                      onCheckedChange={(checked) =>
                        void runGuarded(() => onUpdateFailoverRelay({ ...relay, onNetworkError: checked }))
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{messages.failoverRelayOn5xx}</span>
                    <Switch
                      data-testid="failover-relay-on-5xx-switch"
                      checked={relay.on5xx}
                      onCheckedChange={(checked) =>
                        void runGuarded(() => onUpdateFailoverRelay({ ...relay, on5xx: checked }))
                      }
                    />
                  </label>

                  {relay.targets.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">{messages.failoverRelayEmpty}</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {relay.targets.map((target) => (
                        <div
                          key={target.id}
                          data-testid="failover-relay-target-item"
                          className="flex items-center justify-between gap-2 rounded-md border bg-muted/25 px-2.5 py-1.5"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Switch
                              checked={target.enabled}
                              aria-label={target.name}
                              onCheckedChange={(checked) =>
                                void runGuarded(() =>
                                  onUpdateFailoverRelay({
                                    ...relay,
                                    targets: relay.targets.map((t) =>
                                      t.id === target.id ? { ...t, enabled: checked } : t
                                    )
                                  })
                                )
                              }
                            />
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">{target.name}</span>
                              <span className="truncate font-mono text-[11px] text-muted-foreground">
                                {target.url}
                              </span>
                            </div>
                          </div>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`Remove relay ${target.name}`}
                            onClick={() =>
                              void runGuarded(() =>
                                onUpdateFailoverRelay({
                                  ...relay,
                                  targets: relay.targets.filter((t) => t.id !== target.id)
                                })
                              )
                            }
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      data-testid="failover-relay-name-input"
                      value={newRelayName}
                      onChange={(e) => setNewRelayName(e.target.value)}
                      placeholder={messages.multiServerNamePlaceholder}
                      className="h-7 text-xs"
                    />
                    <Input
                      data-testid="failover-relay-url-input"
                      value={newRelayUrl}
                      onChange={(e) => setNewRelayUrl(e.target.value)}
                      placeholder={messages.multiServerUrlPlaceholder}
                      className="h-7 font-mono text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="failover-relay-add-btn"
                      onClick={() => {
                        const url = newRelayUrl.trim();
                        if (!url) return;
                        const name = newRelayName.trim() || url.replace(/^https?:\/\//, '');
                        const id = `relay-${Date.now().toString(36)}`;
                        void runGuarded(() =>
                          onUpdateFailoverRelay({
                            ...relay,
                            enabled: true,
                            targets: [...relay.targets, { id, name, url, enabled: true }]
                          })
                        );
                        setNewRelayName('');
                        setNewRelayUrl('');
                      }}
                    >
                      <PlusIcon data-icon="inline-start" />
                      {messages.failoverRelayAddTarget}
                    </Button>
                  </div>
                </div>
              );
            })()}

            {/* Direct AI Agent MCP Connect (No CLI / Skill install needed once serve is running) */}
            {(() => {
              const effectiveBase = (proxyUrl || `http://127.0.0.1:${defaultProxyPort}`).replace(/\/$/, '');
              const mcpEndpoint = `${effectiveBase}/mcp`;
              const mcpCommands = [
                { id: 'claude', label: 'Claude Code', cmd: `claude mcp add --transport http proxybro ${mcpEndpoint}` },
                { id: 'codex', label: 'Codex CLI', cmd: `codex mcp add proxybro --url ${mcpEndpoint}` },
                { id: 'gemini', label: 'Gemini CLI', cmd: `gemini mcp add --transport http proxybro ${mcpEndpoint}` }
              ] as const;
              return (
                <div
                  data-testid="mcp-connect-section"
                  className="flex flex-col gap-2 rounded-md border bg-card p-3 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <TerminalIcon className="size-3.5 text-primary" />
                    <span>{messages.mcpDirectTitle}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{messages.mcpDirectDesc}</p>
                  <div className="flex flex-col gap-1.5">
                    {mcpCommands.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-md border bg-muted/25 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[10px] font-semibold text-muted-foreground">{item.label}</span>
                          <code className="truncate font-mono text-[11px] text-foreground">{item.cmd}</code>
                        </div>
                        <Button
                          size="xs"
                          variant="outline"
                          data-testid={`copy-mcp-cmd-${item.id}`}
                          onClick={() => {
                            void navigator.clipboard?.writeText(item.cmd).catch(() => {});
                            setCopiedMcpCmd(item.id);
                            window.setTimeout(() => setCopiedMcpCmd((cur) => (cur === item.id ? null : cur)), 1500);
                          }}
                        >
                          {copiedMcpCmd === item.id ? (
                            <CheckIcon data-icon="inline-start" />
                          ) : (
                            <CopyIcon data-icon="inline-start" />
                          )}
                          {copiedMcpCmd === item.id ? messages.copiedLink : messages.mcpDirectCopyCmd}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
