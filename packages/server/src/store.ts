import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUILTIN_NETWORK_PROFILES,
  DEFAULT_FAILOVER_RELAY,
  DEFAULT_MAX_RECORDS,
  DEFAULT_SECURITY_POLICY,
  type HeaderRule,
  type MockRule,
  type NetworkProfile,
  type PairingRequestView,
  type ProxySettings,
  type SecurityChangeRequestView,
  type StreamRule,
  type TrafficRecord,
  type ViewState
} from '@proxybro/core';

export type ServerEvent =
  | { readonly type: 'record_upsert'; readonly record: TrafficRecord }
  | { readonly type: 'record_delete'; readonly id: string }
  | { readonly type: 'records_bulk_updated' }
  | { readonly type: 'rules_updated' }
  | { readonly type: 'devices_updated' }
  | { readonly type: 'settings_updated'; readonly settings: ProxySettings }
  | { readonly type: 'app_focus_view'; readonly view: Partial<ViewState> }
  | { readonly type: 'pair_request'; readonly pairing: PairingRequestView }
  | { readonly type: 'pair_updated'; readonly pairing: PairingRequestView }
  | { readonly type: 'security_change_request'; readonly change: SecurityChangeRequestView }
  | { readonly type: 'security_change_updated'; readonly change: SecurityChangeRequestView };

interface PersistedRulesFile {
  mocks: MockRule[];
  headers: HeaderRule[];
  streams: StreamRule[];
}

const DEFAULT_NETWORK_PROFILES: NetworkProfile[] = [...BUILTIN_NETWORK_PROFILES];

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, filePath);
}

export class ProxybroStore {
  readonly dataDir: string;
  readonly apiKey: string;
  private readonly maxRecords: number;
  private readonly rulesPath: string;
  private readonly settingsPath: string;
  private readonly recordMap = new Map<string, TrafficRecord>();
  private nextRecordSeq = 1;
  private mocks: MockRule[] = [];
  private headers: HeaderRule[] = [];
  private streams: StreamRule[] = [];
  private settings: ProxySettings;
  private readonly listeners = new Set<(event: ServerEvent) => void>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataDir: string, maxRecords = DEFAULT_MAX_RECORDS) {
    this.dataDir = dataDir;
    this.maxRecords = maxRecords;
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });

    this.rulesPath = join(dataDir, 'rules.json');
    this.settingsPath = join(dataDir, 'config.json');
    this.apiKey = this.loadOrCreateApiKey();
    this.settings = this.loadSettings();
    this.loadRules();
  }

  private loadOrCreateApiKey(): string {
    const keyPath = join(this.dataDir, 'api-key');
    if (existsSync(keyPath)) {
      const existing = readFileSync(keyPath, 'utf8').trim();
      if (existing.length >= 16) return existing;
    }
    const created = randomBytes(24).toString('hex');
    writeFileSync(keyPath, `${created}\n`, { mode: 0o600 });
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      // ignore
    }
    return created;
  }

  private loadSettings(): ProxySettings {
    const defaults: ProxySettings = {
      mocksEnabled: true,
      recordingEnabled: true,
      activeNetworkProfileId: null,
      networkProfiles: DEFAULT_NETWORK_PROFILES,
      upstreamProxies: [],
      failoverRelay: DEFAULT_FAILOVER_RELAY,
      requirePasskeyApproval: true,
      security: DEFAULT_SECURITY_POLICY,
      defaultLocale: 'en'
    };
    if (!existsSync(this.settingsPath)) {
      atomicWriteJson(this.settingsPath, defaults);
      return defaults;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.settingsPath, 'utf8')) as Partial<ProxySettings>;
      const savedProfiles = parsed.networkProfiles ?? [];
      const savedIds = new Set(savedProfiles.map((p) => p.id));
      const mergedProfiles = [
        ...savedProfiles,
        ...defaults.networkProfiles.filter((p) => !savedIds.has(p.id))
      ];
      return {
        ...defaults,
        ...parsed,
        mocksEnabled: parsed.mocksEnabled !== false,
        recordingEnabled: parsed.recordingEnabled !== false,
        networkProfiles: savedProfiles.length > 0 ? mergedProfiles : defaults.networkProfiles,
        upstreamProxies: parsed.upstreamProxies ?? [],
        failoverRelay: parsed.failoverRelay
          ? {
              ...DEFAULT_FAILOVER_RELAY,
              ...parsed.failoverRelay,
              targets: Array.isArray(parsed.failoverRelay.targets) ? parsed.failoverRelay.targets : []
            }
          : DEFAULT_FAILOVER_RELAY,
        security: {
          ...DEFAULT_SECURITY_POLICY,
          ...(parsed.security ?? {})
        }
      };
    } catch {
      return defaults;
    }
  }

  private loadRules(): void {
    if (!existsSync(this.rulesPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.rulesPath, 'utf8')) as Partial<PersistedRulesFile>;
      this.mocks = Array.isArray(parsed.mocks) ? parsed.mocks : [];
      this.headers = Array.isArray(parsed.headers) ? parsed.headers : [];
      this.streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    } catch {
      this.mocks = [];
      this.headers = [];
      this.streams = [];
    }
  }

  private persistRulesNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    atomicWriteJson(this.rulesPath, {
      mocks: this.mocks,
      headers: this.headers,
      streams: this.streams
    });
  }

  private schedulePersistRules(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistRulesNow();
    }, 50);
  }

  flush(): void {
    if (this.saveTimer) this.persistRulesNow();
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: ServerEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  // Records — O(1) lookup, upsert, delete, and oldest-first eviction via Map insertion order
  listRecords(): readonly TrafficRecord[] {
    return [...this.recordMap.values()];
  }

  getRecord(id: string): TrafficRecord | undefined {
    return this.recordMap.get(id);
  }

  upsertRecord(record: TrafficRecord): void {
    const existing = this.recordMap.get(record.id);
    if (!existing && this.recordMap.size >= this.maxRecords) {
      const oldestKey = this.recordMap.keys().next().value;
      if (oldestKey !== undefined) this.recordMap.delete(oldestKey);
    }
    const seq = existing?.seq ?? record.seq ?? this.nextRecordSeq++;
    const numbered: TrafficRecord = record.seq === seq ? record : { ...record, seq };
    this.recordMap.set(numbered.id, numbered);
    this.emit({ type: 'record_upsert', record: numbered });
  }

  setRecordArchived(id: string, archived: boolean): TrafficRecord | null {
    const rec = this.recordMap.get(id);
    if (!rec) return null;
    const updated: TrafficRecord = { ...rec, archived };
    this.upsertRecord(updated);
    return updated;
  }

  archiveRecords(ids?: readonly string[], archived = true): number {
    let count = 0;
    const targetIds = ids ? new Set(ids) : null;
    for (const [id, rec] of this.recordMap) {
      if (targetIds && !targetIds.has(id)) continue;
      if (rec.archived === archived) continue;
      this.recordMap.set(id, { ...rec, archived });
      count += 1;
    }
    if (count > 0) this.emit({ type: 'records_bulk_updated' });
    return count;
  }

  deleteRecord(id: string): boolean {
    if (!this.recordMap.delete(id)) return false;
    this.emit({ type: 'record_delete', id });
    return true;
  }

  deleteArchivedRecords(ids?: readonly string[]): number {
    let deleted = 0;
    const targetIds = ids ? new Set(ids) : null;
    for (const [id, rec] of [...this.recordMap.entries()]) {
      if (!rec.archived) continue;
      if (targetIds && !targetIds.has(id)) continue;
      this.recordMap.delete(id);
      deleted += 1;
    }
    if (deleted > 0) this.emit({ type: 'records_bulk_updated' });
    return deleted;
  }

  // Mocks
  listMocks(): readonly MockRule[] {
    return this.mocks;
  }

  addMock(input: Omit<MockRule, 'id' | 'hitCount' | 'createdAt' | 'updatedAt'>): MockRule {
    const now = Date.now();
    const rule: MockRule = {
      ...input,
      id: `mock-${randomUUID().slice(0, 8)}`,
      hitCount: 0,
      createdAt: now,
      updatedAt: now
    };
    this.mocks.push(rule);
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return rule;
  }

  updateMock(id: string, patch: Partial<Omit<MockRule, 'id' | 'createdAt'>>): MockRule | null {
    const idx = this.mocks.findIndex((m) => m.id === id);
    if (idx < 0) return null;
    const updated: MockRule = {
      ...this.mocks[idx]!,
      ...patch,
      id,
      updatedAt: Date.now()
    };
    this.mocks[idx] = updated;
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return updated;
  }

  deleteMock(id: string): boolean {
    const before = this.mocks.length;
    this.mocks = this.mocks.filter((m) => m.id !== id);
    if (this.mocks.length === before) return false;
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return true;
  }

  incrementMockHit(id: string): void {
    const idx = this.mocks.findIndex((m) => m.id === id);
    if (idx < 0) return;
    const prev = this.mocks[idx]!;
    this.mocks[idx] = { ...prev, hitCount: prev.hitCount + 1, updatedAt: Date.now() };
    this.schedulePersistRules();
    this.emit({ type: 'rules_updated' });
  }

  // Header rules
  listHeaderRules(): readonly HeaderRule[] {
    return this.headers;
  }

  addHeaderRule(input: Omit<HeaderRule, 'id' | 'hitCount' | 'createdAt'>): HeaderRule {
    const rule: HeaderRule = {
      ...input,
      id: `hdr-${randomUUID().slice(0, 8)}`,
      hitCount: 0,
      createdAt: Date.now()
    };
    this.headers.push(rule);
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return rule;
  }

  updateHeaderRule(id: string, patch: Partial<Omit<HeaderRule, 'id' | 'createdAt'>>): HeaderRule | null {
    const idx = this.headers.findIndex((h) => h.id === id);
    if (idx < 0) return null;
    const updated: HeaderRule = { ...this.headers[idx]!, ...patch, id };
    this.headers[idx] = updated;
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return updated;
  }

  deleteHeaderRule(id: string): boolean {
    const before = this.headers.length;
    this.headers = this.headers.filter((h) => h.id !== id);
    if (this.headers.length === before) return false;
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return true;
  }

  incrementHeaderHit(id: string): void {
    const idx = this.headers.findIndex((h) => h.id === id);
    if (idx < 0) return;
    const prev = this.headers[idx]!;
    this.headers[idx] = { ...prev, hitCount: prev.hitCount + 1 };
    this.schedulePersistRules();
  }

  // Stream rules
  listStreamRules(): readonly StreamRule[] {
    return this.streams;
  }

  addStreamRule(input: Omit<StreamRule, 'id' | 'hitCount' | 'createdAt'>): StreamRule {
    const rule: StreamRule = {
      ...input,
      id: `strm-${randomUUID().slice(0, 8)}`,
      hitCount: 0,
      createdAt: Date.now()
    };
    this.streams.push(rule);
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return rule;
  }

  deleteStreamRule(id: string): boolean {
    const before = this.streams.length;
    this.streams = this.streams.filter((s) => s.id !== id);
    if (this.streams.length === before) return false;
    this.persistRulesNow();
    this.emit({ type: 'rules_updated' });
    return true;
  }

  incrementStreamHit(id: string): void {
    const idx = this.streams.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const prev = this.streams[idx]!;
    this.streams[idx] = { ...prev, hitCount: prev.hitCount + 1 };
    this.schedulePersistRules();
  }

  // Settings
  getSettings(): ProxySettings {
    return this.settings;
  }

  updateSettings(patch: Partial<ProxySettings>): ProxySettings {
    this.settings = { ...this.settings, ...patch };
    atomicWriteJson(this.settingsPath, this.settings);
    this.emit({ type: 'settings_updated', settings: this.settings });
    return this.settings;
  }

  getActiveNetworkProfile(): NetworkProfile | null {
    if (!this.settings.activeNetworkProfileId) return null;
    return (
      this.settings.networkProfiles.find((p) => p.id === this.settings.activeNetworkProfileId) ?? null
    );
  }
}
