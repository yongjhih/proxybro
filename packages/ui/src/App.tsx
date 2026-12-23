import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_NETWORK_PROFILES,
  DEFAULT_FAILOVER_RELAY,
  DEFAULT_PORT,
  DEFAULT_SECURITY_POLICY,
  SUPPORTED_LOCALES,
  buildTrafficListEntries,
  buildViewLink,
  createEmptyViewState,
  encodeUtf8ToBase64,
  groupConsecutiveTrafficEntries,
  matchMethod,
  matchUrlPattern,
  matchesViewFilter,
  parseCurlCommand,
  resolveLocale,
  summarizeSidebar,
  trafficRecordToApiRequest,
  type ApiCollection,
  type ApiEnvironment,
  type ApiRequestItem,
  type FailoverRelayConfig,
  type HeaderRule,
  type Locale,
  type MockRule,
  type NetworkProfile,
  type PairedSessionView,
  type PairingRequestView,
  type ProxySettings,
  type RecipeName,
  type RestGroupKeyMode,
  type SecurityChangeRequestView,
  type StatusClass,
  type StreamCloseMode,
  type StreamGroupKeyMode,
  type StreamRule,
  type TrafficKind,
  type TrafficListEntry,
  type TrafficRecord,
  type ViewState
} from '@proxybro/core';
import {
  HostPasskeyRequiredError,
  MutualPasskeySecurityChangeRequiredError,
  ProxybroClient,
  SAMPLE_HEADERS,
  SAMPLE_MOCKS,
  SAMPLE_RECORDS,
  WritePasskeyRequiredError,
  assertDiscoverablePasskey,
  assertExistingPasskey,
  bootstrapFromLocation,
  discoverLoopbackProxyUrl,
  isLoopbackProxyUrl,
  registerAndSignPasskey,
  sanitizeProxyUrl,
  syncViewToUrl,
  type LocalPasskeyIdentity
} from '@proxybro/client';
import {
  ActivityIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  DownloadIcon,
  FingerprintIcon,
  GaugeIcon,
  GlobeIcon,
  LanguagesIcon,
  LayersIcon,
  Link2Icon,
  LocateFixedIcon,
  MessageSquareIcon,
  MoonIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SunIcon,
  TerminalIcon,
  Trash2Icon,
  WifiIcon,
  WifiOffIcon
} from 'lucide-react';
import { AiChatPane } from './components/AiChatPane';
import { ApiWorkbenchPane } from './components/ApiWorkbenchPane';
import { MockDialog } from './components/MockDialog';
import {
  HostPasskeyApprovalDialog,
  RemotePairingDialog,
  WritePasskeyPromptDialog
} from './components/PasskeyDialogs';
import { RecordInspector } from './components/RecordInspector';
import { RuleDrawer, type ProxyServerEndpoint } from './components/RuleDrawer';
import { TimelineOverview } from './components/TimelineOverview';
import { TrafficTable, type TrafficColumnId } from './components/TrafficTable';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from './components/ui/select';
import { Separator } from './components/ui/separator';
import { Switch } from './components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import { TooltipProvider } from './components/ui/tooltip';
import { MESSAGES } from './i18n/messages';
import { useLayoutPosture } from './hooks/use-layout-posture';
import { resolveDefaultHostBridge, type HostBridge } from './host-bridge';
import {
  loadUiPreferences,
  saveUiPreferences,
  type FoldLayoutMode,
  type InspectorPosition,
  type SyntaxTheme,
  type ThemePreset
} from './lib/ui-prefs';
import { cn } from './lib/utils';
import { VimProvider } from './lib/vim-context';

const LOCALE_LABELS: Record<Locale, string> = {
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어'
};

const STATUS_CLASSES: readonly StatusClass[] = ['2xx', '3xx', '4xx', '5xx', 'err'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const KINDS: readonly TrafficKind[] = ['http', 'https', 'ws', 'sse'];

function BrandMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-primary"
    >
      <rect x="2" y="2" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M5.5 7.5h5.5l-1.8-1.8M14.5 12.5H9l1.8 1.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface PendingWriteRetry {
  readonly mode: 'remote-write' | 'host-write';
  readonly actionLabel: string;
  readonly error?: string;
  readonly run: (token: string) => Promise<void>;
}

export interface ProxybroAppProps {
  readonly hostBridge?: HostBridge;
}

export function App(props?: ProxybroAppProps) {
  const hostBridge = useMemo(() => props?.hostBridge ?? resolveDefaultHostBridge(), [props?.hostBridge]);
  void hostBridge;
  const savedPrefs = useMemo(() => loadUiPreferences(), []);
  const boot = useMemo(() => bootstrapFromLocation(savedPrefs.defaultProxyPort), [savedPrefs.defaultProxyPort]);
  const [defaultProxyPort, setDefaultProxyPort] = useState<number>(
    () => savedPrefs.defaultProxyPort ?? DEFAULT_PORT
  );
  const [proxyUrl, setProxyUrl] = useState(boot.proxyUrl);
  const [apiKey, setApiKey] = useState(boot.apiKey ?? '');
  const [proxyServers, setProxyServers] = useState<readonly ProxyServerEndpoint[]>(() => [
    {
      id: 'primary',
      name: boot.isHosted ? 'Local Proxy' : 'Host Proxy',
      url: boot.proxyUrl || `http://127.0.0.1:${savedPrefs.defaultProxyPort ?? DEFAULT_PORT}`,
      enabled: true
    }
  ]);
  const [activeServerId, setActiveServerId] = useState('primary');
  const serverKeysRef = useRef<Map<string, string>>(
    new Map(boot.apiKey ? [['primary', boot.apiKey]] : [])
  );
  const [extraServerStatuses, setExtraServerStatuses] = useState<Record<string, boolean>>({});
  const [extraServerRecords, setExtraServerRecords] = useState<Record<string, readonly TrafficRecord[]>>({});
  const [sessionToken, setSessionToken] = useState<string>('');
  const [hostWriteToken, setHostWriteToken] = useState<string>('');
  const [isLoopbackHost, setIsLoopbackHost] = useState(!boot.isHosted);
  const [hasRegisteredDevices, setHasRegisteredDevices] = useState(false);
  const [connected, setConnected] = useState(false);

  const [locale, setLocale] = useState<Locale>(
    () =>
      savedPrefs.locale ??
      resolveLocale(typeof navigator !== 'undefined' ? navigator.languages : undefined)
  );
  const [dark, setDark] = useState<boolean>(
    () =>
      savedPrefs.dark ??
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  );
  const [themePreset, setThemePreset] = useState<ThemePreset>(() => savedPrefs.themePreset ?? 'default');
  const [syntaxTheme, setSyntaxTheme] = useState<SyntaxTheme>(() => savedPrefs.syntaxTheme ?? 'default');
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => savedPrefs.sidebarWidth ?? 224);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => savedPrefs.sidebarCollapsed ?? false);
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => savedPrefs.inspectorWidth ?? 440);
  const [inspectorHeight, setInspectorHeight] = useState<number>(() => savedPrefs.inspectorHeight ?? 300);
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(
    () => savedPrefs.inspectorCollapsed ?? false
  );
  const [inspectorPosition, setInspectorPosition] = useState<InspectorPosition>(
    () => savedPrefs.inspectorPosition ?? 'right'
  );
  const [foldLayoutMode, setFoldLayoutMode] = useState<FoldLayoutMode>(
    () => savedPrefs.foldLayoutMode ?? 'auto'
  );
  const layout = useLayoutPosture(foldLayoutMode);
  const effectiveInspectorPosition: InspectorPosition =
    layout.posture === 'tablet-portrait' && inspectorPosition === 'right'
      ? 'bottom'
      : inspectorPosition;
  const [timelineCollapsed, setTimelineCollapsed] = useState<boolean>(
    () => savedPrefs.timelineCollapsed ?? false
  );
  const [timelineShowHostTracks, setTimelineShowHostTracks] = useState<boolean>(
    () => savedPrefs.timelineShowHostTracks ?? false
  );
  const [timelineShowClientTracks, setTimelineShowClientTracks] = useState<boolean>(
    () => savedPrefs.timelineShowClientTracks ?? false
  );
  const [restGroupKeyMode, setRestGroupKeyMode] = useState<RestGroupKeyMode>(
    () => savedPrefs.restGroupKeyMode ?? 'default'
  );
  const [streamGroupKeyMode, setStreamGroupKeyMode] = useState<StreamGroupKeyMode>(
    () => savedPrefs.streamGroupKeyMode ?? 'auto'
  );
  const [streamGroupJsonFields, setStreamGroupJsonFields] = useState<string>(
    () => savedPrefs.streamGroupJsonFields ?? 'type, symbol'
  );
  const [sortBy, setSortBy] = useState<TrafficColumnId | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [view, setView] = useState<ViewState>(() => ({
    ...boot.initialView,
    ...(boot.initialView.expandStreams !== false && savedPrefs.expandStreams !== undefined
      ? { expandStreams: savedPrefs.expandStreams }
      : {}),
    ...(boot.initialView.groupConsecutive !== false && savedPrefs.groupConsecutive !== undefined
      ? { groupConsecutive: savedPrefs.groupConsecutive }
      : {})
  }));
  const [selectedFrameId, setSelectedFrameId] = useState<string | undefined>(undefined);
  const [scrollToSelectedToken, setScrollToSelectedToken] = useState(0);
  const [checkedRecordIds, setCheckedRecordIds] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [visibleTimeSpan, setVisibleTimeSpan] = useState<readonly [number, number] | undefined>(undefined);
  const [records, setRecords] = useState<readonly TrafficRecord[]>(SAMPLE_RECORDS);
  const [mocks, setMocks] = useState<readonly MockRule[]>(SAMPLE_MOCKS);
  const [headerRules, setHeaderRules] = useState<readonly HeaderRule[]>(SAMPLE_HEADERS);
  const [streamRules, setStreamRules] = useState<readonly StreamRule[]>([]);
  const [settings, setSettings] = useState<ProxySettings>(() => ({
    mocksEnabled: true,
    recordingEnabled: true,
    activeNetworkProfileId: null,
    networkProfiles: [...BUILTIN_NETWORK_PROFILES],
    upstreamProxies: [],
    failoverRelay: DEFAULT_FAILOVER_RELAY,
    requirePasskeyApproval: true,
    security: DEFAULT_SECURITY_POLICY,
    defaultLocale: 'en'
  }));
  const [sessions, setSessions] = useState<readonly PairedSessionView[]>([]);

  // Responsive layout states (Desktop / Duo Foldable / Tablet / Narrow Phone)
  const [workspaceMode, setWorkspaceMode] = useState<'traffic' | 'workbench'>('traffic');
  const [wbCollections, setWbCollections] = useState<readonly ApiCollection[]>([]);
  const [wbEnvironments, setWbEnvironments] = useState<readonly ApiEnvironment[]>([]);
  const [wbActiveEnvId, setWbActiveEnvId] = useState<string | null>(null);
  const [wbActiveColId, setWbActiveColId] = useState<string | null>(null);
  const [wbDraft, setWbDraft] = useState<ApiRequestItem>(() => ({
    id: 'req-draft-1',
    name: 'GET /v2/feed',
    method: 'GET',
    url: 'https://api.example.test/v2/feed',
    headers: { accept: 'application/json' },
    assertions: [
      { id: 'a-init', name: 'Status is 200', source: 'status', operator: 'eq', expected: '200', enabled: true }
    ],
    extractors: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  }));
  const [tabletSidebarOpen, setTabletSidebarOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'sidebar' | 'traffic' | 'inspector' | 'chat'>('traffic');

  // Global Vim Mode state (syncs with BodyViewerEditor & enables global Esc, /, : commands)
  const [vimMode, setVimMode] = useState<boolean>(() => savedPrefs.vimMode ?? false);
  const [globalVimCmdOpen, setGlobalVimCmdOpen] = useState(false);
  const [globalVimCmdText, setGlobalVimCmdText] = useState('');
  const [globalVimNotice, setGlobalVimNotice] = useState<string | null>(null);
  const globalVimPendingRef = useRef('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'settings' | 'rules'>('settings');
  const [drawerTab, setDrawerTab] = useState<'headers' | 'streams' | 'security' | 'appearance' | 'settings'>('settings');
  const [mockDialogOpen, setMockDialogOpen] = useState(false);
  const [editingMockId, setEditingMockId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [simulating, setSimulating] = useState(false);

  // Mutual Passkey & Per-Write Passkey states (kept strictly in memory)
  const [hostPendingPairing, setHostPendingPairing] = useState<PairingRequestView | null>(null);
  const [hostPendingSecChange, setHostPendingSecChange] = useState<SecurityChangeRequestView | null>(null);
  const [remotePairOpen, setRemotePairOpen] = useState(false);
  const [remotePairing, setRemotePairing] = useState<PairingRequestView | null>(null);
  const [remotePollSecret, setRemotePollSecret] = useState<string>('');
  const [clientPasskeyIdentity, setClientPasskeyIdentity] = useState<LocalPasskeyIdentity | null>(null);
  const [hostPasskeyIdentity, setHostPasskeyIdentity] = useState<LocalPasskeyIdentity | null>(null);
  const [pendingWriteRetry, setPendingWriteRetry] = useState<PendingWriteRetry | null>(null);

  const filterInputRef = useRef<HTMLInputElement>(null);
  const t = MESSAGES[locale];

  const client = useMemo(
    () =>
      new ProxybroClient({
        baseUrl: proxyUrl,
        ...(apiKey ? { apiKey } : {}),
        ...(sessionToken ? { sessionToken } : {}),
        ...(hostWriteToken ? { hostWriteToken } : {})
      }),
    [proxyUrl, apiKey, sessionToken, hostWriteToken]
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    document.documentElement.dataset.themePreset = themePreset;
    document.documentElement.dataset.syntaxTheme = syntaxTheme;
  }, [themePreset, syntaxTheme]);

  useEffect(() => {
    saveUiPreferences({
      vimMode,
      dark,
      locale,
      defaultProxyPort,
      themePreset,
      syntaxTheme,
      sidebarWidth,
      sidebarCollapsed,
      inspectorWidth,
      inspectorHeight,
      inspectorCollapsed,
      inspectorPosition,
      foldLayoutMode,
      timelineCollapsed,
      timelineShowHostTracks,
      timelineShowClientTracks,
      restGroupKeyMode,
      streamGroupKeyMode,
      streamGroupJsonFields,
      expandStreams: view.expandStreams !== false,
      groupConsecutive: view.groupConsecutive !== false
    });
  }, [
    vimMode,
    dark,
    locale,
    defaultProxyPort,
    themePreset,
    syntaxTheme,
    sidebarWidth,
    sidebarCollapsed,
    inspectorWidth,
    inspectorHeight,
    inspectorCollapsed,
    inspectorPosition,
    foldLayoutMode,
    timelineCollapsed,
    timelineShowHostTracks,
    timelineShowClientTracks,
    restGroupKeyMode,
    streamGroupKeyMode,
    streamGroupJsonFields,
    view.expandStreams,
    view.groupConsecutive
  ]);

  useEffect(() => {
    syncViewToUrl(view, boot.isHosted);
  }, [view, boot.isHosted]);

  const loadAll = useCallback(async () => {
    try {
      const health = await client.health();
      if (!health.ok) throw new Error('Proxy unavailable');
      setIsLoopbackHost(health.isLoopback);
      setHasRegisteredDevices(Boolean(health.hasRegisteredDevices));

      if (!health.authorized) {
        setConnected(false);
        if (!health.isLoopback && health.security.requireRemoteAuth) {
          setRemotePairOpen(true);
        }
        return;
      }

      setConnected(true);
      const [recRes, mList, hList, sList, cfg] = await Promise.all([
        client.listRecords({ includeArchived: true }, 2000),
        client.listMocks(),
        client.listHeaderRules(),
        client.listStreamRules(),
        client.getSettings()
      ]);
      setRecords(recRes.records);
      setMocks(mList);
      setHeaderRules(hList);
      setStreamRules(sList);
      setSettings(cfg);
      void client
        .getWorkbench()
        .then((wb) => {
          setWbCollections(wb.collections);
          setWbEnvironments(wb.environments);
          setWbActiveEnvId(wb.activeEnvironmentId);
        })
        .catch(() => {});

      if (health.isLoopback) {
        const [sessList, pending, pendingSec] = await Promise.all([
          client.listSessions(),
          client.listPendingPairings(),
          client.listPendingSecurityChanges()
        ]);
        setSessions(sessList);
        if (pending.length > 0) setHostPendingPairing(pending[0] ?? null);
        if (pendingSec.length > 0) setHostPendingSecChange(pendingSec[0] ?? null);
      } else {
        setSessions([]);
      }
    } catch {
      // If localhost default/configured port is occupied and server auto-incremented (e.g. 8888 -> 8889),
      // probe consecutive loopback ports automatically and hop the client connection to it.
      const fallbackSeed =
        proxyUrl ||
        (typeof window !== 'undefined' && isLoopbackProxyUrl(window.location.origin)
          ? `http://127.0.0.1:${defaultProxyPort}`
          : '');
      if (fallbackSeed && isLoopbackProxyUrl(fallbackSeed)) {
        const discovered = await discoverLoopbackProxyUrl(fallbackSeed, {
          defaultPort: defaultProxyPort,
          ...(apiKey ? { apiKey } : {}),
          ...(sessionToken ? { sessionToken } : {})
        });
        if (discovered && discovered !== proxyUrl) {
          setProxyUrl(discovered);
          setProxyServers((prev) =>
            prev.map((s) => (s.id === activeServerId ? { ...s, url: discovered } : s))
          );
          return;
        }
      }
      setConnected(false);
    }
  }, [client, proxyUrl, defaultProxyPort, apiKey, sessionToken, activeServerId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live authenticated SSE ingestion (supports both loopback and remote x-proxybro-session headers, batched at 100ms)
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    const pendingUpserts = new Map<string, TrafficRecord>();
    let flushTimer: number | null = null;

    const flush = () => {
      flushTimer = null;
      if (pendingUpserts.size === 0) return;
      const batch = new Map(pendingUpserts);
      pendingUpserts.clear();
      setRecords((prev) => {
        const byId = new Map(prev.map((r) => [r.id, r]));
        const added: TrafficRecord[] = [];
        for (const [id, rec] of batch) {
          if (byId.has(id)) byId.set(id, rec);
          else added.push(rec);
        }
        const merged = [...added, ...prev.map((r) => byId.get(r.id) ?? r)];
        return merged.slice(0, 50_000);
      });
    };

    const scheduleFlush = () => {
      if (flushTimer === null) flushTimer = window.setTimeout(flush, 100);
    };

    const dispatchEvent = (eventType: string, rawData: string) => {
      try {
        const parsed = JSON.parse(rawData) as Record<string, unknown>;
        if (eventType === 'record_upsert' && parsed.record) {
          const rec = parsed.record as TrafficRecord;
          pendingUpserts.set(rec.id, rec);
          scheduleFlush();
        } else if (eventType === 'record_delete' && typeof parsed.id === 'string') {
          setRecords((prev) => prev.filter((r) => r.id !== parsed.id));
        } else if (eventType === 'records_bulk_updated') {
          void client.listRecords({ includeArchived: true }, 2000).then((res) => setRecords(res.records)).catch(() => {});
        } else if (eventType === 'rules_updated') {
          void Promise.all([client.listMocks(), client.listHeaderRules(), client.listStreamRules()]).then(
            ([m, h, s]) => {
              setMocks(m);
              setHeaderRules(h);
              setStreamRules(s);
            }
          );
        } else if (eventType === 'settings_updated' && parsed.settings) {
          setSettings(parsed.settings as ProxySettings);
        } else if (eventType === 'app_focus_view' && parsed.view) {
          setView((prev) => ({ ...prev, ...(parsed.view as Partial<ViewState>) }));
        } else if (eventType === 'pair_request' && parsed.pairing) {
          setHostPendingPairing(parsed.pairing as PairingRequestView);
        } else if (eventType === 'pair_updated' && parsed.pairing) {
          const p = parsed.pairing as PairingRequestView;
          setHostPendingPairing((cur) => (cur?.pairId === p.pairId && p.status !== 'pending' ? null : cur));
          if (isLoopbackHost) void client.listSessions().then(setSessions).catch(() => {});
        } else if (eventType === 'security_change_request' && parsed.change) {
          setHostPendingSecChange(parsed.change as SecurityChangeRequestView);
        } else if (eventType === 'security_change_updated' && parsed.change) {
          const c = parsed.change as SecurityChangeRequestView;
          setHostPendingSecChange((cur) => (cur?.changeId === c.changeId && c.status !== 'pending' ? null : cur));
        }
      } catch {
        // ignore malformed SSE frame
      }
    };

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connectSse = async () => {
      try {
        const res = await fetch(`${proxyUrl.replace(/\/$/, '')}/api/events`, {
          headers: client.buildHeaders(),
          signal: controller.signal
        });
        if (!res.ok || !res.body) throw new Error('SSE stream unavailable');
        if (isLoopbackHost) {
          void Promise.all([client.listPendingPairings(), client.listPendingSecurityChanges()])
            .then(([p, sc]) => {
              if (p.length > 0) setHostPendingPairing(p[0] ?? null);
              if (sc.length > 0) setHostPendingSecChange(sc[0] ?? null);
            })
            .catch(() => {});
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            let evType = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) evType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            if (dataLines.length > 0) dispatchEvent(evType, dataLines.join('\n'));
          }
        }
      } catch {
        // aborted or disconnected
      }
      if (!cancelled) {
        reconnectTimer = window.setTimeout(() => void connectSse(), 2000);
      }
    };

    void connectSse();

    return () => {
      cancelled = true;
      controller.abort();
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [connected, proxyUrl, client, isLoopbackHost]);

  // Poll pairing status while remote pairing dialog is waiting on host passkey
  useEffect(() => {
    if (!remotePairing || !remotePollSecret || remotePairing.status !== 'pending') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await client.getPairingStatus(remotePairing.pairId, remotePollSecret);
        setRemotePairing(res.pairing);
        if (res.pairing.status === 'paired' && res.sessionToken) {
          setSessionToken(res.sessionToken);
          setRemotePairOpen(false);
          setRemotePairing(null);
          setRemotePollSecret('');
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [remotePairing, remotePollSecret, client]);

  const verifyHostWriteOnce = useCallback(
    async (actionLabel: string): Promise<string> => {
      const ch = await client.requestHostChallenge(actionLabel);
      const knownIdentity =
        hostPasskeyIdentity ??
        (ch.pinnedCredentialId && ch.pinnedPublicKeySpki
          ? { credentialId: ch.pinnedCredentialId, publicKeySpki: ch.pinnedPublicKeySpki }
          : null);
      let proof;
      if (knownIdentity) {
        setHostPasskeyIdentity(knownIdentity);
        proof = await assertExistingPasskey(ch.challenge, knownIdentity);
      } else {
        const reg = await registerAndSignPasskey(ch.challenge, 'proxybro Host');
        setHostPasskeyIdentity(reg.identity);
        proof = reg.proof;
      }
      const ver = await client.verifyHostChallenge(ch.challengeId, proof);
      setHostWriteToken(ver.hostWriteToken);
      client.setHostWriteToken(ver.hostWriteToken);
      return ver.hostWriteToken;
    },
    [client, hostPasskeyIdentity]
  );

  const verifyRemoteWriteOnce = useCallback(
    async (actionLabel: string): Promise<string> => {
      if (!clientPasskeyIdentity) {
        throw new Error('Please pair this device with Passkey first.');
      }
      const ch = await client.requestWriteChallenge(actionLabel);
      const proof = await assertExistingPasskey(ch.challenge, clientPasskeyIdentity);
      const ver = await client.verifyWriteChallenge(ch.challengeId, proof);
      return ver.writeToken;
    },
    [client, clientPasskeyIdentity]
  );

  /**
   * Executes a server write:
   * - On localhost: reading requires no auth; first write directly pops the OS/browser
   *   Host Passkey sheet (no extra intermediate modal button!) and caches `hostWriteToken`.
   * - On non-loopback remote devices: directly pops this device's Passkey sheet.
   * - Only falls back to `WritePasskeyPromptDialog` if the browser blocks or cancels
   *   the direct Passkey ceremony so the user can see the reason and retry.
   */
  const executeWithWritePasskey = useCallback(
    async (actionLabel: string, fn: (writeToken?: string, hostToken?: string) => Promise<void>) => {
      try {
        await fn(undefined, hostWriteToken || undefined);
      } catch (err) {
        if (err instanceof HostPasskeyRequiredError) {
          try {
            const newHostToken = await verifyHostWriteOnce(actionLabel);
            await fn(undefined, newHostToken);
            return;
          } catch (passkeyErr) {
            setPendingWriteRetry({
              mode: 'host-write',
              actionLabel,
              error: passkeyErr instanceof Error ? passkeyErr.message : String(passkeyErr),
              run: async (newHostToken: string) => {
                await fn(undefined, newHostToken);
              }
            });
            return;
          }
        }
        if (err instanceof WritePasskeyRequiredError) {
          try {
            const writeToken = await verifyRemoteWriteOnce(actionLabel);
            await fn(writeToken, undefined);
            return;
          } catch (passkeyErr) {
            setPendingWriteRetry({
              mode: 'remote-write',
              actionLabel,
              error: passkeyErr instanceof Error ? passkeyErr.message : String(passkeyErr),
              run: async (writeToken: string) => {
                await fn(writeToken, undefined);
              }
            });
            return;
          }
        }
        throw err;
      }
    },
    [hostWriteToken, verifyHostWriteOnce, verifyRemoteWriteOnce]
  );

  const handleSelectNetworkProfile = useCallback(
    async (profileId: string | null, customProfile?: NetworkProfile) => {
      if (!connected) {
        setSettings((prev) => {
          const nextProfiles = customProfile
            ? [...prev.networkProfiles.filter((p) => p.id !== customProfile.id), customProfile]
            : prev.networkProfiles;
          return {
            ...prev,
            networkProfiles: nextProfiles,
            activeNetworkProfileId: profileId
          };
        });
        return;
      }
      await executeWithWritePasskey('PATCH /api/settings (networkProfile)', async (wt) => {
        const updated = await client.setNetworkProfile(profileId, customProfile, wt);
        setSettings(updated);
      });
    },
    [connected, client, executeWithWritePasskey]
  );

  // Poll any additional enabled peer proxy servers and aggregate their records seamlessly
  useEffect(() => {
    const secondary = proxyServers.filter((s) => s.id !== activeServerId && s.enabled);
    if (secondary.length === 0) {
      setExtraServerStatuses({});
      setExtraServerRecords({});
      return;
    }
    let cancelled = false;
    const pollPeers = async () => {
      const nextStatuses: Record<string, boolean> = {};
      const nextRecords: Record<string, readonly TrafficRecord[]> = {};
      await Promise.all(
        secondary.map(async (srv) => {
          try {
            const key = serverKeysRef.current.get(srv.id);
            const peerClient = new ProxybroClient({
              baseUrl: srv.url,
              ...(key ? { apiKey: key } : {})
            });
            const health = await peerClient.health();
            if (!health.ok || !health.authorized) {
              nextStatuses[srv.id] = false;
              return;
            }
            nextStatuses[srv.id] = true;
            const res = await peerClient.listRecords({ includeArchived: true }, 500);
            nextRecords[srv.id] = res.records.map((r) => ({
              ...r,
              id: `${srv.id}::${r.id}`,
              client: {
                ...r.client,
                id: `${srv.id}:${r.client.id}`,
                label: `[${srv.name}] ${r.client.label}`
              }
            }));
          } catch {
            nextStatuses[srv.id] = false;
          }
        })
      );
      if (!cancelled) {
        setExtraServerStatuses(nextStatuses);
        setExtraServerRecords(nextRecords);
      }
    };
    void pollPeers();
    const timer = window.setInterval(() => void pollPeers(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [proxyServers, activeServerId]);

  const allRecords = useMemo(() => {
    const extras = Object.values(extraServerRecords).flat();
    if (extras.length === 0) return records;
    return [...records, ...extras].sort((a, b) => b.timing.startedAt - a.timing.startedAt);
  }, [records, extraServerRecords]);

  const onlineServerCount = useMemo(() => {
    let count = connected ? 1 : 0;
    for (const srv of proxyServers) {
      if (srv.id !== activeServerId && srv.enabled && extraServerStatuses[srv.id]) {
        count += 1;
      }
    }
    return count;
  }, [connected, proxyServers, activeServerId, extraServerStatuses]);

  const serversWithStatus = useMemo<readonly ProxyServerEndpoint[]>(
    () =>
      proxyServers.map((s) => ({
        ...s,
        online: s.id === activeServerId ? connected : Boolean(extraServerStatuses[s.id])
      })),
    [proxyServers, activeServerId, connected, extraServerStatuses]
  );

  const handleToggleMocksMaster = useCallback(
    async (enabled: boolean) => {
      if (!connected) {
        setSettings((prev) => ({ ...prev, mocksEnabled: enabled }));
        return;
      }
      await executeWithWritePasskey('PATCH /api/settings (mocksEnabled)', async (wt) => {
        const updated = await client.setMocksEnabled(enabled, wt);
        setSettings(updated);
      });
    },
    [connected, client, executeWithWritePasskey]
  );

  const handleToggleRecording = useCallback(
    async (enabled: boolean) => {
      if (!connected) {
        setSettings((prev) => ({ ...prev, recordingEnabled: enabled }));
        return;
      }
      await executeWithWritePasskey('PATCH /api/settings (recordingEnabled)', async (wt) => {
        const updated = await client.setRecordingEnabled(enabled, wt);
        setSettings(updated);
      });
    },
    [connected, client, executeWithWritePasskey]
  );

  const availableMockClients = useMemo(() => {
    const map = new Map<string, { readonly id: string; readonly label: string }>();
    for (const r of allRecords) {
      if (r.client.id && !map.has(r.client.id)) {
        map.set(r.client.id, { id: r.client.id, label: r.client.label || r.client.id });
      }
    }
    for (const m of mocks) {
      if (m.clientScope.mode === 'selected') {
        for (const cid of m.clientScope.clients) {
          if (cid && !map.has(cid)) map.set(cid, { id: cid, label: cid });
        }
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [allRecords, mocks]);

  const handleUpdateFailoverRelay = useCallback(
    async (nextRelay: FailoverRelayConfig) => {
      if (!connected) {
        setSettings((prev) => ({ ...prev, failoverRelay: nextRelay }));
        return;
      }
      await executeWithWritePasskey('PATCH /api/settings (failoverRelay)', async (wt) => {
        const updated = await client.updateFailoverRelay(nextRelay, wt);
        setSettings(updated);
      });
    },
    [connected, client, executeWithWritePasskey]
  );

  const filteredRecords = useMemo(
    () => allRecords.filter((r) => matchesViewFilter(r, view)),
    [allRecords, view]
  );

  const expandStreams = view.expandStreams !== false;
  const groupConsecutive = view.groupConsecutive !== false;

  const totalStreamFrameCount = useMemo(() => {
    let count = 0;
    for (const r of filteredRecords) {
      if ((r.kind === 'ws' || r.kind === 'sse') && r.frames) {
        count += r.frames.length;
      }
    }
    return count;
  }, [filteredRecords]);

  const trafficEntries = useMemo(
    () =>
      buildTrafficListEntries(filteredRecords, {
        expandStreams,
        ...(view.timeRange ? { timeRange: view.timeRange } : {}),
        query: view.query
      }),
    [filteredRecords, expandStreams, view.timeRange, view.query]
  );

  const sortedTrafficEntries = useMemo<readonly TrafficListEntry[]>(() => {
    if (!sortBy) return trafficEntries;
    const dir = sortDir === 'asc' ? 1 : -1;
    const compare = (a: TrafficListEntry, b: TrafficListEntry): number => {
      switch (sortBy) {
        case 'seq': {
          const sa = a.record.seq ?? 0;
          const sb = b.record.seq ?? 0;
          if (sa !== sb) return (sa - sb) * dir;
          const fa = a.entryType === 'stream_frame' ? a.frameIndex : 0;
          const fb = b.entryType === 'stream_frame' ? b.frameIndex : 0;
          return (fa - fb) * dir;
        }
        case 'status': {
          const sa = a.record.error ? 999 : (a.record.status ?? 0);
          const sb = b.record.error ? 999 : (b.record.status ?? 0);
          return (sa - sb) * dir;
        }
        case 'method': {
          const ma = a.entryType === 'stream_frame' ? (a.record.kind === 'sse' ? 'SSE' : 'WS') : a.record.method;
          const mb = b.entryType === 'stream_frame' ? (b.record.kind === 'sse' ? 'SSE' : 'WS') : b.record.method;
          return ma.localeCompare(mb) * dir;
        }
        case 'path': {
          const pa = a.entryType === 'stream_frame' ? a.frame.data : `${a.record.path}${a.record.query ? `?${a.record.query}` : ''}`;
          const pb = b.entryType === 'stream_frame' ? b.frame.data : `${b.record.path}${b.record.query ? `?${b.record.query}` : ''}`;
          return pa.localeCompare(pb) * dir;
        }
        case 'host':
          return a.record.host.localeCompare(b.record.host) * dir;
        case 'client':
          return a.record.client.label.localeCompare(b.record.client.label) * dir;
        case 'changes':
          return (a.record.mutations.length - b.record.mutations.length) * dir;
        case 'waterfall':
          return (a.timestamp - b.timestamp) * dir;
        case 'time': {
          const ta =
            a.entryType === 'stream_frame'
              ? Math.max(0, a.frame.timestamp - a.record.timing.startedAt)
              : a.record.timing.totalMs;
          const tb =
            b.entryType === 'stream_frame'
              ? Math.max(0, b.frame.timestamp - b.record.timing.startedAt)
              : b.record.timing.totalMs;
          return (ta - tb) * dir;
        }
      }
    };
    return [...trafficEntries].sort(compare);
  }, [trafficEntries, sortBy, sortDir]);

  const handleToggleSort = useCallback(
    (colId: TrafficColumnId) => {
      const defaultDir: 'asc' | 'desc' =
        colId === 'time' || colId === 'status' || colId === 'seq' || colId === 'changes' || colId === 'waterfall'
          ? 'desc'
          : 'asc';
      if (sortBy !== colId) {
        setSortBy(colId);
        setSortDir(defaultDir);
      } else if (sortDir === defaultDir) {
        setSortDir(defaultDir === 'desc' ? 'asc' : 'desc');
      } else {
        setSortBy(null);
      }
    },
    [sortBy, sortDir]
  );

  const groupingConfig = useMemo(
    () => ({
      restMode: restGroupKeyMode,
      streamMode: streamGroupKeyMode,
      streamJsonFields: streamGroupJsonFields
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }),
    [restGroupKeyMode, streamGroupKeyMode, streamGroupJsonFields]
  );

  const trafficRows = useMemo(
    () =>
      groupConsecutiveTrafficEntries(sortedTrafficEntries, {
        groupConsecutive,
        expandedGroupKeys,
        grouping: groupingConfig
      }),
    [sortedTrafficEntries, groupConsecutive, expandedGroupKeys, groupingConfig]
  );

  const toggleGroupExpanded = useCallback((groupKey: string) => {
    setExpandedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  const activeFilteredIds = useMemo(
    () => filteredRecords.filter((r) => !r.archived).map((r) => r.id),
    [filteredRecords]
  );

  const checkedActiveIds = useMemo(
    () => activeFilteredIds.filter((id) => checkedRecordIds.has(id)),
    [activeFilteredIds, checkedRecordIds]
  );

  const archiveTargetIds = checkedActiveIds.length > 0 ? checkedActiveIds : activeFilteredIds;

  const archivedIds = useMemo(
    () => records.filter((r) => r.archived).map((r) => r.id),
    [records]
  );
  const archivedCount = archivedIds.length;

  const handleArchiveCurrentList = useCallback(async () => {
    if (archiveTargetIds.length === 0) return;
    const idSet = new Set(archiveTargetIds);
    const applyArchiveLocally = () => {
      setRecords((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, archived: true } : r)));
      setCheckedRecordIds(new Set());
      setSelectedFrameId(undefined);
      setView((v) => {
        const next: ViewState = {
          ...v,
          includeArchived: false
        };
        if (v.selectedRecordId && idSet.has(v.selectedRecordId)) {
          delete (next as { selectedRecordId?: string }).selectedRecordId;
        }
        return next;
      });
    };
    if (!connected) {
      applyArchiveLocally();
      return;
    }
    await executeWithWritePasskey('POST /api/records/archive', async (wt) => {
      await client.archiveRecords(archiveTargetIds, true, wt);
      applyArchiveLocally();
    });
  }, [archiveTargetIds, connected, client, executeWithWritePasskey]);

  const handleUnarchiveAll = useCallback(async () => {
    if (archivedIds.length === 0) return;
    if (!connected) {
      const idSet = new Set(archivedIds);
      setRecords((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, archived: false } : r)));
      return;
    }
    await executeWithWritePasskey('POST /api/records/archive (unarchive)', async (wt) => {
      await client.archiveRecords(archivedIds, false, wt);
      const idSet = new Set(archivedIds);
      setRecords((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, archived: false } : r)));
    });
  }, [archivedIds, connected, client, executeWithWritePasskey]);

  const handleDeleteArchivedAll = useCallback(async () => {
    if (archivedCount === 0) return;
    if (!connected) {
      setRecords((prev) => prev.filter((r) => !r.archived));
      return;
    }
    await executeWithWritePasskey('DELETE /api/records/archived', async (wt) => {
      await client.deleteArchivedRecords(undefined, wt);
      setRecords((prev) => prev.filter((r) => !r.archived));
    });
  }, [archivedCount, connected, client, executeWithWritePasskey]);

  const sidebar = useMemo(
    () =>
      summarizeSidebar(records, {
        selectedClients: view.clients,
        ...(view.timeRange ? { timeRange: view.timeRange } : {}),
        includeArchived: view.includeArchived
      }),
    [records, view.clients, view.timeRange, view.includeArchived]
  );

  const selectedRecord = useMemo(
    () =>
      filteredRecords.find((r) => r.id === view.selectedRecordId) ??
      records.find((r) => r.id === view.selectedRecordId),
    [filteredRecords, records, view.selectedRecordId]
  );

  const handleJumpToSelected = useCallback(() => {
    if (!selectedRecord) return;
    const isVisibleInFiltered = filteredRecords.some((r) => r.id === selectedRecord.id);
    if (!isVisibleInFiltered || (selectedFrameId && !expandStreams)) {
      setView((v) => {
        if (!isVisibleInFiltered) {
          return {
            ...createEmptyViewState(),
            selectedRecordId: selectedRecord.id,
            includeArchived: selectedRecord.archived || v.includeArchived,
            expandStreams: selectedFrameId ? true : v.expandStreams,
            groupConsecutive: v.groupConsecutive
          };
        }
        return { ...v, expandStreams: true };
      });
    } else {
      // If selected item is buried inside a collapsed group (not its head), expand that group so it's directly visible
      const hiddenInGroup = trafficRows.find(
        (row) =>
          row.rowType === 'group' &&
          !row.expanded &&
          row.entries.some((e) =>
            selectedFrameId
              ? e.entryType === 'stream_frame' &&
                e.record.id === selectedRecord.id &&
                e.frame.id === selectedFrameId
              : e.entryType === 'record' && e.record.id === selectedRecord.id
          )
      );
      if (hiddenInGroup) {
        setExpandedGroupKeys((prev) => {
          const next = new Set(prev);
          next.add(hiddenInGroup.key);
          return next;
        });
      }
    }
    setMobilePane('traffic');
    setScrollToSelectedToken((n) => n + 1);
  }, [selectedRecord, filteredRecords, selectedFrameId, expandStreams, trafficRows]);

  const handleSimulateTraffic = useCallback(async () => {
    setSimulating(true);
    try {
      if (!connected) {
        const now = Date.now();
        // Evaluate local Mock Rules in Browse Mode so playing with Mocks + Simulate works end-to-end offline!
        const checkoutUrl = 'https://api.example.test/v1/checkout';
        const checkoutClientId = 'lan:192.168.1.42';
        const matchedMock =
          settings.mocksEnabled === false
            ? undefined
            : mocks.find(
                (m) =>
                  m.enabled &&
                  matchMethod(m.method, 'POST') &&
                  matchUrlPattern(m.urlPattern, checkoutUrl) &&
                  (m.clientScope.mode === 'all' || m.clientScope.clients.includes(checkoutClientId))
              );
        if (matchedMock) {
          setMocks((prev) =>
            prev.map((m) => (m.id === matchedMock.id ? { ...m, hitCount: m.hitCount + 1 } : m))
          );
        }
        if (settings.recordingEnabled === false) {
          return;
        }
        setRecords((prev) => {
          const baseSeq = prev.reduce((max, r) => Math.max(max, r.seq ?? 0), 0);
          const heartbeatBatch: TrafficRecord[] = [0, 1, 2].map((i) => ({
            id: `sim-preview-${now}-${i}`,
            seq: baseSeq + i + 1,
            kind: 'https',
            method: 'GET',
            url: 'https://api.example.test/v1/heartbeat',
            scheme: 'https',
            host: 'api.example.test',
            path: '/v1/heartbeat',
            query: '',
            status: 200,
            contentType: 'application/json',
            requestHeaders: { host: 'api.example.test' },
            responseHeaders: { 'content-type': 'application/json' },
            responseBody: {
              encoding: 'utf8',
              content: JSON.stringify({ status: 'ok', simulated: true, tick: i + 1 }),
              byteLength: 42,
              truncated: false
            },
            client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
            timing: { startedAt: now + i * 25, waitingMs: 18, downloadingMs: 6, totalMs: 24 },
            archived: false,
            mutations: []
          }));
          const rejsonBody = JSON.stringify({
            user: 'demo',
            meta: JSON.stringify({ plan: 'pro', flags: JSON.stringify({ rejson: true }) }),
            configB64: encodeUtf8ToBase64(JSON.stringify({ region: 'ap-east-1', sandbox: true }))
          });
          const profileRec: TrafficRecord = {
            id: `sim-preview-${now}-profile`,
            seq: baseSeq + 4,
            kind: 'https',
            method: 'GET',
            url: 'https://api.example.test/v2/profile',
            scheme: 'https',
            host: 'api.example.test',
            path: '/v2/profile',
            query: '',
            status: 200,
            contentType: 'application/json',
            requestHeaders: { host: 'api.example.test' },
            responseHeaders: { 'content-type': 'application/json' },
            responseBody: {
              encoding: 'utf8',
              content: rejsonBody,
              byteLength: rejsonBody.length,
              truncated: false,
              contentType: 'application/json'
            },
            client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
            timing: { startedAt: now + 90, waitingMs: 22, downloadingMs: 9, totalMs: 31 },
            archived: false,
            mutations: []
          };
          const checkoutBody =
            matchedMock && matchedMock.action === 'respond'
              ? (matchedMock.body ?? '{}')
              : JSON.stringify({ ok: false, error: 'simulated_upstream_timeout' });
          const checkoutRec: TrafficRecord = {
            id: `sim-preview-${now}-checkout`,
            seq: baseSeq + 5,
            kind: 'https',
            method: 'POST',
            url: checkoutUrl,
            scheme: 'https',
            host: 'api.example.test',
            path: '/v1/checkout',
            query: '',
            status:
              matchedMock && matchedMock.action === 'respond'
                ? (matchedMock.status ?? 200)
                : matchedMock?.action === 'block'
                  ? undefined
                  : 503,
            ...(matchedMock?.action === 'block' ? { error: 'Blocked by local mock' } : {}),
            contentType: 'application/json',
            requestHeaders: { host: 'api.example.test', 'content-type': 'application/json' },
            responseHeaders: { 'content-type': 'application/json' },
            responseBody: {
              encoding: 'utf8',
              content: checkoutBody,
              byteLength: checkoutBody.length,
              truncated: false,
              contentType: 'application/json'
            },
            client: { id: 'lan:192.168.1.42', kind: 'lan', label: 'QA Phone' },
            timing: { startedAt: now + 130, waitingMs: 44, downloadingMs: 12, totalMs: 56 },
            archived: false,
            mutations: matchedMock
              ? [
                  {
                    ruleId: matchedMock.id,
                    ruleName: matchedMock.name,
                    kind: 'mock',
                    summary:
                      matchedMock.action === 'block'
                        ? 'blocked'
                        : `mock ${matchedMock.status ?? 200}`
                  }
                ]
              : []
          };
          const sseRec: TrafficRecord = {
            id: `sim-preview-${now}-sse`,
            seq: baseSeq + 6,
            kind: 'sse',
            method: 'GET',
            url: 'https://api.example.test/v1/events',
            scheme: 'https',
            host: 'api.example.test',
            path: '/v1/events',
            query: '',
            status: 200,
            contentType: 'text/event-stream',
            requestHeaders: { host: 'api.example.test', accept: 'text/event-stream' },
            responseHeaders: { 'content-type': 'text/event-stream; charset=utf-8' },
            streamState: 'closed',
            frames: [
              {
                id: `sim-sse-${now}-1`,
                timestamp: now + 150,
                direction: 'in',
                opcode: 'sse',
                event: 'status',
                data: '{"state":"connected"}'
              },
              {
                id: `sim-sse-${now}-2`,
                timestamp: now + 185,
                direction: 'in',
                opcode: 'sse',
                event: 'order',
                data: '{"orderId":"ord_881","step":"packed"}'
              },
              {
                id: `sim-sse-${now}-3`,
                timestamp: now + 220,
                direction: 'in',
                opcode: 'sse',
                event: 'order',
                data: '{"orderId":"ord_881","step":"shipped"}'
              }
            ],
            client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
            timing: { startedAt: now + 145, waitingMs: 12, downloadingMs: 75, totalMs: 87 },
            archived: false,
            mutations: []
          };
          const wsRec: TrafficRecord = {
            id: `sim-preview-${now}-ws`,
            seq: baseSeq + 7,
            kind: 'ws',
            method: 'GET',
            url: 'wss://stream.example.test/ws/live',
            scheme: 'wss',
            host: 'stream.example.test',
            path: '/ws/live',
            query: '',
            status: 101,
            requestHeaders: { host: 'stream.example.test', upgrade: 'websocket' },
            responseHeaders: { upgrade: 'websocket', connection: 'Upgrade' },
            streamState: 'open',
            frames: [
              {
                id: `sim-ws-${now}-1`,
                timestamp: now + 240,
                direction: 'out',
                opcode: 'text',
                data: '{"event":"subscribe","channel":"orders"}'
              },
              {
                id: `sim-ws-${now}-2`,
                timestamp: now + 265,
                direction: 'in',
                opcode: 'text',
                data: '{"type":"tick","symbol":"ETH-USD","price":3420.5}'
              },
              {
                id: `sim-ws-${now}-3`,
                timestamp: now + 290,
                direction: 'in',
                opcode: 'text',
                data: '{"type":"tick","symbol":"ETH-USD","price":3421.0}'
              }
            ],
            client: { id: 'lan:192.168.1.42', kind: 'lan', label: 'QA Phone' },
            timing: { startedAt: now + 230, waitingMs: 16, downloadingMs: 60, totalMs: 76 },
            archived: false,
            mutations: []
          };
          return [wsRec, sseRec, checkoutRec, profileRec, ...heartbeatBatch.reverse(), ...prev];
        });
      } else {
        await executeWithWritePasskey('POST /api/sim/traffic', async (wt) => {
          await client.simulateTraffic(1, wt);
        });
      }
    } finally {
      setSimulating(false);
    }
  }, [connected, client, mocks, settings.mocksEnabled, settings.recordingEnabled, executeWithWritePasskey]);

  const executeGlobalVimCommand = useCallback(
    (rawCmd: string) => {
      const trimmed = rawCmd.trim();
      setGlobalVimCmdOpen(false);
      setGlobalVimCmdText('');
      if (!trimmed) return;

      const [cmdRaw, ...rest] = trimmed.split(/\s+/);
      const cmd = (cmdRaw ?? '').toLowerCase();
      const arg = rest.join(' ').trim();

      // Jump directly to traffic item by #N or N
      const seqMatch = /^#?(\d+)$/.exec(trimmed);
      if (seqMatch) {
        const num = Number(seqMatch[1]);
        const target = records.find((r) => r.seq === num);
        if (target) {
          setSelectedFrameId(undefined);
          setView((v) => ({ ...v, selectedRecordId: target.id }));
          setGlobalVimNotice(`Jumped to #${num} ${target.path}`);
        } else {
          setGlobalVimNotice(`Record #${num} not found`);
        }
        return;
      }

      switch (cmd) {
        case 'q':
        case 'close':
          setAiChatOpen(false);
          setMockDialogOpen(false);
          setDrawerOpen(false);
          setCheckedRecordIds(new Set());
          setGlobalVimNotice(null);
          return;
        case 'sim':
          void handleSimulateTraffic();
          setGlobalVimNotice('Simulated traffic triggered');
          return;
        case 'pause':
          void handleToggleRecording(false);
          setGlobalVimNotice('Recording paused');
          return;
        case 'resume':
          void handleToggleRecording(true);
          setGlobalVimNotice('Recording resumed');
          return;
        case 'archive':
        case 'ar':
          void handleArchiveCurrentList();
          setGlobalVimNotice('Archived traffic list');
          return;
        case 'unarchive':
        case 'uar':
          void handleUnarchiveAll();
          setGlobalVimNotice('Unarchived all records');
          return;
        case 'clear':
          setSelectedFrameId(undefined);
          setCheckedRecordIds(new Set());
          setExpandedGroupKeys(new Set());
          setView(createEmptyViewState());
          setGlobalVimNotice('Cleared filters');
          return;
        case 'chat':
          setAiChatOpen((o) => !o);
          return;
        case 'mock':
        case 'mocks':
          setEditingMockId(null);
          setMockDialogOpen(true);
          return;
        case 'settings':
        case 'set':
          setDrawerMode('settings');
          setDrawerTab('settings');
          setDrawerOpen(true);
          return;
        case 'rules':
          setDrawerMode('rules');
          setDrawerTab('headers');
          setDrawerOpen(true);
          return;
        case 'stream':
          setView((v) => ({ ...v, expandStreams: v.expandStreams === false ? true : false }));
          return;
        case 'group':
          setView((v) => ({ ...v, groupConsecutive: v.groupConsecutive === false ? true : false }));
          return;
        case 'dark':
          setDark(true);
          return;
        case 'light':
          setDark(false);
          return;
        case 'theme':
          setDark((d) => !d);
          return;
        case 'slow':
        case 'throttle': {
          const nextProfile = !arg || arg === 'off' || arg === 'none' ? null : arg;
          void handleSelectNetworkProfile(nextProfile);
          setGlobalVimNotice(`Throttle: ${nextProfile ?? 'off'}`);
          return;
        }
        case 'novim':
        case 'vim':
          setVimMode(false);
          setGlobalVimNotice(null);
          return;
        case 'h':
        case 'help':
          setGlobalVimNotice(':sim :archive :unarchive :chat :mocks :settings :stream :group :clear :slow <id|off> :#N :q');
          return;
        default:
          setGlobalVimNotice(`Unknown command: :${trimmed}`);
      }
    },
    [
      records,
      handleSimulateTraffic,
      handleToggleRecording,
      handleArchiveCurrentList,
      handleUnarchiveAll,
      handleSelectNetworkProfile
    ]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      // Global Esc: always returns cleanly to NORMAL state (exits command bar, blurs search/inputs, closes AI chat, clears checks)
      if (e.key === 'Escape') {
        globalVimPendingRef.current = '';
        if (globalVimCmdOpen) {
          e.preventDefault();
          setGlobalVimCmdOpen(false);
          setGlobalVimCmdText('');
          return;
        }
        if (inEditable && vimMode) {
          // Never blur <textarea> on Esc in Vim Mode — stay anchored inside the textarea!
          if (target.tagName === 'TEXTAREA') return;
          e.preventDefault();
          target.blur();
          return;
        }
        if (vimMode) {
          setGlobalVimNotice(null);
          if (checkedRecordIds.size > 0) {
            setCheckedRecordIds(new Set());
          } else if (aiChatOpen) {
            setAiChatOpen(false);
          }
        }
        return;
      }

      if (inEditable) return;

      if (e.key === '/') {
        e.preventDefault();
        filterInputRef.current?.focus();
        filterInputRef.current?.select();
        return;
      }

      if (e.key === ':' && vimMode) {
        e.preventDefault();
        globalVimPendingRef.current = '';
        setGlobalVimNotice(null);
        setGlobalVimCmdOpen(true);
        setGlobalVimCmdText('');
        return;
      }

      if (vimMode && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (globalVimPendingRef.current === 'g') {
          globalVimPendingRef.current = '';
          if (e.key === 'g' && trafficRows.length > 0) {
            e.preventDefault();
            const first = trafficRows[0]!;
            const entry = first.rowType === 'group' ? first.latest : first.entry;
            setView((v) => ({ ...v, selectedRecordId: entry.record.id }));
            setSelectedFrameId(entry.entryType === 'stream_frame' ? entry.frame.id : undefined);
            return;
          }
        }
        if (e.key === 'g') {
          e.preventDefault();
          globalVimPendingRef.current = 'g';
          return;
        }
        if (e.key === 'G' && trafficRows.length > 0) {
          e.preventDefault();
          const last = trafficRows[trafficRows.length - 1]!;
          const entry = last.rowType === 'group' ? last.latest : last.entry;
          setView((v) => ({ ...v, selectedRecordId: entry.record.id }));
          setSelectedFrameId(entry.entryType === 'stream_frame' ? entry.frame.id : undefined);
          return;
        }
        if (e.key === 'c') {
          e.preventDefault();
          setAiChatOpen((o) => !o);
          return;
        }
        if (e.key === 's') {
          e.preventDefault();
          setView((v) => ({ ...v, expandStreams: v.expandStreams === false ? true : false }));
          return;
        }
        if (e.key === 'u' && archivedCount > 0) {
          e.preventDefault();
          void handleUnarchiveAll();
          return;
        }
        if (e.key === 'i') {
          const editor = document.querySelector<HTMLTextAreaElement>('[data-testid="body-editor-textarea"]');
          if (editor) {
            e.preventDefault();
            editor.focus();
          }
          return;
        }
      }

      if (trafficRows.length === 0) return;

      const rowTargetEntry = (row: (typeof trafficRows)[number]) =>
        row.rowType === 'group' ? row.latest : row.entry;

      const currentIdx = trafficRows.findIndex((row) => {
        const entry = rowTargetEntry(row);
        return entry.entryType === 'stream_frame'
          ? entry.record.id === view.selectedRecordId && entry.frame.id === selectedFrameId
          : entry.record.id === view.selectedRecordId && !selectedFrameId;
      });

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const nextRow = trafficRows[Math.min(trafficRows.length - 1, currentIdx + 1)];
        if (nextRow) {
          const entry = rowTargetEntry(nextRow);
          setView((v) => ({ ...v, selectedRecordId: entry.record.id }));
          setSelectedFrameId(entry.entryType === 'stream_frame' ? entry.frame.id : undefined);
        }
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prevRow = trafficRows[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)];
        if (prevRow) {
          const entry = rowTargetEntry(prevRow);
          setView((v) => ({ ...v, selectedRecordId: entry.record.id }));
          setSelectedFrameId(entry.entryType === 'stream_frame' ? entry.frame.id : undefined);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    trafficRows,
    view.selectedRecordId,
    selectedFrameId,
    vimMode,
    globalVimCmdOpen,
    checkedRecordIds.size,
    aiChatOpen,
    archivedCount,
    handleUnarchiveAll
  ]);

  const handleCopyViewLink = async () => {
    const link = `${window.location.origin}${window.location.pathname}${buildViewLink(view, boot.isHosted)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleOpenMockDialog = (mockId?: string | null) => {
    setEditingMockId(mockId ?? null);
    setMockDialogOpen(true);
  };

  const handleToggleMock = useCallback(
    async (mock: MockRule) => {
      if (!connected) {
        setMocks((prev) => prev.map((m) => (m.id === mock.id ? { ...m, enabled: !m.enabled } : m)));
        return;
      }
      await executeWithWritePasskey(`PATCH /api/mocks/${mock.id}`, async (wt) => {
        await client.updateMock(mock.id, { enabled: !mock.enabled }, wt);
        setMocks(await client.listMocks());
      });
    },
    [connected, client, executeWithWritePasskey]
  );

  const startSidebarResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: PointerEvent) => {
      setSidebarWidth(Math.max(160, Math.min(420, Math.round(startW + (ev.clientX - startX)))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startInspectorResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = inspectorWidth;
    const startH = inspectorHeight;
    const pos = effectiveInspectorPosition;
    const onMove = (ev: PointerEvent) => {
      if (pos === 'bottom') {
        setInspectorHeight(Math.max(180, Math.min(560, Math.round(startH - (ev.clientY - startY)))));
      } else if (pos === 'left') {
        setInspectorWidth(Math.max(280, Math.min(760, Math.round(startW + (ev.clientX - startX)))));
      } else {
        setInspectorWidth(Math.max(280, Math.min(760, Math.round(startW - (ev.clientX - startX)))));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const cycleInspectorPosition = () => {
    setInspectorPosition((p) => (p === 'right' ? 'bottom' : p === 'bottom' ? 'left' : 'right'));
    if (inspectorCollapsed) setInspectorCollapsed(false);
  };

  const toggleClientFilter = (clientId: string) => {
    setView((prev) => ({
      ...prev,
      clients: prev.clients.includes(clientId)
        ? prev.clients.filter((c) => c !== clientId)
        : [...prev.clients, clientId]
    }));
  };

  const toggleHostFilter = (host: string) => {
    setView((prev) => ({
      ...prev,
      hosts: prev.hosts.includes(host) ? prev.hosts.filter((h) => h !== host) : [...prev.hosts, host]
    }));
  };

  return (
    <VimProvider value={{ vimMode, toggleVimMode: () => setVimMode((v) => !v) }}>
    <TooltipProvider>
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
        {/* Top Toolbar (adapts gracefully down to 320px narrow phone + safe-area insets) */}
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-sidebar px-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] sm:px-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              size="icon-sm"
              variant={tabletSidebarOpen ? 'secondary' : 'ghost'}
              aria-label={t.paneSidebar}
              data-testid="tablet-sidebar-toggle-btn"
              onClick={() => setTabletSidebarOpen((o) => !o)}
              className={cn(
                'proxybro-touch-target',
                layout.isDualScreen ? 'inline-flex' : 'hidden md:inline-flex lg:hidden'
              )}
            >
              <PanelLeftIcon />
            </Button>
            <BrandMark />
            <h1 className="text-sm font-semibold tracking-tight">{t.appName}</h1>
            <button
              type="button"
              data-testid="connection-status-btn"
              title={connected ? t.multiServersTitle : t.browseModeHint}
              onClick={() => {
                setDrawerMode('settings');
                setDrawerTab('settings');
                setDrawerOpen(true);
              }}
              className="cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Badge
                variant={connected ? 'secondary' : 'outline'}
                className={cn(
                  'gap-1 text-[11px]',
                  connected ? 'text-status-ok' : 'text-status-warn'
                )}
              >
                {connected ? <WifiIcon className="size-3" /> : <WifiOffIcon className="size-3" />}
                <span className="max-sm:hidden">
                  {connected
                    ? onlineServerCount > 1
                      ? `${t.connected} (${onlineServerCount})`
                      : t.connected
                    : t.previewMode}
                </span>
              </Badge>
            </button>
            <div
              role="group"
              aria-label="Workspace mode"
              className="flex items-center rounded-md border bg-background p-0.5 text-[11px]"
            >
              <button
                type="button"
                data-testid="topbar-mode-traffic"
                aria-pressed={workspaceMode === 'traffic'}
                onClick={() => setWorkspaceMode('traffic')}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  workspaceMode === 'traffic'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t.workspaceModeTraffic}
              </button>
              <button
                type="button"
                data-testid="topbar-mode-workbench"
                aria-pressed={workspaceMode === 'workbench'}
                onClick={() => setWorkspaceMode('workbench')}
                className={cn(
                  'rounded px-2 py-0.5 font-medium transition-colors',
                  workspaceMode === 'workbench'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t.workspaceModeWorkbench}
              </button>
            </div>
          </div>

          <div className="relative flex min-w-36 flex-1 items-center">
            <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
            <Input
              ref={filterInputRef}
              value={view.query}
              onChange={(e) => setView((v) => ({ ...v, query: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              placeholder={t.filterPlaceholder}
              className="h-8 bg-background pl-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            {/* Chrome DevTools-style Slow Network / Throttling Quick Selector */}
            <label
              className={cn(
                'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors',
                settings.activeNetworkProfileId
                  ? 'border-status-warn/60 bg-status-warn/10 text-status-warn'
                  : 'border-input bg-background text-muted-foreground'
              )}
              title={t.networkProfileLabel}
            >
              <GaugeIcon className="size-3.5 shrink-0" />
              <select
                aria-label={t.networkProfileLabel}
                data-testid="toolbar-throttle-select"
                value={settings.activeNetworkProfileId ?? ''}
                onChange={(e) => void handleSelectNetworkProfile(e.target.value || null)}
                className="max-w-28 bg-transparent text-xs font-medium text-foreground outline-none"
              >
                <option value="">{t.networkProfileNone}</option>
                {settings.networkProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <Button
              size="sm"
              variant={settings.recordingEnabled === false ? 'destructive' : 'outline'}
              aria-pressed={settings.recordingEnabled === false}
              data-testid="toggle-recording-btn"
              onClick={() => void handleToggleRecording(settings.recordingEnabled === false)}
              title={settings.recordingEnabled === false ? t.recordingResume : t.recordingPause}
              className="max-sm:px-2"
            >
              {settings.recordingEnabled === false ? (
                <PlayIcon data-icon="inline-start" />
              ) : (
                <PauseIcon data-icon="inline-start" />
              )}
              <span className="max-lg:hidden">
                {settings.recordingEnabled === false ? t.recordingPaused : t.recordingPause}
              </span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              disabled={simulating}
              data-testid="simulate-traffic-btn"
              onClick={() => void handleSimulateTraffic()}
              title={t.simulateTraffic}
              className="max-sm:px-2"
            >
              <PlayIcon data-icon="inline-start" />
              <span className="max-lg:hidden">{simulating ? t.simulatingTraffic : t.simulateTraffic}</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              render={<a href={`${proxyUrl || ''}/ca.pem`} download="proxybro-ca.pem" />}
              title={t.caDownload}
              className="max-sm:px-2"
            >
              <DownloadIcon data-icon="inline-start" />
              <span>CA</span>
            </Button>

            {!isLoopbackHost && !connected && (
              <Button size="sm" variant="outline" onClick={() => setRemotePairOpen(true)}>
                <FingerprintIcon data-icon="inline-start" />
                <span className="max-sm:hidden">{t.pairRemoteButton}</span>
              </Button>
            )}

            <Button size="sm" variant="outline" onClick={() => void handleCopyViewLink()} className="max-sm:px-2">
              {copiedLink ? <CheckIcon data-icon="inline-start" /> : <Link2Icon data-icon="inline-start" />}
              <span className="max-md:hidden">{copiedLink ? t.copiedLink : t.copyLink}</span>
            </Button>

            <Button
              size="sm"
              variant={vimMode ? 'default' : 'outline'}
              aria-pressed={vimMode}
              data-testid="global-vim-toggle-btn"
              title={t.vimGlobalHint}
              onClick={() => {
                setVimMode((v) => {
                  const next = !v;
                  if (!next) {
                    setGlobalVimCmdOpen(false);
                    setGlobalVimNotice(null);
                  }
                  return next;
                });
              }}
              className="max-sm:px-2"
            >
              <TerminalIcon data-icon="inline-start" />
              <span className="max-md:hidden">{t.bodyVimMode}</span>
            </Button>

            <Button
              size="sm"
              variant={aiChatOpen ? 'default' : 'outline'}
              aria-pressed={aiChatOpen}
              data-testid="global-ai-chat-btn"
              onClick={() => {
                setAiChatOpen((open) => {
                  const next = !open;
                  if (next) setMobilePane('chat');
                  else if (mobilePane === 'chat') setMobilePane('traffic');
                  return next;
                });
              }}
              className="max-sm:px-2"
            >
              <MessageSquareIcon data-icon="inline-start" />
              <span className="max-md:hidden">{t.paneAiChat}</span>
            </Button>

            {(layout.isDualScreen || layout.isTablet || foldLayoutMode !== 'auto') && (
              <Button
                size="xs"
                variant={foldLayoutMode !== 'auto' ? 'secondary' : 'outline'}
                data-testid="posture-cycle-btn"
                title={t.foldLayoutHint}
                onClick={() =>
                  setFoldLayoutMode((m) =>
                    m === 'auto' ? 'book' : m === 'book' ? 'tabletop' : m === 'tabletop' ? 'tablet-split' : 'auto'
                  )
                }
                className="proxybro-touch-target h-7 gap-1 px-2 text-[11px]"
              >
                <span>
                  {layout.posture === 'fold-book'
                    ? t.postureLabelFoldBook
                    : layout.posture === 'fold-tabletop'
                      ? t.postureLabelFoldTabletop
                      : layout.posture === 'tablet-portrait'
                        ? t.postureLabelTabletPortrait
                        : t.postureLabelTabletLandscape}
                </span>
              </Button>
            )}

            <Button
              size="sm"
              variant="default"
              data-testid="topbar-settings-btn"
              onClick={() => {
                setDrawerMode('settings');
                setDrawerTab('settings');
                setDrawerOpen(true);
              }}
              className="max-sm:px-2"
            >
              <SlidersHorizontalIcon data-icon="inline-start" />
              <span className="max-md:hidden">{t.rulesAndSettings}</span>
            </Button>

            <Select value={locale} onValueChange={(val) => val && setLocale(val as Locale)}>
              <SelectTrigger size="sm" aria-label={t.languageLabel} className="w-28 shrink-0 bg-background text-xs">
                <LanguagesIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SUPPORTED_LOCALES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {LOCALE_LABELS[code]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t.themeToggle}
              title={t.themeToggle}
              onClick={() => setDark((d) => !d)}
            >
              {dark ? <SunIcon /> : <MoonIcon />}
            </Button>
          </div>
        </header>

        {/* Filter Chips Bar (horizontally scrollable on narrow phone, zero page overflow) */}
        {workspaceMode === 'traffic' && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b bg-card px-2.5 py-1.5 text-xs sm:px-3">
          <ToggleGroup
            multiple
            size="sm"
            variant="outline"
            value={[...view.statusClasses]}
            onValueChange={(vals) => setView((v) => ({ ...v, statusClasses: vals as StatusClass[] }))}
          >
            {STATUS_CLASSES.map((sc) => (
              <ToggleGroupItem key={sc} value={sc} className="h-6 px-2 font-mono text-[11px]">
                {sc}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Separator orientation="vertical" className="h-4 shrink-0" />

          <ToggleGroup
            multiple
            size="sm"
            variant="outline"
            value={[...view.methods]}
            onValueChange={(vals) => setView((v) => ({ ...v, methods: vals as string[] }))}
          >
            {METHODS.map((m) => (
              <ToggleGroupItem key={m} value={m} className="h-6 px-2 font-mono text-[11px]">
                {m}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Separator orientation="vertical" className="h-4 shrink-0" />

          <ToggleGroup
            multiple
            size="sm"
            variant="outline"
            value={[...view.kinds]}
            onValueChange={(vals) => setView((v) => ({ ...v, kinds: vals as TrafficKind[] }))}
          >
            {KINDS.map((k) => (
              <ToggleGroupItem key={k} value={k} className="h-6 px-2 font-mono text-[11px]">
                {k}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Separator orientation="vertical" className="h-4 shrink-0" />

          <Button
            size="xs"
            variant={expandStreams ? 'secondary' : 'outline'}
            aria-pressed={expandStreams}
            data-testid="toggle-stream-items-chip"
            title={t.toggleStreamItemsHint}
            onClick={() => {
              const nextExpand = !expandStreams;
              if (!nextExpand) setSelectedFrameId(undefined);
              setView((v) => ({ ...v, expandStreams: nextExpand }));
            }}
            className={cn(
              'h-6 shrink-0 gap-1 px-2 font-mono text-[11px]',
              expandStreams
                ? 'border border-primary/50 bg-primary/15 text-primary hover:bg-primary/20'
                : 'text-muted-foreground'
            )}
          >
            <RadioIcon className="size-3" />
            <span>stream</span>
            {totalStreamFrameCount > 0 && (
              <span className="tabular-nums opacity-80">{totalStreamFrameCount}</span>
            )}
          </Button>

          <Button
            size="xs"
            variant={groupConsecutive ? 'secondary' : 'outline'}
            aria-pressed={groupConsecutive}
            data-testid="toggle-group-items-chip"
            title={t.toggleGroupItemsHint}
            onClick={() =>
              setView((v) => ({ ...v, groupConsecutive: v.groupConsecutive === false ? true : false }))
            }
            className={cn(
              'h-6 shrink-0 gap-1 px-2 font-mono text-[11px]',
              groupConsecutive
                ? 'border border-primary/50 bg-primary/15 text-primary hover:bg-primary/20'
                : 'text-muted-foreground'
            )}
          >
            <LayersIcon className="size-3" />
            <span>group</span>
          </Button>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
            {/* Compact Pane Layout Controls: Collapse/Expand Sidebar, Timeline, Inspector & Dock Position */}
            <div className="hidden items-center gap-0.5 md:flex">
              <Button
                size="icon-xs"
                variant={!sidebarCollapsed ? 'secondary' : 'ghost'}
                aria-pressed={!sidebarCollapsed}
                data-testid="toggle-sidebar-collapse-btn"
                title={t.toggleSidebarLabel}
                aria-label={t.toggleSidebarLabel}
                onClick={() => setSidebarCollapsed((c) => !c)}
              >
                <PanelLeftIcon className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant={!timelineCollapsed ? 'secondary' : 'ghost'}
                aria-pressed={!timelineCollapsed}
                data-testid="toggle-timeline-collapse-btn"
                title={t.toggleTimelineLabel}
                aria-label={t.toggleTimelineLabel}
                onClick={() => setTimelineCollapsed((c) => !c)}
              >
                <ActivityIcon className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant={!inspectorCollapsed ? 'secondary' : 'ghost'}
                aria-pressed={!inspectorCollapsed}
                data-testid="toggle-inspector-collapse-btn"
                title={t.toggleInspectorLabel}
                aria-label={t.toggleInspectorLabel}
                onClick={() => setInspectorCollapsed((c) => !c)}
              >
                <PanelRightIcon className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                data-testid="cycle-inspector-position-btn"
                title={`${t.inspectorPositionLabel}: ${inspectorPosition}`}
                aria-label={t.inspectorPositionLabel}
                onClick={cycleInspectorPosition}
              >
                {inspectorPosition === 'bottom' ? (
                  <PanelBottomIcon className="size-3.5" />
                ) : inspectorPosition === 'left' ? (
                  <PanelLeftIcon className="size-3.5 text-primary" />
                ) : (
                  <PanelRightIcon className="size-3.5 text-primary" />
                )}
              </Button>
            </div>

            {selectedRecord && (
              <Button
                size="xs"
                variant="outline"
                data-testid="jump-to-selected-btn"
                title={t.jumpToSelected}
                onClick={handleJumpToSelected}
              >
                <LocateFixedIcon data-icon="inline-start" />
                {t.jumpToSelected}
                {selectedRecord.seq !== undefined ? ` #${selectedRecord.seq}` : ''}
              </Button>
            )}

            {archiveTargetIds.length > 0 && (
              <Button
                size="xs"
                variant="outline"
                data-testid="archive-list-btn"
                onClick={() => void handleArchiveCurrentList()}
              >
                <ArchiveIcon data-icon="inline-start" />
                {checkedActiveIds.length > 0
                  ? `${t.archiveSelected} (${checkedActiveIds.length})`
                  : view.timeRange
                    ? `${t.archiveRange} (${archiveTargetIds.length})`
                    : `${t.archiveCurrentList} (${archiveTargetIds.length})`}
              </Button>
            )}

            {archivedCount > 0 && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="unarchive-all-btn"
                  onClick={() => void handleUnarchiveAll()}
                >
                  <ArchiveRestoreIcon data-icon="inline-start" />
                  {t.unarchiveAll} ({archivedCount})
                </Button>
                <Button
                  size="xs"
                  variant="destructive"
                  data-testid="delete-archived-btn"
                  onClick={() => void handleDeleteArchivedAll()}
                >
                  <Trash2Icon data-icon="inline-start" />
                  {t.deleteArchivedAll} ({archivedCount})
                </Button>
              </>
            )}

            {(view.query ||
              view.clients.length > 0 ||
              view.hosts.length > 0 ||
              view.statusClasses.length > 0 ||
              view.methods.length > 0 ||
              view.kinds.length > 0 ||
              view.expandStreams === false ||
              view.groupConsecutive === false ||
              view.timeRange) && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setSelectedFrameId(undefined);
                  setExpandedGroupKeys(new Set());
                  setView(createEmptyViewState());
                }}
              >
                {t.clearFilters}
              </Button>
            )}
          </div>
        </div>
        )}

        {workspaceMode === 'workbench' ? (
          <ApiWorkbenchPane
            collections={wbCollections}
            environments={wbEnvironments}
            activeEnvironmentId={wbActiveEnvId}
            draftRequest={wbDraft}
            activeCollectionId={wbActiveColId}
            connected={connected}
            messages={t}
            onChangeDraft={setWbDraft}
            onSelectRequest={(colId, req) => {
              setWbActiveColId(colId);
              setWbDraft(req);
            }}
            onCreateCollection={async (name) => {
              if (!connected) {
                const now = Date.now();
                const created: ApiCollection = {
                  id: `col-local-${now.toString(36)}`,
                  name,
                  requests: [],
                  createdAt: now,
                  updatedAt: now
                };
                setWbCollections((prev) => [...prev, created]);
                setWbActiveColId(created.id);
                return created;
              }
              let created: ApiCollection | undefined;
              await executeWithWritePasskey(`POST /api/workbench/collections (${name})`, async (wt) => {
                created = await client.upsertCollection({ name }, wt);
                const wb = await client.getWorkbench();
                setWbCollections(wb.collections);
                setWbActiveColId(created.id);
              });
              return created;
            }}
            onDeleteCollection={async (id) => {
              if (!connected) {
                setWbCollections((prev) => prev.filter((c) => c.id !== id));
                return;
              }
              await executeWithWritePasskey(`DELETE /api/workbench/collections/${id}`, async (wt) => {
                await client.deleteCollection(id, wt);
                const wb = await client.getWorkbench();
                setWbCollections(wb.collections);
              });
            }}
            onSaveRequest={async (collectionId, request) => {
              if (!connected) {
                setWbCollections((prev) =>
                  prev.map((c) => {
                    if (c.id !== collectionId) return c;
                    const exists = c.requests.some((r) => r.id === request.id);
                    return {
                      ...c,
                      requests: exists
                        ? c.requests.map((r) => (r.id === request.id ? request : r))
                        : [...c.requests, request],
                      updatedAt: Date.now()
                    };
                  })
                );
                setWbActiveColId(collectionId);
                return;
              }
              await executeWithWritePasskey(`POST /api/workbench/collections/${collectionId}/requests`, async (wt) => {
                await client.saveRequestToCollection(collectionId, request, wt);
                const wb = await client.getWorkbench();
                setWbCollections(wb.collections);
                setWbActiveColId(collectionId);
              });
            }}
            onDeleteRequest={async (collectionId, requestId) => {
              if (!connected) {
                setWbCollections((prev) =>
                  prev.map((c) =>
                    c.id === collectionId ? { ...c, requests: c.requests.filter((r) => r.id !== requestId) } : c
                  )
                );
                return;
              }
              await executeWithWritePasskey(
                `DELETE /api/workbench/collections/${collectionId}/requests/${requestId}`,
                async (wt) => {
                  await client.deleteRequestFromCollection(collectionId, requestId, wt);
                  const wb = await client.getWorkbench();
                  setWbCollections(wb.collections);
                }
              );
            }}
            onSelectEnvironment={async (envId) => {
              setWbActiveEnvId(envId);
              if (!connected) return;
              await executeWithWritePasskey('PATCH /api/workbench/active-environment', async (wt) => {
                setWbActiveEnvId(await client.setActiveEnvironment(envId, wt));
              });
            }}
            onUpsertEnvironment={async (input) => {
              if (!connected) {
                const now = Date.now();
                const env: ApiEnvironment = {
                  id: input.id ?? `env-local-${now.toString(36)}`,
                  name: input.name,
                  variables: input.variables,
                  createdAt: now,
                  updatedAt: now
                };
                setWbEnvironments((prev) =>
                  prev.some((e) => e.id === env.id) ? prev.map((e) => (e.id === env.id ? env : e)) : [...prev, env]
                );
                setWbActiveEnvId(env.id);
                return env;
              }
              let saved: ApiEnvironment | undefined;
              await executeWithWritePasskey(`POST /api/workbench/environments (${input.name})`, async (wt) => {
                saved = await client.upsertEnvironment(input, wt);
                const wb = await client.getWorkbench();
                setWbEnvironments(wb.environments);
                setWbActiveEnvId(wb.activeEnvironmentId);
              });
              return saved;
            }}
            onSendRequest={async (request, viaProxy) => {
              if (!connected) {
                return {
                  requestId: request.id,
                  requestName: request.name,
                  method: request.method,
                  resolvedUrl: request.url,
                  missingVars: [],
                  response: {
                    status: 200,
                    statusText: 'OK (Offline Preview)',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ ok: true, preview: true, url: request.url }, null, 2),
                    byteLength: 64,
                    durationMs: 12,
                    url: request.url,
                    method: request.method
                  },
                  assertions: [],
                  extractedVars: {},
                  passed: true,
                  durationMs: 12
                };
              }
              return client.sendApiRequest(request, {
                ...(wbActiveEnvId ? { environmentId: wbActiveEnvId } : {}),
                viaProxy
              });
            }}
            onRunCollection={async (collectionId, viaProxy) => {
              if (!connected) {
                const col = wbCollections.find((c) => c.id === collectionId);
                const now = Date.now();
                return {
                  collectionId,
                  collectionName: col?.name ?? 'Collection',
                  startedAt: now,
                  finishedAt: now + 10,
                  totalRequests: col?.requests.length ?? 0,
                  passedRequests: col?.requests.length ?? 0,
                  failedRequests: 0,
                  totalAssertions: 0,
                  passedAssertions: 0,
                  passed: true,
                  items: []
                };
              }
              return client.runCollection(collectionId, {
                ...(wbActiveEnvId ? { environmentId: wbActiveEnvId } : {}),
                viaProxy
              });
            }}
            onImportSource={async (source) => {
              if (!connected) {
                const parsed = parseCurlCommand(source);
                if (!parsed) throw new Error('Offline mode supports cURL import; connect server for Postman/OpenAPI.');
                const now = Date.now();
                const col: ApiCollection = {
                  id: `col-curl-${now.toString(36)}`,
                  name: `cURL (${parsed.name})`,
                  requests: [parsed],
                  createdAt: now,
                  updatedAt: now
                };
                setWbCollections((prev) => [...prev, col]);
                setWbActiveColId(col.id);
                return { format: 'curl', collection: col };
              }
              const res = await client.importWorkbench(source);
              const wb = await client.getWorkbench();
              setWbCollections(wb.collections);
              setWbEnvironments(wb.environments);
              setWbActiveEnvId(wb.activeEnvironmentId);
              setWbActiveColId(res.collection.id);
              return { format: res.format, collection: res.collection };
            }}
            onRunAiSkill={async (input) => {
              if (!connected) {
                if (input.skill === 'parameterize') {
                  try {
                    const u = new URL(input.request.url);
                    return {
                      skill: 'parameterize',
                      summary: 'Extracted {{baseUrl}} from URL.',
                      suggestedEnvVars: [{ key: 'baseUrl', value: u.origin, enabled: true }],
                      suggestedRequest: { url: `{{baseUrl}}${u.pathname}${u.search}` }
                    };
                  } catch {
                    return { skill: 'parameterize', summary: 'URL already parameterized.' };
                  }
                }
                return {
                  skill: input.skill,
                  summary: `Preview ${input.skill} completed for ${input.request.method} ${input.request.url}.`,
                  ...(input.skill === 'gen-tests'
                    ? {
                        suggestedAssertions: [
                          { id: 'ai-s', name: 'Status is 200', source: 'status', operator: 'eq', expected: '200', enabled: true },
                          { id: 'ai-l', name: 'Latency <= 500ms', source: 'latencyMs', operator: 'lte', expected: '500', enabled: true }
                        ]
                      }
                    : {})
                };
              }
              return client.runWorkbenchAiSkill(input);
            }}
            onCreateMockFromSuggestion={async (mock) => {
              const payload = {
                name: mock.name,
                method: mock.method,
                urlPattern: mock.urlPattern,
                action: 'respond' as const,
                status: mock.status,
                body: mock.body,
                headers: mock.headers ?? { 'content-type': 'application/json' },
                clientScope: { mode: 'all' as const }
              };
              if (!connected) {
                const now = Date.now();
                setMocks((prev) => [
                  {
                    id: `mock-wb-${now.toString(36)}`,
                    ...payload,
                    enabled: true,
                    hitCount: 0,
                    createdAt: now,
                    updatedAt: now
                  },
                  ...prev
                ]);
                return;
              }
              await executeWithWritePasskey(`POST /api/mocks (${mock.name})`, async (wt) => {
                await client.createMock(payload, wt);
                setMocks(await client.listMocks());
              });
            }}
          />
        ) : (
        /* Multi-Form-Factor Workspace (Desktop 3-pane, Tablet Landscape 3-pane, Tablet Portrait Split, Foldable Book & Tabletop, Phone) */
        <div
          data-testid="workspace-root"
          data-inspector-position={effectiveInspectorPosition}
          data-layout-posture={layout.posture}
          data-fold-override={foldLayoutMode}
          style={
            {
              '--sidebar-w': `${sidebarWidth}px`,
              '--inspector-w': `${inspectorWidth}px`,
              '--inspector-h': `${inspectorHeight}px`
            } as Record<string, string>
          }
          className="proxybro-workspace relative flex min-h-0 flex-1 overflow-hidden"
        >
          {/* Slide-over Sidebar Backdrop on Tablet Portrait & Foldable Book/Tabletop */}
          {tabletSidebarOpen && (layout.isDualScreen || layout.posture === 'tablet-portrait' || layout.isTablet) && (
            <button
              type="button"
              aria-label={t.paneSidebar}
              data-testid="tablet-sidebar-backdrop"
              onClick={() => setTabletSidebarOpen(false)}
              className={cn(
                'fixed inset-0 z-15 bg-background/45 backdrop-blur-[1px]',
                !layout.isDualScreen && 'lg:hidden'
              )}
            />
          )}

          {/* Scope Sidebar (persistent 3-pane on lg+ tablets & desktop; slide-over drawer on tablet-portrait & foldables) */}
          <aside
            data-testid="workspace-sidebar"
            data-drawer-open={tabletSidebarOpen ? 'true' : 'false'}
            style={{ width: `${sidebarWidth}px` }}
            className={cn(
              'proxybro-duo-sidebar flex shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3 text-xs',
              'max-md:!w-full',
              !layout.isDualScreen && mobilePane !== 'sidebar' && 'max-md:hidden',
              sidebarCollapsed ? 'md:hidden' : 'md:hidden lg:flex',
              tabletSidebarOpen &&
                'md:flex md:absolute md:inset-y-0 md:left-0 md:z-20 md:shadow-lg lg:static lg:shadow-none'
            )}
          >
            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-semibold text-sidebar-foreground">
                <span>{t.sectionClients}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {sidebar.clients.length}
                </span>
              </div>
              {sidebar.clients.map((c) => {
                const active = view.clients.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleClientFilter(c.id)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors',
                      active ? 'bg-primary text-primary-foreground' : 'hover:bg-accent text-sidebar-foreground'
                    )}
                  >
                    <span className="truncate">{c.label}</span>
                    <span className="font-mono text-[11px] opacity-75 tabular-nums">{c.count}</span>
                  </button>
                );
              })}
            </section>

            <Separator />

            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-semibold text-sidebar-foreground">
                <span>{t.sectionHosts}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {sidebar.hosts.length}
                </span>
              </div>
              {sidebar.hosts.map((h) => {
                const active = view.hosts.includes(h.id);
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => toggleHostFilter(h.id)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors',
                      active ? 'bg-primary text-primary-foreground' : 'hover:bg-accent text-sidebar-foreground'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <GlobeIcon className="size-3 shrink-0 opacity-65" />
                      <span className="truncate font-mono">{h.label}</span>
                    </span>
                    <span className="font-mono text-[11px] opacity-75 tabular-nums">{h.count}</span>
                  </button>
                );
              })}
            </section>

            <Separator />

            <section className="flex flex-col gap-1.5">
              <button
                type="button"
                data-testid="sidebar-streams-header-btn"
                onClick={() =>
                  setView((v) => {
                    const onlyStreams =
                      v.kinds.length === 2 && v.kinds.includes('ws') && v.kinds.includes('sse');
                    return { ...v, kinds: onlyStreams ? [] : ['ws', 'sse'] };
                  })
                }
                className="flex items-center justify-between rounded-md px-1 py-0.5 text-left text-sidebar-foreground hover:bg-accent"
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  <RadioIcon className="size-3 text-primary" />
                  {t.sectionStreams}
                </span>
                <Badge variant="secondary" className="h-5 font-mono text-[11px] tabular-nums">
                  {sidebar.streamCount}
                </Badge>
              </button>
              {sidebar.streams.length > 0 && (
                <div data-testid="sidebar-streams-list" className="flex flex-col gap-0.5 pl-1">
                  {sidebar.streams.slice(0, 12).map((s) => {
                    const isSelected = view.selectedRecordId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        data-testid="sidebar-stream-item"
                        data-stream-id={s.id}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedFrameId(undefined);
                          setView((v) => ({ ...v, selectedRecordId: s.id }));
                          setMobilePane('inspector');
                          setScrollToSelectedToken((n) => n + 1);
                        }}
                        title={`${s.kind.toUpperCase()} ${s.host}${s.path} · ${s.clientLabel} (${s.frameCount} msgs)`}
                        className={cn(
                          'flex items-center justify-between gap-1.5 rounded px-1.5 py-1 text-left text-[11px] transition-colors',
                          isSelected
                            ? 'bg-primary text-primary-foreground'
                            : 'text-sidebar-foreground hover:bg-accent'
                        )}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full',
                              s.open
                                ? isSelected
                                  ? 'bg-primary-foreground'
                                  : 'bg-status-ok'
                                : 'bg-muted-foreground/50'
                            )}
                          />
                          <span
                            className={cn(
                              'shrink-0 font-mono text-[10px] font-semibold uppercase',
                              isSelected ? 'text-primary-foreground' : 'text-primary'
                            )}
                          >
                            {s.kind}
                          </span>
                          <span className="truncate font-mono">{s.path}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] opacity-75 tabular-nums">
                          {s.frameCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <Separator />

            <section className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1.5 rounded-md px-2 py-1 hover:bg-accent">
                <button
                  type="button"
                  data-testid="sidebar-mocks-open-btn"
                  onClick={() => handleOpenMockDialog(null)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium"
                >
                  <span className="truncate">{t.sectionMocks}</span>
                  <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                    {mocks.length}
                  </Badge>
                </button>
                <Switch
                  size="sm"
                  data-testid="sidebar-mocks-master-toggle"
                  aria-label={`Toggle all ${t.sectionMocks}`}
                  checked={settings.mocksEnabled !== false}
                  onCheckedChange={(checked) => void handleToggleMocksMaster(checked)}
                />
              </div>
              {mocks.length > 0 && (
                <div
                  data-testid="sidebar-mocks-list"
                  className={cn(
                    'flex flex-col gap-0.5 pl-1.5 transition-opacity',
                    settings.mocksEnabled === false && 'opacity-45'
                  )}
                >
                  {mocks.slice(0, 12).map((m) => (
                    <div
                      key={m.id}
                      data-testid="sidebar-mock-item"
                      className={cn(
                        'flex items-center justify-between gap-1.5 rounded px-1.5 py-1 text-[11px] hover:bg-accent',
                        !m.enabled && 'opacity-55'
                      )}
                      title={`${m.urlPattern} · ${m.clientScope.mode === 'all' ? t.allClients : m.clientScope.clients.join(', ')}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenMockDialog(m.id)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-primary">
                          {m.action === 'forward' ? 'FWD' : m.action === 'block' ? 'BLK' : m.status}
                        </span>
                        <span className="truncate font-mono text-sidebar-foreground">
                          {m.name || m.urlPattern}
                        </span>
                        {m.clientScope.mode === 'selected' && (
                          <span
                            data-testid="sidebar-mock-client-badge"
                            className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground"
                          >
                            {m.clientScope.clients.length}c
                          </span>
                        )}
                      </button>
                      <Switch
                        size="sm"
                        data-testid="sidebar-mock-toggle"
                        aria-label={`Toggle ${m.name || m.urlPattern}`}
                        checked={m.enabled}
                        onCheckedChange={() => void handleToggleMock(m)}
                      />
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                data-testid="sidebar-headers-btn"
                onClick={() => {
                  setDrawerMode('rules');
                  setDrawerTab('headers');
                  setDrawerOpen(true);
                }}
                className="flex items-center justify-between rounded-md px-2 py-1 text-left hover:bg-accent"
              >
                <span>{t.sectionHeaders}</span>
                <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                  {headerRules.length}
                </Badge>
              </button>
              <button
                type="button"
                data-testid="sidebar-streams-btn"
                onClick={() => {
                  setDrawerMode('rules');
                  setDrawerTab('streams');
                  setDrawerOpen(true);
                }}
                className="flex items-center justify-between rounded-md px-2 py-1 text-left hover:bg-accent"
              >
                <span>{t.sectionStreamRules}</span>
                <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                  {streamRules.length}
                </Badge>
              </button>
            </section>
          </aside>

          {/* Drag-Resizable Sidebar Splitter (Desktop & Landscape Tablet 3-pane) */}
          {!sidebarCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              data-testid="sidebar-resize-handle"
              onPointerDown={startSidebarResize}
              onDoubleClick={() => setSidebarWidth(224)}
              className="proxybro-sidebar-splitter hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/40 lg:block"
            />
          )}

          {/* Traffic + Dockable Inspector Container (Direct Grid Host for Foldable Book/Tabletop + Tablet Split) */}
          <div
            data-testid="workspace-main-split"
            data-layout-posture={layout.posture}
            className={cn(
              'proxybro-main-split flex min-h-0 min-w-0 flex-1 overflow-hidden',
              effectiveInspectorPosition === 'bottom'
                ? 'flex-col'
                : effectiveInspectorPosition === 'left'
                  ? 'flex-row-reverse'
                  : 'flex-row'
            )}
          >
          {/* Center / Duo-Left / Tabletop-Top Pane: Overview Timeline + Virtualized Traffic Table */}
          <main
            className={cn(
              'proxybro-duo-left flex min-h-0 min-w-0 flex-1 flex-col',
              !layout.isDualScreen && mobilePane !== 'traffic' && 'max-md:hidden'
            )}
          >
            {!timelineCollapsed && (
              <TimelineOverview
                records={allRecords.filter((r) => view.includeArchived || !r.archived)}
                {...(view.timeRange ? { timeRange: view.timeRange } : {})}
                {...(visibleTimeSpan ? { visibleTimeSpan } : {})}
                {...(view.selectedRecordId ? { selectedId: view.selectedRecordId } : {})}
                activeHosts={view.hosts}
                activeClients={view.clients}
                showHostTracks={timelineShowHostTracks}
                showClientTracks={timelineShowClientTracks}
                onToggleHostTracks={() => setTimelineShowHostTracks((v) => !v)}
                onToggleClientTracks={() => setTimelineShowClientTracks((v) => !v)}
                onToggleHostFilter={toggleHostFilter}
                onToggleClientFilter={toggleClientFilter}
                onSelectRecord={(recordId) => {
                  setSelectedFrameId(undefined);
                  setView((v) => ({ ...v, selectedRecordId: recordId }));
                  setMobilePane('inspector');
                }}
                onChangeRange={(range) =>
                  setView((v) => {
                    const next = { ...v };
                    if (range) return { ...next, timeRange: range };
                    delete (next as { timeRange?: readonly [number, number] }).timeRange;
                    return next;
                  })
                }
                title={t.timelineTitle}
                clearLabel={t.timelineClearRange}
                dragHint={t.timelineDragHint}
                visibleFrameLabel={t.timelineVisibleFrame}
                zoomInLabel={t.timelineZoomIn}
                zoomOutLabel={t.timelineZoomOut}
                zoomResetLabel={t.timelineZoomReset}
                zoomToSelectionLabel={t.timelineZoomToSelection}
                hostTracksLabel={t.timelineTrackHosts}
                clientTracksLabel={t.timelineTrackClients}
              />
            )}

            <TrafficTable
              rows={trafficRows}
              {...(view.selectedRecordId ? { selectedRecordId: view.selectedRecordId } : {})}
              {...(selectedFrameId ? { selectedFrameId } : {})}
              scrollToSelectedToken={scrollToSelectedToken}
              sortBy={sortBy}
              sortDir={sortDir}
              onToggleSort={handleToggleSort}
              checkedRecordIds={checkedRecordIds}
              onChangeCheckedRecordIds={setCheckedRecordIds}
              onVisibleTimeSpanChange={setVisibleTimeSpan}
              onToggleGroup={toggleGroupExpanded}
              onSelectRecord={(rec) => {
                setSelectedFrameId(undefined);
                setView((v) => ({ ...v, selectedRecordId: rec.id }));
                setMobilePane('inspector');
              }}
              onSelectFrame={(rec, frame) => {
                setSelectedFrameId(frame.id);
                setView((v) => ({ ...v, selectedRecordId: rec.id }));
                setMobilePane('inspector');
              }}
              messages={t}
            />
          </main>

          {/* Physical Hinge / Fold Crease Spacer (active in Book L|R and Tabletop T/B postures) */}
          <div data-testid="fold-hinge-spacer" className="proxybro-duo-hinge hidden" aria-hidden="true">
            <span className="h-8 w-1 rounded-full bg-border/80" />
          </div>

          {/* Drag-Resizable Inspector Splitter */}
          {!inspectorCollapsed && (
            <div
              role="separator"
              aria-orientation={effectiveInspectorPosition === 'bottom' ? 'horizontal' : 'vertical'}
              aria-label="Resize inspector"
              data-testid="inspector-resize-handle"
              onPointerDown={startInspectorResize}
              onDoubleClick={() => {
                setInspectorWidth(440);
                setInspectorHeight(300);
              }}
              className={cn(
                'proxybro-inspector-splitter hidden shrink-0 bg-border/80 transition-colors hover:bg-primary/50 md:block',
                effectiveInspectorPosition === 'bottom' ? 'h-1 w-full cursor-row-resize' : 'h-full w-1 cursor-col-resize'
              )}
            />
          )}

          {/* Right / Bottom / Left / Duo-Right / Tabletop-Bottom Pane: Traffic Item Details (Inspector) */}
          <div
            data-testid="workspace-inspector"
            style={
              effectiveInspectorPosition === 'bottom'
                ? { height: `${inspectorHeight}px` }
                : { width: `${inspectorWidth}px` }
            }
            className={cn(
              'proxybro-duo-right flex shrink-0 flex-col max-md:!h-auto max-md:!w-full',
              !layout.isDualScreen && mobilePane !== 'inspector' && 'max-md:hidden',
              inspectorCollapsed && !layout.isDualScreen && 'md:hidden'
            )}
          >
            <RecordInspector
              {...(selectedRecord ? { record: selectedRecord } : {})}
              {...(selectedFrameId ? { selectedFrameId } : {})}
              onSelectFrame={setSelectedFrameId}
              onJumpToSelected={handleJumpToSelected}
              vimMode={vimMode}
              onToggleVimMode={() => setVimMode((v) => !v)}
              messages={t}
              onOpenMockEditor={(mockId) => handleOpenMockDialog(mockId ?? null)}
              onSaveDirectMock={async (rec, { body, status }) => {
                const contentType =
                  rec.contentType ??
                  (typeof rec.responseHeaders['content-type'] === 'string'
                    ? rec.responseHeaders['content-type']
                    : 'application/json; charset=utf-8');
                const payload = {
                  name: `Mock ${rec.method} ${rec.path}`,
                  method: rec.method,
                  urlPattern: `${rec.scheme}://${rec.host}${rec.path}${rec.query ? `?${rec.query}` : ''}`,
                  action: 'respond',
                  status,
                  headers: { 'content-type': contentType },
                  body,
                  clientScope: { mode: 'selected', clients: [rec.client.id] }
                };
                if (!connected) {
                  const now = Date.now();
                  const localId = `mock-local-${now}`;
                  setMocks((prev) => [
                    {
                      id: localId,
                      name: payload.name,
                      enabled: true,
                      method: payload.method,
                      urlPattern: payload.urlPattern,
                      clientScope: { mode: 'selected', clients: [rec.client.id] },
                      action: 'respond',
                      status,
                      headers: payload.headers,
                      body,
                      hitCount: 0,
                      createdAt: now,
                      updatedAt: now
                    },
                    ...prev
                  ]);
                  return localId;
                }
                let createdId: string | undefined;
                await executeWithWritePasskey(`POST /api/mocks (${rec.path})`, async (wt) => {
                  const created = await client.createMock(payload, wt);
                  createdId = created.id;
                  setMocks(await client.listMocks());
                });
                return createdId;
              }}
              onResend={(rec, overrides) => {
                if (!connected) {
                  const now = Date.now();
                  let nextUrl = overrides?.url ?? rec.url;
                  let nextHost = rec.host;
                  let nextPath = rec.path;
                  let nextQuery = rec.query;
                  let nextScheme = rec.scheme;
                  try {
                    const parsed = new URL(nextUrl);
                    nextUrl = parsed.toString();
                    nextScheme = parsed.protocol.replace(/:$/, '');
                    nextHost = parsed.host;
                    nextPath = parsed.pathname || '/';
                    nextQuery = parsed.search.startsWith('?') ? parsed.search.slice(1) : '';
                  } catch {
                    // keep original parts if custom url invalid
                  }
                  const nextMethod = (overrides?.method ?? rec.method).toUpperCase();
                  const nextHeaders = overrides?.headers ?? rec.requestHeaders;
                  const nextBody =
                    overrides?.body !== undefined
                      ? {
                          encoding: 'utf8' as const,
                          content: overrides.body,
                          byteLength: overrides.body.length,
                          truncated: false
                        }
                      : rec.requestBody;
                  const clonedId = `resend-local-${now}`;
                  setRecords((prev) => {
                    const nextSeq = prev.reduce((max, r) => Math.max(max, r.seq ?? 0), 0) + 1;
                    const cloned: TrafficRecord = {
                      ...rec,
                      id: clonedId,
                      seq: nextSeq,
                      method: nextMethod,
                      url: nextUrl,
                      scheme: nextScheme,
                      host: nextHost,
                      path: nextPath,
                      query: nextQuery,
                      requestHeaders: nextHeaders,
                      ...(nextBody ? { requestBody: nextBody } : {}),
                      timing: { ...rec.timing, startedAt: now }
                    };
                    return [cloned, ...prev];
                  });
                  setView((v) => ({ ...v, selectedRecordId: clonedId }));
                  return;
                }
                void executeWithWritePasskey(`POST /api/records/${rec.id}/resend`, async (wt) => {
                  const resent = await client.resendRecord(rec.id, overrides, wt);
                  setView((v) => ({ ...v, selectedRecordId: resent.id }));
                });
              }}
              onOpenInWorkbench={(rec) => {
                setWbDraft(trafficRecordToApiRequest(rec));
                setWorkspaceMode('workbench');
              }}
              onToggleArchive={(rec) => {
                const nextArchived = !rec.archived;
                if (!connected) {
                  setRecords((prev) => prev.map((r) => (r.id === rec.id ? { ...r, archived: nextArchived } : r)));
                  return;
                }
                void executeWithWritePasskey(`POST /api/records/${rec.id}/archive`, async (wt) => {
                  await client.archiveRecord(rec.id, nextArchived, wt);
                });
              }}
              onDelete={(rec) => {
                if (!connected) {
                  setRecords((prev) => prev.filter((r) => r.id !== rec.id));
                  return;
                }
                void executeWithWritePasskey(`DELETE /api/records/${rec.id}`, async (wt) => {
                  await client.deleteRecord(rec.id, wt);
                });
              }}
              onSendStream={(id, dir, data) => {
                if (!connected) {
                  setRecords((prev) =>
                    prev.map((r) =>
                      r.id === id
                        ? {
                            ...r,
                            frames: [
                              ...(r.frames ?? []),
                              {
                                id: `f-local-${Date.now()}`,
                                timestamp: Date.now(),
                                direction: dir,
                                opcode: r.kind === 'sse' ? 'sse' : 'text',
                                data
                              }
                            ]
                          }
                        : r
                    )
                  );
                  return;
                }
                void executeWithWritePasskey(`POST /api/streams/${id}/send`, async (wt) => {
                  await client.sendStreamMessage(id, dir, data, wt);
                });
              }}
              onCloseStream={(id, mode: StreamCloseMode) => {
                if (!connected) {
                  setRecords((prev) =>
                    prev.map((r) => (r.id === id ? { ...r, streamState: 'closed' } : r))
                  );
                  return;
                }
                void executeWithWritePasskey(`POST /api/streams/close (${mode})`, async (wt) => {
                  await client.closeStream(
                    {
                      id,
                      mode,
                      ...(mode === 'ws_close' ? { code: 1012, reason: 'Closed from proxybro App' } : {})
                    },
                    wt
                  );
                });
              }}
            />
          </div>
          </div>

          {/* Global AI Chat Panel (scoped to entire Traffic List; docks cleanly on Screen 2 in Book/Tabletop postures) */}
          {(aiChatOpen || (!layout.isDualScreen && mobilePane === 'chat')) && (
            <div
              data-testid="global-ai-chat-panel"
              className={cn(
                'proxybro-duo-chat flex min-h-0 shrink-0 flex-col border-l bg-card',
                'max-md:w-full',
                !layout.isDualScreen && mobilePane !== 'chat' && 'max-md:hidden',
                'md:absolute md:inset-y-0 md:right-0 md:z-30 md:w-[380px] md:shadow-xl',
                '2xl:static 2xl:z-auto 2xl:w-[360px] 2xl:shadow-none'
              )}
            >
              <AiChatPane
                records={filteredRecords}
                mocks={mocks}
                {...(selectedRecord ? { selectedRecord } : {})}
                connected={connected}
                messages={t}
                onClose={() => {
                  setAiChatOpen(false);
                  if (mobilePane === 'chat') setMobilePane('traffic');
                }}
                onFocusView={(patch) => setView((v) => ({ ...v, ...patch }))}
                onCreateQuickMock={async (rec, status) => {
                  const payload = {
                    name: `AI Mock ${status} ${rec.path}`,
                    method: rec.method,
                    urlPattern: `${rec.scheme}://${rec.host}${rec.path}`,
                    action: 'respond',
                    status,
                    body: JSON.stringify({ mockedBy: 'proxybro-ai', status }),
                    clientScope: { mode: 'selected', clients: [rec.client.id] }
                  };
                  if (connected) {
                    await executeWithWritePasskey(`POST /api/mocks (${status})`, async (wt) => {
                      await client.createMock(payload, wt);
                      setMocks(await client.listMocks());
                    });
                  }
                }}
              />
            </div>
          )}
        </div>
        )}

        {/* Global Vim Mode Status & Command Line Bar (Esc, /, : commands across entire App) */}
        {(vimMode || globalVimCmdOpen) && (
          <div
            data-testid="global-vim-bar"
            className="flex shrink-0 items-center justify-between gap-3 border-t bg-sidebar px-3 py-1 font-mono text-xs"
          >
            {globalVimCmdOpen ? (
              <form
                className="flex flex-1 items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  executeGlobalVimCommand(globalVimCmdText);
                }}
              >
                <span className="font-bold text-primary">:</span>
                <input
                  autoFocus
                  data-testid="global-vim-command-input"
                  value={globalVimCmdText}
                  onChange={(e) => setGlobalVimCmdText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setGlobalVimCmdOpen(false);
                      setGlobalVimCmdText('');
                    }
                  }}
                  placeholder={t.vimCommandPlaceholder}
                  className="flex-1 bg-transparent text-foreground outline-none"
                />
              </form>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span data-testid="global-vim-mode-badge" className="shrink-0 font-semibold text-primary">
                  -- NORMAL --
                </span>
                {globalVimNotice ? (
                  <span data-testid="global-vim-notice" className="truncate text-foreground">
                    {globalVimNotice}
                  </span>
                ) : (
                  <span className="truncate text-[11px] text-muted-foreground max-sm:hidden">
                    {t.vimGlobalHint}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Thumb-Friendly Bottom Tab Bar on Narrow Single-Screen Phones (< 768px; hidden when Dual-Screen unfolded) */}
        <nav
          aria-label="Mobile navigation"
          data-testid="mobile-bottom-nav"
          className={cn(
            'hidden shrink-0 grid-cols-4 border-t bg-sidebar px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]',
            !layout.isDualScreen && 'max-md:grid'
          )}
        >
          {(
            [
              { id: 'sidebar', label: t.paneSidebar, icon: LayersIcon },
              { id: 'traffic', label: `${t.paneTraffic}`, icon: ActivityIcon },
              { id: 'inspector', label: t.paneInspector, icon: SearchIcon },
              { id: 'chat', label: t.paneAiChat, icon: MessageSquareIcon }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mobilePane === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMobilePane(tab.id);
                  setAiChatOpen(tab.id === 'chat');
                }}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-md py-1 text-[11px] font-medium transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground'
                )}
              >
                <Icon className="size-4" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Pure Mock / Rewrite Modal (no Settings tabs; includes full BodyViewerEditor) */}
        <MockDialog
          open={mockDialogOpen}
          onOpenChange={setMockDialogOpen}
          editingMockId={editingMockId}
          availableClients={availableMockClients}
          vimMode={vimMode}
          onToggleVimMode={() => setVimMode((v) => !v)}
          mocks={mocks}
          messages={t}
          onCreateMock={async (payload) => {
            if (!connected) {
              const now = Date.now();
              setMocks((prev) => [
                {
                  id: `mock-local-${now}`,
                  name: String(payload.name ?? 'Mock'),
                  enabled: true,
                  method: String(payload.method ?? 'GET'),
                  urlPattern: String(payload.urlPattern ?? ''),
                  clientScope: (payload.clientScope as MockRule['clientScope']) ?? { mode: 'all' },
                  action: (payload.action as MockRule['action']) ?? 'respond',
                  ...(payload.status !== undefined ? { status: Number(payload.status) } : {}),
                  ...(payload.body !== undefined ? { body: String(payload.body) } : {}),
                  ...(payload.delayMs !== undefined ? { delayMs: Number(payload.delayMs) } : {}),
                  ...(payload.forwardTo !== undefined ? { forwardTo: String(payload.forwardTo) } : {}),
                  hitCount: 0,
                  createdAt: now,
                  updatedAt: now
                },
                ...prev
              ]);
              return;
            }
            await executeWithWritePasskey('POST /api/mocks', async (wt) => {
              await client.createMock(payload, wt);
              setMocks(await client.listMocks());
            });
          }}
          onUpdateMock={async (id, patch) => {
            if (!connected) {
              setMocks((prev) =>
                prev.map((m) => (m.id === id ? { ...m, ...(patch as Partial<MockRule>), updatedAt: Date.now() } : m))
              );
              return;
            }
            await executeWithWritePasskey(`PATCH /api/mocks/${id}`, async (wt) => {
              await client.updateMock(id, patch, wt);
              setMocks(await client.listMocks());
            });
          }}
          onToggleMock={handleToggleMock}
          onDeleteMock={async (id) => {
            if (!connected) {
              setMocks((prev) => prev.filter((m) => m.id !== id));
              return;
            }
            await executeWithWritePasskey(`DELETE /api/mocks/${id}`, async (wt) => {
              await client.deleteMock(id, wt);
              setMocks(await client.listMocks());
            });
          }}
        />

        {/* Separated Settings Modal (Connection / Appearance / Security) OR Sidebar Rules Modal (Headers / Streams) */}
        <RuleDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          mode={drawerMode}
          initialTab={drawerTab}
          headers={headerRules}
          streamRules={streamRules}
          settings={settings}
          sessions={sessions}
          isLoopbackHost={isLoopbackHost}
          proxyUrl={proxyUrl}
          defaultProxyPort={defaultProxyPort}
          apiKey={apiKey}
          servers={serversWithStatus}
          activeServerId={activeServerId}
          themePreset={themePreset}
          syntaxTheme={syntaxTheme}
          inspectorPosition={inspectorPosition}
          foldLayoutMode={foldLayoutMode}
          detectedPosture={layout.posture}
          sidebarCollapsed={sidebarCollapsed}
          inspectorCollapsed={inspectorCollapsed}
          timelineCollapsed={timelineCollapsed}
          restGroupKeyMode={restGroupKeyMode}
          streamGroupKeyMode={streamGroupKeyMode}
          streamGroupJsonFields={streamGroupJsonFields}
          messages={t}
          onChangeThemePreset={setThemePreset}
          onChangeSyntaxTheme={setSyntaxTheme}
          onChangeInspectorPosition={setInspectorPosition}
          onChangeFoldLayoutMode={setFoldLayoutMode}
          onToggleSidebarCollapsed={() => setSidebarCollapsed((c) => !c)}
          onToggleInspectorCollapsed={() => setInspectorCollapsed((c) => !c)}
          onToggleTimelineCollapsed={() => setTimelineCollapsed((c) => !c)}
          onChangeRestGroupKeyMode={setRestGroupKeyMode}
          onChangeStreamGroupKeyMode={setStreamGroupKeyMode}
          onChangeStreamGroupJsonFields={setStreamGroupJsonFields}
          onCreateHeaderRule={async (payload) => {
            if (!connected) return;
            await executeWithWritePasskey('POST /api/headers', async (wt) => {
              await client.createHeaderRule(payload, wt);
              setHeaderRules(await client.listHeaderRules());
            });
          }}
          onDeleteHeaderRule={async (id) => {
            if (!connected) return;
            await executeWithWritePasskey(`DELETE /api/headers/${id}`, async (wt) => {
              await client.deleteHeaderRule(id, wt);
              setHeaderRules(await client.listHeaderRules());
            });
          }}
          onCreateStreamRule={async (payload) => {
            if (!connected) return;
            await executeWithWritePasskey('POST /api/streams/rules', async (wt) => {
              await client.createStreamRule(payload, wt);
              setStreamRules(await client.listStreamRules());
            });
          }}
          onDeleteStreamRule={async (id) => {
            if (!connected) return;
            await executeWithWritePasskey(`DELETE /api/streams/rules/${id}`, async (wt) => {
              await client.deleteStreamRule(id, wt);
              setStreamRules(await client.listStreamRules());
            });
          }}
          onUpdateSecurityPolicy={async (patch) => {
            if (!connected) {
              setSettings((prev) => ({
                ...prev,
                security: { ...prev.security, ...patch }
              }));
              return;
            }
            try {
              const updated = await client.updateSettings({
                security: { ...settings.security, ...patch }
              });
              setSettings(updated);
            } catch (err) {
              if (err instanceof HostPasskeyRequiredError) {
                const hostToken = await verifyHostWriteOnce('update_security_policy');
                const updated = await client.updateSettings(
                  { security: { ...settings.security, ...patch } },
                  undefined,
                  hostToken
                );
                setSettings(updated);
                return;
              }
              if (err instanceof MutualPasskeySecurityChangeRequiredError) {
                const change = await client.startSecurityChange('update_security_policy', patch);
                const proof = clientPasskeyIdentity
                  ? await assertExistingPasskey(change.clientChallenge, clientPasskeyIdentity)
                  : await assertDiscoverablePasskey(change.clientChallenge);
                await client.clientVerifySecurityChange(change.changeId, proof);
                return;
              }
              throw err;
            }
          }}
          onRevokeSession={async (sessionId) => {
            if (!connected) return;
            try {
              await client.revokeSession(sessionId);
            } catch (err) {
              if (err instanceof HostPasskeyRequiredError) {
                const hostToken = await verifyHostWriteOnce(`revoke_session:${sessionId}`);
                await client.revokeSession(sessionId, hostToken);
              } else {
                throw err;
              }
            }
            setSessions(await client.listSessions());
          }}
          onOpenRemotePairing={() => {
            setDrawerOpen(false);
            setRemotePairOpen(true);
          }}
          onUpdateConnection={(url, key, nextPort) => {
            if (nextPort !== undefined) {
              setDefaultProxyPort(nextPort);
            }
            const effectivePort = nextPort ?? defaultProxyPort;
            const safe = url.trim() === '' ? '' : sanitizeProxyUrl(url);
            if (safe !== undefined) {
              setProxyUrl(safe);
              setProxyServers((prev) =>
                prev.map((s) =>
                  s.id === activeServerId
                    ? { ...s, url: safe || `http://127.0.0.1:${effectivePort}` }
                    : s
                )
              );
            }
            setApiKey(key);
            if (key) serverKeysRef.current.set(activeServerId, key);
            else serverKeysRef.current.delete(activeServerId);
            setDrawerOpen(false);
          }}
          onAddServer={(name, url, key) => {
            const safe = sanitizeProxyUrl(url);
            if (!safe) return;
            const id = `srv-${Date.now().toString(36)}`;
            if (key) serverKeysRef.current.set(id, key);
            setProxyServers((prev) => [...prev, { id, name, url: safe, enabled: true }]);
          }}
          onRemoveServer={(id) => {
            if (id === activeServerId) return;
            serverKeysRef.current.delete(id);
            setProxyServers((prev) => prev.filter((s) => s.id !== id));
          }}
          onToggleServer={(id) => {
            if (id === activeServerId) return;
            setProxyServers((prev) =>
              prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
            );
          }}
          onSelectPrimaryServer={(id) => {
            const target = proxyServers.find((s) => s.id === id);
            if (!target) return;
            setActiveServerId(target.id);
            setProxyUrl(target.url);
            setApiKey(serverKeysRef.current.get(target.id) ?? '');
            setProxyServers((prev) =>
              prev.map((s) => (s.id === id ? { ...s, enabled: true } : s))
            );
          }}
          onUpdateFailoverRelay={handleUpdateFailoverRelay}
          onSelectNetworkProfile={handleSelectNetworkProfile}
        />

        {/* Host Loopback Passkey Approval Popup (Pairing or Remote Mutual Security Change) */}
        <HostPasskeyApprovalDialog
          pairing={
            hostPendingPairing ??
            (hostPendingSecChange
              ? {
                  pairId: hostPendingSecChange.changeId,
                  verificationCode: hostPendingSecChange.verificationCode,
                  clientLabel: `${hostPendingSecChange.clientLabel} · ${hostPendingSecChange.action}`,
                  clientIp: hostPendingSecChange.clientIp,
                  hostChallenge: hostPendingSecChange.hostChallenge,
                  clientChallenge: hostPendingSecChange.clientChallenge,
                  hostApproved: hostPendingSecChange.hostApproved,
                  clientVerified: hostPendingSecChange.clientVerified,
                  status: hostPendingSecChange.status === 'applied' ? 'paired' : hostPendingSecChange.status,
                  createdAt: hostPendingSecChange.createdAt,
                  expiresAt: hostPendingSecChange.expiresAt
                }
              : null)
          }
          requireMutualPasskey={hostPendingSecChange ? true : (settings?.security.requireMutualPasskey ?? true)}
          messages={t}
          onApprove={async (pairing) => {
            const getHostProof = async (challenge: string) => {
              if (hostPasskeyIdentity) {
                return assertExistingPasskey(challenge, hostPasskeyIdentity);
              }
              const reg = await registerAndSignPasskey(challenge, 'proxybro Host');
              setHostPasskeyIdentity(reg.identity);
              return reg.proof;
            };
            if (hostPendingSecChange && pairing.pairId === hostPendingSecChange.changeId) {
              const proof = await getHostProof(hostPendingSecChange.hostChallenge);
              await client.hostApproveSecurityChange(hostPendingSecChange.changeId, true, proof);
              setHostPendingSecChange(null);
              return;
            }
            let proof;
            if (settings?.security.requireMutualPasskey !== false) {
              proof = await getHostProof(pairing.hostChallenge);
            }
            await client.hostApprovePairing(pairing.pairId, true, proof);
            setHostPendingPairing(null);
            setSessions(await client.listSessions());
          }}
          onReject={async (pairing) => {
            if (hostPendingSecChange && pairing.pairId === hostPendingSecChange.changeId) {
              await client.hostApproveSecurityChange(hostPendingSecChange.changeId, false);
              setHostPendingSecChange(null);
              return;
            }
            await client.hostApprovePairing(pairing.pairId, false);
            setHostPendingPairing(null);
          }}
        />

        {/* Remote Client Mutual Passkey Pairing & Registered-Device Reconnect Dialog */}
        <RemotePairingDialog
          open={remotePairOpen}
          onOpenChange={setRemotePairOpen}
          activePairing={remotePairing}
          hasRegisteredDevices={hasRegisteredDevices}
          messages={t}
          onReconnectPasskey={async () => {
            const ch = await client.startReconnect();
            const proof = clientPasskeyIdentity
              ? await assertExistingPasskey(ch.challenge, clientPasskeyIdentity)
              : await assertDiscoverablePasskey(ch.challenge);
            const res = await client.verifyReconnect(ch.challengeId, proof);
            setClientPasskeyIdentity({
              credentialId: res.credentialId,
              publicKeySpki: res.publicKeySpki
            });
            setSessionToken(res.sessionToken);
            setRemotePairOpen(false);
            setRemotePairing(null);
            setRemotePollSecret('');
          }}
          onStartPairing={async (clientLabel) => {
            const { pairing: p, pollSecret } = await client.startPairing(clientLabel);
            setRemotePairing(p);
            setRemotePollSecret(pollSecret);
          }}
          onVerifyClientPasskey={async (pairing) => {
            let proof;
            if (clientPasskeyIdentity) {
              proof = await assertExistingPasskey(pairing.clientChallenge, clientPasskeyIdentity);
            } else {
              const reg = await registerAndSignPasskey(pairing.clientChallenge, pairing.clientLabel);
              setClientPasskeyIdentity(reg.identity);
              proof = reg.proof;
            }
            const res = await client.clientVerifyPairing(pairing.pairId, remotePollSecret, proof);
            setRemotePairing(res.pairing);
            if (res.sessionToken) {
              setSessionToken(res.sessionToken);
              setRemotePairOpen(false);
              setRemotePairing(null);
              setRemotePollSecret('');
            }
          }}
        />

        {/* Fallback Retry Dialog (only shown if direct Passkey trigger failed or was cancelled) */}
        <WritePasskeyPromptDialog
          open={Boolean(pendingWriteRetry)}
          mode={pendingWriteRetry?.mode ?? 'remote-write'}
          actionLabel={pendingWriteRetry?.actionLabel ?? ''}
          initialError={pendingWriteRetry?.error ?? null}
          messages={t}
          onCancel={() => setPendingWriteRetry(null)}
          onConfirm={async () => {
            if (!pendingWriteRetry) return;
            const retry = pendingWriteRetry;
            if (retry.mode === 'host-write') {
              const newHostToken = await verifyHostWriteOnce(retry.actionLabel);
              setPendingWriteRetry(null);
              await retry.run(newHostToken);
              return;
            }
            const writeToken = await verifyRemoteWriteOnce(retry.actionLabel);
            setPendingWriteRetry(null);
            await retry.run(writeToken);
          }}
        />
      </div>
    </TooltipProvider>
    </VimProvider>
  );
}
