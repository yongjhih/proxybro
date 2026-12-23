import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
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

const DEFAULT_NETWORK_PROFILES: NetworkProfile[] = [
  { id: 'slow-3g', name: 'Slow 3G', latencyMs: 400, downloadBps: 50_000, uploadBps: 25_000 },
  { id: 'fast-3g', name: 'Fast 3G', latencyMs: 150, downloadBps: 180_000, uploadBps: 85_000 },
  { id: 'lossy-wifi', name: 'Congested Wi-Fi', latencyMs: 250, downloadBps: 500_000, uploadBps: 250_000 }
];

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(tmp, filePath);
}

export class ProxybroStore {
  readonly dataDir: string;
  readonly apiKey: string;
  private readonly maxRecords: number;
  private readonly rulesPath: string;
  private readonly settingsPath: string;
  private readonly records: TrafficRecord[] = [];
  private readonly recordIndex = new Map<string, number>();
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
      activeNetworkProfileId: null,
      networkProfiles: DEFAULT_NETWORK_PROFILES,
      upstreamProxies: [],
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
      return {
        ...defaults,
        ...parsed,
        networkProfiles: parsed.networkProfiles ?? defaults.networkProfiles,
        upstreamProxies: parsed.upstreamProxies ?? [],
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

  // Records
  listRecords(): readonly TrafficRecord[] {
    return this.records;
  }

  getRecord(id: string): TrafficRecord | undefined {
    const idx = this.recordIndex.get(id);
    return idx !== undefined ? this.records[idx] : undefined;
  }

  upsertRecord(record: TrafficRecord): void {
    const existingIdx = this.recordIndex.get(record.id);
    if (existingIdx !== undefined) {
      this.records[existingIdx] = record;
    } else {
      if (this.records.length >= this.maxRecords) {
        this.records.shift();
        this.rebuildIndex();
      }
      this.recordIndex.set(record.id, this.records.length);
      this.records.push(record);
    }
    this.emit({ type: 'record_upsert', record });
  }

  setRecordArchived(id: string, archived: boolean): TrafficRecord | null {
    const rec = this.getRecord(id);
    if (!rec) return null;
    const updated: TrafficRecord = { ...rec, archived };
    this.upsertRecord(updated);
    return updated;
  }

  deleteRecord(id: string): boolean {
    const idx = this.recordIndex.get(id);
    if (idx === undefined) return false;
    this.records.splice(idx, 1);
    this.rebuildIndex();
    this.emit({ type: 'record_delete', id });
    return true;
  }

  private rebuildIndex(): void {
    this.recordIndex.clear();
    for (let i = 0; i < this.records.length; i++) {
      this.recordIndex.set(this.records[i]!.id, i);
    }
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
