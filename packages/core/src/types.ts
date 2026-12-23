export type TrafficKind = 'http' | 'https' | 'ws' | 'sse';

export type ClientKind = 'local' | 'lan' | 'usb';

export const SUPPORTED_LOCALES = ['zh-TW', 'en', 'ja', 'ko'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_MAX_RECORDS = 50_000;
export const DEFAULT_MAX_BODY_BYTES = 10 * 1024 * 1024;
export const DEFAULT_PORT = 8888;
export const DEFAULT_BIND_HOST = '127.0.0.1';

export interface ClientRef {
  readonly id: string;
  readonly kind: ClientKind;
  readonly label: string;
}

export type ClientScope =
  | { readonly mode: 'all' }
  | { readonly mode: 'selected'; readonly clients: readonly string[] };

export interface RecordMutation {
  readonly ruleId: string;
  readonly ruleName?: string;
  readonly kind: 'mock' | 'forward' | 'header' | 'stream_rule' | 'stream_close';
  readonly summary: string;
  readonly details?: Record<string, string | number | boolean>;
}

export interface TrafficTiming {
  readonly startedAt: number;
  readonly waitingMs: number;
  readonly downloadingMs: number;
  readonly totalMs: number;
}

export interface BodySnapshot {
  readonly encoding: 'utf8' | 'base64';
  readonly content: string;
  readonly byteLength: number;
  readonly truncated: boolean;
  readonly contentType?: string;
  readonly contentEncoding?: string;
}

export interface StreamFrame {
  readonly id: string;
  readonly timestamp: number;
  readonly direction: 'in' | 'out';
  readonly opcode: 'text' | 'binary' | 'sse' | 'close' | 'ping' | 'pong';
  readonly data: string;
  readonly event?: string;
  readonly mutations?: readonly RecordMutation[];
}

export interface TrafficRecord {
  readonly id: string;
  readonly kind: TrafficKind;
  readonly method: string;
  readonly url: string;
  readonly scheme: string;
  readonly host: string;
  readonly path: string;
  readonly query: string;
  readonly status?: number;
  readonly statusMessage?: string;
  readonly contentType?: string;
  readonly requestHeaders: Record<string, string | string[]>;
  readonly responseHeaders: Record<string, string | string[]>;
  readonly requestBody?: BodySnapshot;
  readonly responseBody?: BodySnapshot;
  readonly frames?: readonly StreamFrame[];
  readonly streamState?: 'open' | 'closed';
  readonly client: ClientRef;
  readonly timing: TrafficTiming;
  readonly archived: boolean;
  readonly error?: string;
  readonly mutations: readonly RecordMutation[];
}

export interface MockRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly method: string; // e.g. 'GET', 'POST', 'ALL', '*'
  readonly urlPattern: string;
  readonly clientScope: ClientScope;
  readonly action: 'respond' | 'block' | 'forward';
  readonly status?: number;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly delayMs?: number;
  readonly bandwidthBps?: number;
  readonly forwardTo?: string;
  readonly hitCount: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface HeaderRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly order: number;
  readonly urlPattern: string;
  readonly clientScope: ClientScope;
  readonly operation: 'put' | 'remove';
  readonly headerName: string;
  readonly headerValue?: string;
  readonly hitCount: number;
  readonly createdAt: number;
}

export interface StreamRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly urlPattern: string;
  readonly clientScope: ClientScope;
  readonly direction: 'in' | 'out' | 'both';
  readonly match: string;
  readonly action: 'replace' | 'drop' | 'delay' | 'reply';
  readonly replacement?: string;
  readonly replyPayload?: string;
  readonly delayMs?: number;
  readonly hitCount: number;
  readonly createdAt: number;
}

export type StreamCloseMode = 'tcp_reset' | 'ws_close';

export interface StreamCloseRequest {
  readonly mode: StreamCloseMode;
  readonly code?: number;
  readonly reason?: string;
}

export interface NetworkProfile {
  readonly id: string;
  readonly name: string;
  readonly latencyMs: number;
  readonly downloadBps?: number;
  readonly uploadBps?: number;
}

export interface UpstreamProxyRule {
  readonly id: string;
  readonly hostPattern: string;
  readonly proxyUrl: string;
  readonly mode: 'always' | 'fallback';
  readonly enabled: boolean;
}

export interface SecurityPolicy {
  readonly requireRemoteAuth: boolean;
  readonly requireMutualPasskey: boolean;
  readonly requireWritePasskey: boolean;
  readonly requireHostPasskeyForSecurityWrites: boolean;
  readonly allowRemoteSecurityViaMutualPasskey: boolean;
  readonly writePasskeyGraceSeconds: number;
  readonly sessionTtlMinutes: number;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  requireRemoteAuth: true,
  requireMutualPasskey: true,
  requireWritePasskey: true,
  requireHostPasskeyForSecurityWrites: true,
  allowRemoteSecurityViaMutualPasskey: true,
  writePasskeyGraceSeconds: 0,
  sessionTtlMinutes: 60
};

export interface SecurityChangeRequestView {
  readonly changeId: string;
  readonly verificationCode: string;
  readonly clientLabel: string;
  readonly clientIp: string;
  readonly action: string;
  readonly patch: Partial<SecurityPolicy>;
  readonly hostChallenge: string;
  readonly clientChallenge: string;
  readonly hostApproved: boolean;
  readonly clientVerified: boolean;
  readonly status: 'pending' | 'applied' | 'rejected' | 'expired';
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface PasskeyProof {
  readonly credentialId: string;
  readonly publicKeySpki?: string; // base64url SPKI DER for P-256 WebAuthn verification
  readonly authenticatorData: string; // base64url
  readonly clientDataJSON: string; // base64url
  readonly signature: string; // base64url DER ECDSA signature
}

export interface PairingRequestView {
  readonly pairId: string;
  readonly verificationCode: string;
  readonly clientLabel: string;
  readonly clientIp: string;
  readonly hostChallenge: string;
  readonly clientChallenge: string;
  readonly hostApproved: boolean;
  readonly clientVerified: boolean;
  readonly status: 'pending' | 'paired' | 'rejected' | 'expired';
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface PairedSessionView {
  readonly id: string;
  readonly clientLabel: string;
  readonly clientIp: string;
  readonly credentialId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly lastWriteAuthAt?: number;
}

export interface ProxySettings {
  readonly activeNetworkProfileId: string | null;
  readonly networkProfiles: readonly NetworkProfile[];
  readonly upstreamProxies: readonly UpstreamProxyRule[];
  readonly requirePasskeyApproval: boolean;
  readonly security: SecurityPolicy;
  readonly defaultLocale: Locale;
}

export type StatusClass = '2xx' | '3xx' | '4xx' | '5xx' | 'err';
export type ContentCategory = 'json' | 'html' | 'js' | 'css' | 'image' | 'protobuf' | 'stream' | 'other';

export interface ViewState {
  readonly query: string;
  readonly statusClasses: readonly StatusClass[];
  readonly methods: readonly string[];
  readonly types: readonly ContentCategory[];
  readonly kinds: readonly TrafficKind[];
  readonly hosts: readonly string[];
  readonly clients: readonly string[];
  readonly timeRange?: readonly [number, number];
  readonly includeArchived: boolean;
  readonly selectedRecordId?: string;
}

export type RecipeName = 'failures' | 'slowest' | 'endpoints' | 'mocks' | 'changes';

export interface RecipeResult {
  readonly recipe: RecipeName;
  readonly summary: string;
  readonly table: string;
  readonly rowCount: number;
}

export function resolveLocale(input?: string | readonly string[]): Locale {
  const tags = Array.isArray(input) ? input : typeof input === 'string' ? [input] : [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase().replace(/_/g, '-');
    if (tag.startsWith('zh')) return 'zh-TW';
    if (tag.startsWith('ja')) return 'ja';
    if (tag.startsWith('ko')) return 'ko';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}
