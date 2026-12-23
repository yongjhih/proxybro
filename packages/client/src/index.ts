import {
  DEFAULT_BIND_HOST,
  DEFAULT_PORT,
  encodeViewParams,
  type ApiCollection,
  type ApiCollectionRunResult,
  type ApiEnvVariable,
  type ApiEnvironment,
  type ApiRequestItem,
  type ApiResponseSnapshot,
  type ApiRunItemResult,
  type FailoverRelayConfig,
  type HeaderRule,
  type MockRule,
  type NetworkProfile,
  type PairedSessionView,
  type PairingRequestView,
  type PasskeyProof,
  type ProxySettings,
  type RecipeName,
  type RecipeResult,
  type RegisteredDeviceView,
  type SecurityChangeRequestView,
  type SecurityPolicy,
  type SidebarSummary,
  type StreamCloseRequest,
  type StreamRule,
  type TrafficRecord,
  type ViewState,
  type WorkbenchAiSkillName,
  type WorkbenchAiSkillResult,
  type WorkbenchSnapshot
} from '@proxybro/core';

export interface ProxybroClientOptions {
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly sessionToken?: string;
  readonly hostWriteToken?: string;
}

export interface HealthResponse {
  readonly ok: boolean;
  readonly version: string;
  readonly host: string;
  readonly port: number;
  readonly isLoopback: boolean;
  readonly authorized: boolean;
  readonly hostWriteAuthorized?: boolean;
  readonly hasRegisteredDevices?: boolean;
  readonly authMode: 'loopback' | 'passkey-session' | 'api-key' | 'open' | 'none';
  readonly security: SecurityPolicy;
  readonly recordCount: number;
  readonly activeStreams: number;
  readonly apiKey?: string;
}

export interface RecordsListResponse {
  readonly total: number;
  readonly records: readonly TrafficRecord[];
  readonly sidebar: SidebarSummary;
}

export interface DeviceSummary {
  readonly id: string;
  readonly transport: 'usb-adb' | 'lan';
  readonly ip?: string;
  readonly approval: 'approved' | 'pending' | 'revoked';
  readonly alias?: string;
  readonly lastSeenAt: number;
}

export class WritePasskeyRequiredError extends Error {
  readonly code = 'WRITE_PASSKEY_REQUIRED';
  constructor(message = 'Write operation requires fresh client passkey verification.') {
    super(message);
    this.name = 'WritePasskeyRequiredError';
  }
}

export class HostPasskeyRequiredError extends Error {
  readonly code = 'HOST_PASSKEY_REQUIRED';
  constructor(message = 'Loopback security write requires Host Passkey verification.') {
    super(message);
    this.name = 'HostPasskeyRequiredError';
  }
}

export class MutualPasskeySecurityChangeRequiredError extends Error {
  readonly code = 'MUTUAL_PASSKEY_SECURITY_CHANGE_REQUIRED';
  constructor(message = 'Remote security changes require mutual Host + Client Passkey approval.') {
    super(message);
    this.name = 'MutualPasskeySecurityChangeRequiredError';
  }
}

export class ProxybroClient {
  readonly baseUrl: string;
  private apiKey: string | undefined;
  private sessionToken: string | undefined;
  private writeToken: string | undefined;
  private hostWriteToken: string | undefined;

  constructor(options: ProxybroClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? `http://${DEFAULT_BIND_HOST}:${DEFAULT_PORT}`).replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.sessionToken = options.sessionToken;
    this.hostWriteToken = options.hostWriteToken;
  }

  setApiKey(key: string | undefined): void {
    this.apiKey = key;
  }

  setSessionToken(token: string | undefined): void {
    this.sessionToken = token;
  }

  setWriteToken(token: string | undefined): void {
    this.writeToken = token;
  }

  setHostWriteToken(token: string | undefined): void {
    this.hostWriteToken = token;
  }

  buildHeaders(withJson = false, writeTokenOverride?: string): Record<string, string> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (withJson) headers['content-type'] = 'application/json';
    if (this.apiKey) headers['x-proxybro-key'] = this.apiKey;
    if (this.sessionToken) headers['x-proxybro-session'] = this.sessionToken;
    const wt = writeTokenOverride ?? this.writeToken;
    if (wt) headers['x-proxybro-write-token'] = wt;
    if (this.hostWriteToken) headers['x-proxybro-host-write-token'] = this.hostWriteToken;
    return headers;
  }

  private async request<T>(path: string, init: RequestInit = {}, writeTokenOverride?: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...this.buildHeaders(Boolean(init.body), writeTokenOverride),
        ...(init.headers as Record<string, string> | undefined)
      }
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      if (parsed.error === 'WRITE_PASSKEY_REQUIRED') {
        throw new WritePasskeyRequiredError(
          typeof parsed.reason === 'string' ? parsed.reason : undefined
        );
      }
      if (parsed.error === 'HOST_PASSKEY_REQUIRED') {
        throw new HostPasskeyRequiredError(
          typeof parsed.reason === 'string' ? parsed.reason : undefined
        );
      }
      if (parsed.error === 'MUTUAL_PASSKEY_SECURITY_CHANGE_REQUIRED') {
        throw new MutualPasskeySecurityChangeRequiredError(
          typeof parsed.reason === 'string' ? parsed.reason : undefined
        );
      }
      const msg =
        (typeof parsed.reason === 'string' && parsed.reason) ||
        (typeof parsed.error === 'string' && parsed.error) ||
        `proxybro API error: ${res.status} ${res.statusText}`;
      throw new Error(msg);
    }
    return parsed as T;
  }

  health(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/api/health');
  }

  // 1-step Passkey reconnect for already-registered remote devices
  startReconnect(): Promise<{ ok: true; challengeId: string; challenge: string; expiresAt: number }> {
    return this.request('/api/auth/reconnect/start', { method: 'POST', body: '{}' });
  }

  verifyReconnect(
    challengeId: string,
    proof: PasskeyProof
  ): Promise<{
    ok: true;
    sessionToken: string;
    session: PairedSessionView;
    credentialId: string;
    publicKeySpki: string;
  }> {
    return this.request('/api/auth/reconnect/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, proof })
    });
  }

  async listRegisteredDevices(): Promise<readonly RegisteredDeviceView[]> {
    const res = await this.request<{ devices: RegisteredDeviceView[] }>('/api/auth/registered-devices');
    return res.devices;
  }

  revokeRegisteredDevice(deviceId: string, hostWriteToken?: string): Promise<{ ok: boolean }> {
    return this.request(`/api/auth/registered-devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      ...(hostWriteToken ? { headers: { 'x-proxybro-host-write-token': hostWriteToken } } : {})
    });
  }

  // Mutual passkey pairing & write re-verification
  async startPairing(clientLabel: string): Promise<{ pairing: PairingRequestView; pollSecret: string }> {
    return this.request<{ pairing: PairingRequestView; pollSecret: string }>('/api/auth/pair/start', {
      method: 'POST',
      body: JSON.stringify({ clientLabel })
    });
  }

  async listPendingPairings(): Promise<readonly PairingRequestView[]> {
    const res = await this.request<{ pairings: PairingRequestView[] }>('/api/auth/pair/pending');
    return res.pairings;
  }

  getPairingStatus(
    pairId: string,
    pollSecret: string
  ): Promise<{
    pairing: PairingRequestView;
    sessionToken?: string;
    session?: PairedSessionView;
  }> {
    return this.request(`/api/auth/pair/${encodeURIComponent(pairId)}/status`, {
      headers: { 'x-proxybro-pair-secret': pollSecret }
    });
  }

  hostApprovePairing(pairId: string, approve: boolean, proof?: PasskeyProof): Promise<{ pairing: PairingRequestView }> {
    return this.request(`/api/auth/pair/${encodeURIComponent(pairId)}/host-approve`, {
      method: 'POST',
      body: JSON.stringify({ approve, ...(proof ? { proof } : {}) })
    });
  }

  clientVerifyPairing(
    pairId: string,
    pollSecret: string,
    proof: PasskeyProof
  ): Promise<{ pairing: PairingRequestView; sessionToken?: string }> {
    return this.request(`/api/auth/pair/${encodeURIComponent(pairId)}/client-verify`, {
      method: 'POST',
      headers: { 'x-proxybro-pair-secret': pollSecret },
      body: JSON.stringify({ proof })
    });
  }

  async listSessions(): Promise<readonly PairedSessionView[]> {
    const res = await this.request<{ sessions: PairedSessionView[] }>('/api/auth/sessions');
    return res.sessions;
  }

  revokeSession(sessionId: string, hostWriteToken?: string): Promise<{ ok: boolean }> {
    return this.request(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      ...(hostWriteToken ? { headers: { 'x-proxybro-host-write-token': hostWriteToken } } : {})
    });
  }

  requestHostChallenge(action: string): Promise<{
    ok: true;
    challengeId: string;
    challenge: string;
    pinnedCredentialId?: string;
    pinnedPublicKeySpki?: string;
  }> {
    return this.request('/api/auth/host-challenge', {
      method: 'POST',
      body: JSON.stringify({ action })
    });
  }

  verifyHostChallenge(
    challengeId: string,
    proof: PasskeyProof
  ): Promise<{
    ok: true;
    hostWriteToken: string;
    expiresAt: number;
    credentialId: string;
    publicKeySpki: string;
  }> {
    return this.request('/api/auth/host-verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, proof })
    });
  }

  async startSecurityChange(
    action: string,
    patch: Partial<SecurityPolicy>
  ): Promise<SecurityChangeRequestView> {
    const res = await this.request<{ change: SecurityChangeRequestView }>('/api/auth/security-change/start', {
      method: 'POST',
      body: JSON.stringify({ action, patch })
    });
    return res.change;
  }

  async listPendingSecurityChanges(): Promise<readonly SecurityChangeRequestView[]> {
    const res = await this.request<{ changes: SecurityChangeRequestView[] }>('/api/auth/security-change/pending');
    return res.changes;
  }

  clientVerifySecurityChange(
    changeId: string,
    proof: PasskeyProof
  ): Promise<{ change: SecurityChangeRequestView; applied: boolean }> {
    return this.request(`/api/auth/security-change/${encodeURIComponent(changeId)}/client-verify`, {
      method: 'POST',
      body: JSON.stringify({ proof })
    });
  }

  hostApproveSecurityChange(
    changeId: string,
    approve: boolean,
    proof?: PasskeyProof
  ): Promise<{ change: SecurityChangeRequestView; applied: boolean }> {
    return this.request(`/api/auth/security-change/${encodeURIComponent(changeId)}/host-approve`, {
      method: 'POST',
      body: JSON.stringify({ approve, ...(proof ? { proof } : {}) })
    });
  }

  requestWriteChallenge(action: string): Promise<{
    ok: true;
    challengeId: string;
    challenge: string;
    credentialId: string;
  }> {
    return this.request('/api/auth/write-challenge', {
      method: 'POST',
      body: JSON.stringify({ action })
    });
  }

  verifyWriteChallenge(
    challengeId: string,
    proof: PasskeyProof
  ): Promise<{ ok: true; writeToken: string; expiresAt: number }> {
    return this.request('/api/auth/write-verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, proof })
    });
  }

  listRecords(view?: Partial<ViewState>, limit = 500): Promise<RecordsListResponse> {
    const params = view
      ? encodeViewParams({
          query: view.query ?? '',
          statusClasses: view.statusClasses ?? [],
          methods: view.methods ?? [],
          types: view.types ?? [],
          kinds: view.kinds ?? [],
          hosts: view.hosts ?? [],
          clients: view.clients ?? [],
          ...(view.timeRange ? { timeRange: view.timeRange } : {}),
          includeArchived: view.includeArchived ?? false,
          ...(view.selectedRecordId ? { selectedRecordId: view.selectedRecordId } : {})
        })
      : new URLSearchParams();
    params.set('limit', String(limit));
    return this.request<RecordsListResponse>(`/api/records?${params.toString()}`);
  }

  async getRecord(id: string): Promise<TrafficRecord> {
    const res = await this.request<{ record: TrafficRecord }>(`/api/records/${encodeURIComponent(id)}`);
    return res.record;
  }

  async archiveRecord(id: string, archived = true, writeToken?: string): Promise<TrafficRecord> {
    const res = await this.request<{ record: TrafficRecord }>(
      `/api/records/${encodeURIComponent(id)}/archive`,
      { method: 'POST', body: JSON.stringify({ archived }) },
      writeToken
    );
    return res.record;
  }

  archiveRecords(
    ids?: readonly string[],
    archived = true,
    writeToken?: string
  ): Promise<{ ok: boolean; count: number; archived: boolean }> {
    return this.request<{ ok: boolean; count: number; archived: boolean }>(
      '/api/records/archive',
      { method: 'POST', body: JSON.stringify({ ...(ids ? { ids } : {}), archived }) },
      writeToken
    );
  }

  deleteArchivedRecords(
    ids?: readonly string[],
    writeToken?: string
  ): Promise<{ ok: boolean; deleted: number }> {
    return this.request<{ ok: boolean; deleted: number }>(
      '/api/records/archived',
      { method: 'DELETE', ...(ids ? { body: JSON.stringify({ ids }) } : {}) },
      writeToken
    );
  }

  deleteRecord(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/records/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  async resendRecord(
    id: string,
    overrides?: {
      method?: string;
      url?: string;
      query?: Record<string, string>;
      headers?: Record<string, string | string[]>;
      body?: string;
    },
    writeToken?: string
  ): Promise<TrafficRecord> {
    const res = await this.request<{ record: TrafficRecord }>(
      `/api/records/${encodeURIComponent(id)}/resend`,
      { method: 'POST', body: JSON.stringify(overrides ?? {}) },
      writeToken
    );
    return res.record;
  }

  async listMocks(): Promise<readonly MockRule[]> {
    const res = await this.request<{ mocks: MockRule[] }>('/api/mocks');
    return res.mocks;
  }

  async createMock(input: Record<string, unknown>, writeToken?: string): Promise<MockRule> {
    const res = await this.request<{ mock: MockRule }>(
      '/api/mocks',
      { method: 'POST', body: JSON.stringify(input) },
      writeToken
    );
    return res.mock;
  }

  async updateMock(id: string, patch: Record<string, unknown>, writeToken?: string): Promise<MockRule> {
    const res = await this.request<{ mock: MockRule }>(
      `/api/mocks/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      writeToken
    );
    return res.mock;
  }

  deleteMock(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/mocks/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  async listHeaderRules(): Promise<readonly HeaderRule[]> {
    const res = await this.request<{ headers: HeaderRule[] }>('/api/headers');
    return res.headers;
  }

  async createHeaderRule(input: Record<string, unknown>, writeToken?: string): Promise<HeaderRule> {
    const res = await this.request<{ header: HeaderRule }>(
      '/api/headers',
      { method: 'POST', body: JSON.stringify(input) },
      writeToken
    );
    return res.header;
  }

  deleteHeaderRule(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/headers/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  async listStreamRules(): Promise<readonly StreamRule[]> {
    const res = await this.request<{ rules: StreamRule[] }>('/api/streams/rules');
    return res.rules;
  }

  async createStreamRule(input: Record<string, unknown>, writeToken?: string): Promise<StreamRule> {
    const res = await this.request<{ rule: StreamRule }>(
      '/api/streams/rules',
      { method: 'POST', body: JSON.stringify(input) },
      writeToken
    );
    return res.rule;
  }

  deleteStreamRule(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/streams/rules/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  sendStreamMessage(recordId: string, direction: 'in' | 'out', data: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/streams/${encodeURIComponent(recordId)}/send`,
      { method: 'POST', body: JSON.stringify({ direction, data }) },
      writeToken
    );
  }

  closeStream(
    params: StreamCloseRequest & { id?: string; query?: string },
    writeToken?: string
  ): Promise<{ closedIds: string[] }> {
    return this.request<{ closedIds: string[] }>(
      '/api/streams/close',
      { method: 'POST', body: JSON.stringify(params) },
      writeToken
    );
  }

  async listDevices(): Promise<readonly DeviceSummary[]> {
    const res = await this.request<{ devices: DeviceSummary[] }>('/api/devices');
    return res.devices;
  }

  approveDevice(
    id: string,
    approval: 'approved' | 'pending' | 'revoked',
    alias?: string
  ): Promise<{ device: DeviceSummary }> {
    return this.request<{ device: DeviceSummary }>(`/api/devices/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approval, ...(alias ? { alias } : {}) })
    });
  }

  async getSettings(): Promise<ProxySettings> {
    const res = await this.request<{ settings: ProxySettings }>('/api/settings');
    return res.settings;
  }

  async updateSettings(
    patch: Partial<ProxySettings>,
    writeToken?: string,
    hostWriteToken?: string
  ): Promise<ProxySettings> {
    const res = await this.request<{ settings: ProxySettings }>(
      '/api/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
        ...(hostWriteToken ? { headers: { 'x-proxybro-host-write-token': hostWriteToken } } : {})
      },
      writeToken
    );
    return res.settings;
  }

  async setNetworkProfile(
    profileId: string | null,
    customProfile?: NetworkProfile,
    writeToken?: string
  ): Promise<ProxySettings> {
    if (customProfile) {
      const current = await this.getSettings();
      const filtered = current.networkProfiles.filter((p) => p.id !== customProfile.id);
      return this.updateSettings(
        {
          networkProfiles: [...filtered, customProfile],
          activeNetworkProfileId: customProfile.id
        },
        writeToken
      );
    }
    return this.updateSettings({ activeNetworkProfileId: profileId }, writeToken);
  }

  async updateFailoverRelay(
    failoverRelay: FailoverRelayConfig,
    writeToken?: string
  ): Promise<ProxySettings> {
    return this.updateSettings({ failoverRelay }, writeToken);
  }

  async setMocksEnabled(enabled: boolean, writeToken?: string): Promise<ProxySettings> {
    return this.updateSettings({ mocksEnabled: enabled }, writeToken);
  }

  async setRecordingEnabled(enabled: boolean, writeToken?: string): Promise<ProxySettings> {
    return this.updateSettings({ recordingEnabled: enabled }, writeToken);
  }

  simulateTraffic(rounds = 1, writeToken?: string): Promise<{ ok: true; sent: number; rounds: number; kinds: string[] }> {
    return this.request(
      '/api/sim/traffic',
      { method: 'POST', body: JSON.stringify({ rounds }) },
      writeToken
    );
  }

  recipe(name: RecipeName, limit = 20): Promise<RecipeResult> {
    return this.request<RecipeResult>(`/api/recipes/${name}?limit=${limit}`);
  }

  focusAppView(view: Partial<ViewState>): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('/api/app/focus', {
      method: 'POST',
      body: JSON.stringify(view)
    });
  }

  // === API Workbench (Collections, Environments, Request Runner, Importer & AI Skills) ===

  getWorkbench(): Promise<WorkbenchSnapshot> {
    return this.request<WorkbenchSnapshot>('/api/workbench');
  }

  async upsertCollection(
    input: { readonly id?: string; readonly name: string; readonly description?: string; readonly requests?: readonly ApiRequestItem[] },
    writeToken?: string
  ): Promise<ApiCollection> {
    const res = await this.request<{ collection: ApiCollection }>(
      '/api/workbench/collections',
      { method: 'POST', body: JSON.stringify(input) },
      writeToken
    );
    return res.collection;
  }

  deleteCollection(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/workbench/collections/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  async saveRequestToCollection(
    collectionId: string,
    request: ApiRequestItem,
    writeToken?: string
  ): Promise<ApiCollection> {
    const res = await this.request<{ collection: ApiCollection }>(
      `/api/workbench/collections/${encodeURIComponent(collectionId)}/requests`,
      { method: 'POST', body: JSON.stringify({ request }) },
      writeToken
    );
    return res.collection;
  }

  async deleteRequestFromCollection(
    collectionId: string,
    requestId: string,
    writeToken?: string
  ): Promise<ApiCollection> {
    const res = await this.request<{ collection: ApiCollection }>(
      `/api/workbench/collections/${encodeURIComponent(collectionId)}/requests/${encodeURIComponent(requestId)}`,
      { method: 'DELETE' },
      writeToken
    );
    return res.collection;
  }

  async upsertEnvironment(
    input: { readonly id?: string; readonly name: string; readonly variables: readonly ApiEnvVariable[] },
    writeToken?: string
  ): Promise<ApiEnvironment> {
    const res = await this.request<{ environment: ApiEnvironment }>(
      '/api/workbench/environments',
      { method: 'POST', body: JSON.stringify(input) },
      writeToken
    );
    return res.environment;
  }

  deleteEnvironment(id: string, writeToken?: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(
      `/api/workbench/environments/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      writeToken
    );
  }

  async setActiveEnvironment(environmentId: string | null, writeToken?: string): Promise<string | null> {
    const res = await this.request<{ activeEnvironmentId: string | null }>(
      '/api/workbench/active-environment',
      { method: 'PATCH', body: JSON.stringify({ environmentId }) },
      writeToken
    );
    return res.activeEnvironmentId;
  }

  async sendApiRequest(
    request: ApiRequestItem,
    opts?: { readonly environmentId?: string; readonly viaProxy?: boolean },
    writeToken?: string
  ): Promise<ApiRunItemResult> {
    const res = await this.request<{ result: ApiRunItemResult }>(
      '/api/workbench/send',
      {
        method: 'POST',
        body: JSON.stringify({
          request,
          ...(opts?.environmentId ? { environmentId: opts.environmentId } : {}),
          ...(opts?.viaProxy !== undefined ? { viaProxy: opts.viaProxy } : {})
        })
      },
      writeToken
    );
    return res.result;
  }

  async runCollection(
    collectionId: string,
    opts?: { readonly environmentId?: string; readonly viaProxy?: boolean },
    writeToken?: string
  ): Promise<ApiCollectionRunResult> {
    const res = await this.request<{ result: ApiCollectionRunResult }>(
      `/api/workbench/collections/${encodeURIComponent(collectionId)}/run`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(opts?.environmentId ? { environmentId: opts.environmentId } : {}),
          ...(opts?.viaProxy !== undefined ? { viaProxy: opts.viaProxy } : {})
        })
      },
      writeToken
    );
    return res.result;
  }

  importWorkbench(
    source: string,
    writeToken?: string
  ): Promise<{ format: string; collection: ApiCollection; environment?: ApiEnvironment }> {
    return this.request(
      '/api/workbench/import',
      { method: 'POST', body: JSON.stringify({ source }) },
      writeToken
    );
  }

  async runWorkbenchAiSkill(input: {
    readonly skill: WorkbenchAiSkillName;
    readonly request: ApiRequestItem;
    readonly response?: ApiResponseSnapshot;
    readonly missingVars?: readonly string[];
  }): Promise<WorkbenchAiSkillResult> {
    const res = await this.request<{ result: WorkbenchAiSkillResult }>('/api/workbench/ai/skill', {
      method: 'POST',
      body: JSON.stringify(input)
    });
    return res.result;
  }
}

export * from './connection.js';
export * from './webauthn.js';
export * from './sampleData.js';
