import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_NETWORK_PROFILES,
  DEFAULT_SECURITY_POLICY,
  SUPPORTED_LOCALES,
  buildViewLink,
  createEmptyViewState,
  matchesViewFilter,
  resolveLocale,
  summarizeSidebar,
  type HeaderRule,
  type Locale,
  type MockRule,
  type NetworkProfile,
  type PairedSessionView,
  type PairingRequestView,
  type ProxySettings,
  type SecurityChangeRequestView,
  type StatusClass,
  type StreamCloseMode,
  type StreamRule,
  type TrafficKind,
  type TrafficRecord,
  type ViewState
} from '@proxybro/core';
import {
  HostPasskeyRequiredError,
  MutualPasskeySecurityChangeRequiredError,
  ProxybroClient,
  WritePasskeyRequiredError
} from '@proxybro/client';
import {
  ActivityIcon,
  CheckIcon,
  DownloadIcon,
  FingerprintIcon,
  GaugeIcon,
  GlobeIcon,
  LanguagesIcon,
  LayersIcon,
  Link2Icon,
  MessageSquareIcon,
  MoonIcon,
  PanelLeftIcon,
  RadioIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SunIcon,
  WifiIcon,
  WifiOffIcon
} from 'lucide-react';
import { AiChatPane } from '@/components/AiChatPane';
import {
  HostPasskeyApprovalDialog,
  RemotePairingDialog,
  WritePasskeyPromptDialog
} from '@/components/PasskeyDialogs';
import { RecordInspector } from '@/components/RecordInspector';
import { RuleDrawer, type MockDraft } from '@/components/RuleDrawer';
import { TimelineOverview } from '@/components/TimelineOverview';
import { TrafficTable } from '@/components/TrafficTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MESSAGES } from '@/i18n/messages';
import { bootstrapFromLocation, sanitizeProxyUrl, syncViewToUrl } from '@/lib/connection';
import { SAMPLE_HEADERS, SAMPLE_MOCKS, SAMPLE_RECORDS } from '@/lib/sampleData';
import { cn } from '@/lib/utils';
import {
  assertExistingPasskey,
  registerAndSignPasskey,
  type LocalPasskeyIdentity
} from '@/lib/webauthn';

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
  readonly run: (token: string) => Promise<void>;
}

export function App() {
  const boot = useMemo(() => bootstrapFromLocation(), []);
  const [proxyUrl, setProxyUrl] = useState(boot.proxyUrl);
  const [apiKey, setApiKey] = useState(boot.apiKey ?? '');
  const [sessionToken, setSessionToken] = useState<string>('');
  const [hostWriteToken, setHostWriteToken] = useState<string>('');
  const [isLoopbackHost, setIsLoopbackHost] = useState(!boot.isHosted);
  const [connected, setConnected] = useState(false);

  const [locale, setLocale] = useState<Locale>(() =>
    resolveLocale(typeof navigator !== 'undefined' ? navigator.languages : undefined)
  );
  const [dark, setDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );

  const [view, setView] = useState<ViewState>(boot.initialView);
  const [visibleTimeSpan, setVisibleTimeSpan] = useState<readonly [number, number] | undefined>(undefined);
  const [records, setRecords] = useState<readonly TrafficRecord[]>(SAMPLE_RECORDS);
  const [mocks, setMocks] = useState<readonly MockRule[]>(SAMPLE_MOCKS);
  const [headerRules, setHeaderRules] = useState<readonly HeaderRule[]>(SAMPLE_HEADERS);
  const [streamRules, setStreamRules] = useState<readonly StreamRule[]>([]);
  const [settings, setSettings] = useState<ProxySettings>(() => ({
    activeNetworkProfileId: null,
    networkProfiles: [...BUILTIN_NETWORK_PROFILES],
    upstreamProxies: [],
    requirePasskeyApproval: true,
    security: DEFAULT_SECURITY_POLICY,
    defaultLocale: 'en'
  }));
  const [sessions, setSessions] = useState<readonly PairedSessionView[]>([]);

  // Responsive layout states (Desktop / Duo Foldable / Tablet / Narrow Phone)
  const [tabletSidebarOpen, setTabletSidebarOpen] = useState(false);
  const [rightPaneTab, setRightPaneTab] = useState<'inspector' | 'chat'>('inspector');
  const [mobilePane, setMobilePane] = useState<'sidebar' | 'traffic' | 'inspector' | 'chat'>('traffic');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'mocks' | 'headers' | 'streams' | 'security' | 'settings'>('mocks');
  const [mockDraft, setMockDraft] = useState<MockDraft | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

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
    syncViewToUrl(view, boot.isHosted);
  }, [view, boot.isHosted]);

  const loadAll = useCallback(async () => {
    try {
      const health = await client.health();
      if (!health.ok) throw new Error('Proxy unavailable');
      setIsLoopbackHost(health.isLoopback);

      if (!health.authorized) {
        setConnected(false);
        if (!health.isLoopback && health.security.requireRemoteAuth) {
          setRemotePairOpen(true);
        }
        return;
      }

      setConnected(true);
      const [recRes, mList, hList, sList, cfg] = await Promise.all([
        client.listRecords(undefined, 2000),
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
      setConnected(false);
    }
  }, [client]);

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

    void (async () => {
      try {
        const res = await fetch(`${proxyUrl.replace(/\/$/, '')}/api/events`, {
          headers: client.buildHeaders(),
          signal: controller.signal
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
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
    })();

    return () => {
      controller.abort();
      if (flushTimer !== null) window.clearTimeout(flushTimer);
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

  /**
   * Executes a server write:
   * - On localhost: reading requires no auth; first write triggers ONE Host Passkey
   *   verification (cached in `hostWriteToken` for the session).
   * - On non-loopback remote devices: triggers Client Passkey verification when required.
   */
  const executeWithWritePasskey = useCallback(
    async (actionLabel: string, fn: (writeToken?: string, hostToken?: string) => Promise<void>) => {
      try {
        await fn(undefined, hostWriteToken || undefined);
      } catch (err) {
        if (err instanceof HostPasskeyRequiredError) {
          setPendingWriteRetry({
            mode: 'host-write',
            actionLabel,
            run: async (newHostToken: string) => {
              await fn(undefined, newHostToken);
            }
          });
          return;
        }
        if (err instanceof WritePasskeyRequiredError) {
          setPendingWriteRetry({
            mode: 'remote-write',
            actionLabel,
            run: async (writeToken: string) => {
              await fn(writeToken, undefined);
            }
          });
          return;
        }
        throw err;
      }
    },
    [hostWriteToken]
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

  const filteredRecords = useMemo(
    () => records.filter((r) => matchesViewFilter(r, view)),
    [records, view]
  );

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === '/' && !inEditable) {
        e.preventDefault();
        filterInputRef.current?.focus();
        return;
      }
      if (inEditable || filteredRecords.length === 0) return;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const curIdx = filteredRecords.findIndex((r) => r.id === view.selectedRecordId);
        const next = filteredRecords[Math.min(filteredRecords.length - 1, curIdx + 1)];
        if (next) setView((v) => ({ ...v, selectedRecordId: next.id }));
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = filteredRecords.findIndex((r) => r.id === view.selectedRecordId);
        const prev = filteredRecords[Math.max(0, curIdx <= 0 ? 0 : curIdx - 1)];
        if (prev) setView((v) => ({ ...v, selectedRecordId: prev.id }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredRecords, view.selectedRecordId]);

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

  const handleCreateMockFromRecord = (rec: TrafficRecord) => {
    setMockDraft({
      name: `Mock ${rec.method} ${rec.path}`,
      method: rec.method,
      urlPattern: `${rec.scheme}://${rec.host}${rec.path}${rec.query ? `?${rec.query}` : ''}`,
      action: 'respond',
      status: String(rec.status ?? 200),
      body: rec.responseBody?.content ?? '',
      delayMs: '0',
      forwardTo: '',
      clients: rec.client.id
    });
    setDrawerTab('mocks');
    setDrawerOpen(true);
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
    <TooltipProvider>
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
        {/* Top Toolbar (adapts gracefully down to 320px narrow phone) */}
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-sidebar px-2.5 py-2 sm:px-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t.paneSidebar}
              onClick={() => setTabletSidebarOpen((o) => !o)}
              className="hidden md:inline-flex xl:hidden"
            >
              <PanelLeftIcon />
            </Button>
            <BrandMark />
            <h1 className="text-sm font-semibold tracking-tight">{t.appName}</h1>
            <Badge
              variant={connected ? 'secondary' : 'outline'}
              className={cn(
                'gap-1 text-[11px]',
                connected ? 'text-status-ok' : 'text-status-warn'
              )}
            >
              {connected ? <WifiIcon className="size-3" /> : <WifiOffIcon className="size-3" />}
              <span className="max-sm:hidden">{connected ? t.connected : t.previewMode}</span>
            </Badge>
          </div>

          <div className="relative flex min-w-36 flex-1 items-center">
            <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
            <Input
              ref={filterInputRef}
              value={view.query}
              onChange={(e) => setView((v) => ({ ...v, query: e.target.value }))}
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
              variant="default"
              onClick={() => {
                setMockDraft(null);
                setDrawerTab('mocks');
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

          <div className="ml-auto flex shrink-0 items-center gap-2.5 pl-2">
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Switch
                checked={view.includeArchived}
                onCheckedChange={(checked) => setView((v) => ({ ...v, includeArchived: Boolean(checked) }))}
              />
              <span>{t.showArchived}</span>
            </label>

            {(view.query ||
              view.clients.length > 0 ||
              view.hosts.length > 0 ||
              view.statusClasses.length > 0 ||
              view.methods.length > 0 ||
              view.kinds.length > 0 ||
              view.timeRange) && (
              <Button size="xs" variant="ghost" onClick={() => setView(createEmptyViewState())}>
                {t.clearFilters}
              </Button>
            )}
          </div>
        </div>

        {/* Multi-Form-Factor Workspace (Desktop 3-pane, Duo Dual-Screen Segments, Tablet 2-pane, Phone 1-pane) */}
        <div className="proxybro-workspace relative flex min-h-0 flex-1 overflow-hidden">
          {/* Scope Sidebar */}
          <aside
            className={cn(
              'proxybro-duo-sidebar flex w-56 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3 text-xs',
              'max-md:w-full',
              mobilePane !== 'sidebar' && 'max-md:hidden',
              'md:hidden xl:flex',
              tabletSidebarOpen && 'md:flex md:absolute md:inset-y-0 md:left-0 md:z-20 md:shadow-lg xl:static xl:shadow-none'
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
              <div className="flex items-center justify-between text-sidebar-foreground">
                <span className="flex items-center gap-1.5 font-semibold">
                  <RadioIcon className="size-3 text-primary" />
                  {t.sectionStreams}
                </span>
                <Badge variant="secondary" className="h-5 font-mono text-[11px] tabular-nums">
                  {sidebar.streamCount}
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab('mocks');
                  setDrawerOpen(true);
                }}
                className="flex items-center justify-between rounded-md px-2 py-1 text-left hover:bg-accent"
              >
                <span>{t.sectionMocks}</span>
                <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                  {mocks.length}
                </Badge>
              </button>
              <button
                type="button"
                onClick={() => {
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
                onClick={() => {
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

          {/* Center / Duo-Left Pane: Overview Timeline + Virtualized Traffic Table */}
          <main
            className={cn(
              'proxybro-duo-left flex min-w-0 flex-1 flex-col border-r',
              mobilePane !== 'traffic' && 'max-md:hidden'
            )}
          >
            <TimelineOverview
              records={records}
              {...(view.timeRange ? { timeRange: view.timeRange } : {})}
              {...(visibleTimeSpan ? { visibleTimeSpan } : {})}
              {...(view.selectedRecordId ? { selectedId: view.selectedRecordId } : {})}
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
            />

            <TrafficTable
              records={filteredRecords}
              {...(view.selectedRecordId ? { selectedId: view.selectedRecordId } : {})}
              onVisibleTimeSpanChange={setVisibleTimeSpan}
              onSelect={(rec) => {
                setView((v) => ({ ...v, selectedRecordId: rec.id }));
                setRightPaneTab('inspector');
                setMobilePane('inspector');
              }}
              messages={t}
            />
          </main>

          {/* Surface Duo Physical Hinge Spacer (hidden outside dual-screen devices) */}
          <div className="proxybro-duo-hinge hidden" aria-hidden="true" />

          {/* Right / Duo-Right Pane: Inspector + AI Chat */}
          <div
            className={cn(
              'proxybro-duo-right flex w-[380px] shrink-0 flex-col lg:w-[440px] xl:w-[480px] max-md:w-full',
              mobilePane !== 'inspector' && mobilePane !== 'chat' && 'max-md:hidden'
            )}
          >
            {/* Desktop / Tablet / Duo mode switcher between Inspector & AI Chat */}
            <div className="flex shrink-0 items-center gap-1 border-b bg-sidebar px-2.5 py-1.5 max-md:hidden">
              <Button
                size="xs"
                variant={rightPaneTab === 'inspector' ? 'default' : 'ghost'}
                onClick={() => {
                  setRightPaneTab('inspector');
                  if (mobilePane === 'chat') setMobilePane('inspector');
                }}
              >
                <ActivityIcon data-icon="inline-start" />
                {t.paneInspector}
              </Button>
              <Button
                size="xs"
                variant={rightPaneTab === 'chat' ? 'default' : 'ghost'}
                onClick={() => {
                  setRightPaneTab('chat');
                  if (mobilePane === 'inspector') setMobilePane('chat');
                }}
              >
                <MessageSquareIcon data-icon="inline-start" />
                {t.paneAiChat}
              </Button>
            </div>

            {rightPaneTab === 'inspector' ? (
              <RecordInspector
                {...(selectedRecord ? { record: selectedRecord } : {})}
                messages={t}
                onCreateMockFromRecord={handleCreateMockFromRecord}
                onResend={(rec) => {
                  if (!connected) return;
                  void executeWithWritePasskey(`POST /api/records/${rec.id}/resend`, async (wt) => {
                    const resent = await client.resendRecord(rec.id, undefined, wt);
                    setView((v) => ({ ...v, selectedRecordId: resent.id }));
                  });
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
                  if (!connected) return;
                  void executeWithWritePasskey(`POST /api/streams/${id}/send`, async (wt) => {
                    await client.sendStreamMessage(id, dir, data, wt);
                  });
                }}
                onCloseStream={(id, mode: StreamCloseMode) => {
                  if (!connected) return;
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
            ) : (
              <AiChatPane
                records={records}
                mocks={mocks}
                {...(selectedRecord ? { selectedRecord } : {})}
                connected={connected}
                messages={t}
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
            )}
          </div>
        </div>

        {/* Thumb-Friendly Bottom Tab Bar on Narrow Phones (< 768px) */}
        <nav
          aria-label="Mobile navigation"
          className="hidden shrink-0 grid-cols-4 border-t bg-sidebar px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] max-md:grid"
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
                  if (tab.id === 'chat') setRightPaneTab('chat');
                  if (tab.id === 'inspector') setRightPaneTab('inspector');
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

        {/* Rules, Security & Settings Modal */}
        <RuleDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          initialTab={drawerTab}
          initialMockDraft={mockDraft}
          mocks={mocks}
          headers={headerRules}
          streamRules={streamRules}
          settings={settings}
          sessions={sessions}
          isLoopbackHost={isLoopbackHost}
          proxyUrl={proxyUrl}
          apiKey={apiKey}
          messages={t}
          onCreateMock={async (payload) => {
            if (!connected) return;
            await executeWithWritePasskey('POST /api/mocks', async (wt) => {
              await client.createMock(payload, wt);
              setMocks(await client.listMocks());
            });
          }}
          onToggleMock={async (mock) => {
            if (!connected) {
              setMocks((prev) => prev.map((m) => (m.id === mock.id ? { ...m, enabled: !m.enabled } : m)));
              return;
            }
            await executeWithWritePasskey(`PATCH /api/mocks/${mock.id}`, async (wt) => {
              await client.updateMock(mock.id, { enabled: !mock.enabled }, wt);
              setMocks(await client.listMocks());
            });
          }}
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
            const ensureHostToken = async (action: string) => {
              const ch = await client.requestHostChallenge(action);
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
            };
            try {
              const updated = await client.updateSettings({
                security: { ...settings.security, ...patch }
              });
              setSettings(updated);
            } catch (err) {
              if (err instanceof HostPasskeyRequiredError) {
                const hostToken = await ensureHostToken('update_security_policy');
                const updated = await client.updateSettings(
                  { security: { ...settings.security, ...patch } },
                  undefined,
                  hostToken
                );
                setSettings(updated);
                return;
              }
              if (err instanceof MutualPasskeySecurityChangeRequiredError) {
                if (!clientPasskeyIdentity) {
                  throw new Error('Mutual Passkey pairing is required before requesting remote security changes.');
                }
                const change = await client.startSecurityChange('update_security_policy', patch);
                const proof = await assertExistingPasskey(change.clientChallenge, clientPasskeyIdentity);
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
                const ch = await client.requestHostChallenge(`revoke_session:${sessionId}`);
                const knownIdentity =
                  hostPasskeyIdentity ??
                  (ch.pinnedCredentialId && ch.pinnedPublicKeySpki
                    ? { credentialId: ch.pinnedCredentialId, publicKeySpki: ch.pinnedPublicKeySpki }
                    : null);
                const proof = knownIdentity
                  ? await assertExistingPasskey(ch.challenge, knownIdentity)
                  : await registerAndSignPasskey(ch.challenge, 'proxybro Host').then((r) => {
                      setHostPasskeyIdentity(r.identity);
                      return r.proof;
                    });
                const ver = await client.verifyHostChallenge(ch.challengeId, proof);
                setHostWriteToken(ver.hostWriteToken);
                client.setHostWriteToken(ver.hostWriteToken);
                await client.revokeSession(sessionId, ver.hostWriteToken);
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
          onUpdateConnection={(url, key) => {
            const safe = url.trim() === '' ? '' : sanitizeProxyUrl(url);
            if (safe !== undefined) setProxyUrl(safe);
            setApiKey(key);
            setDrawerOpen(false);
          }}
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

        {/* Remote Client Mutual Passkey Pairing Dialog */}
        <RemotePairingDialog
          open={remotePairOpen}
          onOpenChange={setRemotePairOpen}
          activePairing={remotePairing}
          messages={t}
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

        {/* Per-Write Client Passkey OR Localhost One-Time Host Passkey Prompt */}
        <WritePasskeyPromptDialog
          open={Boolean(pendingWriteRetry)}
          mode={pendingWriteRetry?.mode ?? 'remote-write'}
          actionLabel={pendingWriteRetry?.actionLabel ?? ''}
          messages={t}
          onCancel={() => setPendingWriteRetry(null)}
          onConfirm={async () => {
            if (!pendingWriteRetry) return;
            const retry = pendingWriteRetry;
            if (retry.mode === 'host-write') {
              const ch = await client.requestHostChallenge(retry.actionLabel);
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
              setPendingWriteRetry(null);
              await retry.run(ver.hostWriteToken);
              return;
            }

            if (!clientPasskeyIdentity) {
              throw new Error('Please pair this device with Passkey first.');
            }
            const ch = await client.requestWriteChallenge(retry.actionLabel);
            const proof = await assertExistingPasskey(ch.challenge, clientPasskeyIdentity);
            const ver = await client.verifyWriteChallenge(ch.challengeId, proof);
            setPendingWriteRetry(null);
            await retry.run(ver.writeToken);
          }}
        />
      </div>
    </TooltipProvider>
  );
}
