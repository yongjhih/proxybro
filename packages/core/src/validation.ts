import type {
  ClientScope,
  FailoverRelayConfig,
  HeaderRule,
  MockRule,
  RelayServerTarget,
  StreamRule
} from './types.js';

export interface ValidationFailure {
  readonly ok: false;
  readonly code:
    | 'EMPTY_CLIENT_SCOPE'
    | 'INVALID_CLIENT_ID'
    | 'UNKNOWN_SCOPE_MODE'
    | 'UNKNOWN_FIELDS'
    | 'INVALID_RULE_FIELD';
  readonly reason: string;
}

export interface ValidationSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

export function rejectUnknownFields(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>
): ValidationFailure | null {
  const unknown = Object.keys(obj).filter((k) => !allowed.has(k));
  if (unknown.length > 0) {
    return {
      ok: false,
      code: 'UNKNOWN_FIELDS',
      reason: `Unsupported field(s): ${unknown.join(', ')}. Unknown fields are refused rather than silently dropped.`
    };
  }
  return null;
}

/**
 * Enforces proxybro's no-silent-widening invariant:
 * a selected client scope with an empty list or blank client ID is refused,
 * never silently coerced to `{ mode: 'all' }`.
 */
export function validateClientScope(scope: ClientScope): ValidationResult<ClientScope> {
  if (!scope || typeof scope !== 'object') {
    return {
      ok: false,
      code: 'UNKNOWN_SCOPE_MODE',
      reason: 'Client scope must be an object with mode "all" or "selected".'
    };
  }
  if (scope.mode === 'all') {
    const extra = rejectUnknownFields(scope as unknown as Record<string, unknown>, new Set(['mode']));
    if (extra) return extra;
    return { ok: true, value: { mode: 'all' } };
  }
  if (scope.mode !== 'selected') {
    return {
      ok: false,
      code: 'UNKNOWN_SCOPE_MODE',
      reason: 'Client scope mode must be "all" or "selected".'
    };
  }
  const extra = rejectUnknownFields(
    scope as unknown as Record<string, unknown>,
    new Set(['mode', 'clients'])
  );
  if (extra) return extra;

  if (!Array.isArray(scope.clients) || scope.clients.length === 0) {
    return {
      ok: false,
      code: 'EMPTY_CLIENT_SCOPE',
      reason: 'Selected client scope must contain at least one client; empty lists are refused to prevent silent widening.'
    };
  }
  const normalized: string[] = [];
  for (const client of scope.clients) {
    const trimmed = typeof client === 'string' ? client.trim() : '';
    if (trimmed.length === 0) {
      return {
        ok: false,
        code: 'INVALID_CLIENT_ID',
        reason: 'Client identifier cannot be empty or whitespace.'
      };
    }
    if (!normalized.includes(trimmed)) {
      normalized.push(trimmed);
    }
  }
  return { ok: true, value: { mode: 'selected', clients: normalized } };
}

export function clientMatchesScope(clientId: string, scope: ClientScope): boolean {
  if (scope.mode === 'all') return true;
  return scope.clients.includes(clientId);
}

const MOCK_ALLOWED_FIELDS = new Set([
  'id',
  'name',
  'enabled',
  'method',
  'urlPattern',
  'clientScope',
  'action',
  'status',
  'headers',
  'body',
  'delayMs',
  'bandwidthBps',
  'forwardTo',
  'hitCount',
  'createdAt',
  'updatedAt'
]);

export function validateMockRuleInput(
  input: Record<string, unknown>
): ValidationResult<Omit<MockRule, 'id' | 'hitCount' | 'createdAt' | 'updatedAt'>> {
  const extra = rejectUnknownFields(input, MOCK_ALLOWED_FIELDS);
  if (extra) return extra;

  const urlPattern = typeof input.urlPattern === 'string' ? input.urlPattern.trim() : '';
  if (!urlPattern) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'urlPattern is required.' };
  }
  const method = typeof input.method === 'string' && input.method.trim() ? input.method.trim().toUpperCase() : 'ALL';
  const action = input.action === 'block' || input.action === 'forward' ? input.action : 'respond';
  if (input.action !== undefined && input.action !== 'respond' && input.action !== 'block' && input.action !== 'forward') {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'action must be "respond", "block", or "forward".' };
  }
  if (action === 'forward') {
    const forwardTo = typeof input.forwardTo === 'string' ? input.forwardTo.trim() : '';
    if (!forwardTo) {
      return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'forwardTo is required when action is "forward".' };
    }
  }
  const scopeResult = validateClientScope(
    (input.clientScope ?? { mode: 'all' }) as ClientScope
  );
  if (!scopeResult.ok) return scopeResult;

  const status = typeof input.status === 'number' ? input.status : 200;
  if (action === 'respond' && (!Number.isInteger(status) || status < 100 || status > 599)) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'status must be an HTTP status code between 100 and 599.' };
  }

  const delayMs = typeof input.delayMs === 'number' ? input.delayMs : undefined;
  if (delayMs !== undefined && (delayMs < 0 || !Number.isFinite(delayMs))) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'delayMs must be a non-negative finite number.' };
  }

  const bandwidthBps = typeof input.bandwidthBps === 'number' ? input.bandwidthBps : undefined;
  if (bandwidthBps !== undefined && (bandwidthBps <= 0 || !Number.isFinite(bandwidthBps))) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'bandwidthBps must be a positive finite number.' };
  }

  const headers: Record<string, string> | undefined =
    input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)
      ? Object.fromEntries(
          Object.entries(input.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)])
        )
      : undefined;

  return {
    ok: true,
    value: {
      name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : `${method} ${urlPattern}`,
      enabled: input.enabled !== false,
      method,
      urlPattern,
      clientScope: scopeResult.value,
      action,
      ...(action === 'respond' ? { status } : {}),
      ...(headers ? { headers } : {}),
      ...(typeof input.body === 'string' ? { body: input.body } : {}),
      ...(delayMs !== undefined ? { delayMs } : {}),
      ...(bandwidthBps !== undefined ? { bandwidthBps } : {}),
      ...(typeof input.forwardTo === 'string' && input.forwardTo.trim()
        ? { forwardTo: input.forwardTo.trim() }
        : {})
    }
  };
}

const HEADER_ALLOWED_FIELDS = new Set([
  'id',
  'name',
  'enabled',
  'order',
  'urlPattern',
  'clientScope',
  'operation',
  'headerName',
  'headerValue',
  'hitCount',
  'createdAt'
]);

export function validateHeaderRuleInput(
  input: Record<string, unknown>
): ValidationResult<Omit<HeaderRule, 'id' | 'hitCount' | 'createdAt'>> {
  const extra = rejectUnknownFields(input, HEADER_ALLOWED_FIELDS);
  if (extra) return extra;

  const urlPattern = typeof input.urlPattern === 'string' ? input.urlPattern.trim() : '';
  if (!urlPattern) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'urlPattern is required.' };
  }
  const operation = input.operation;
  if (operation !== 'put' && operation !== 'remove') {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'operation must be "put" or "remove".' };
  }
  const headerName = typeof input.headerName === 'string' ? input.headerName.trim() : '';
  if (!headerName) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'headerName is required.' };
  }
  if (operation === 'put' && typeof input.headerValue !== 'string') {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'headerValue is required when operation is "put".' };
  }
  const scopeResult = validateClientScope(
    (input.clientScope ?? { mode: 'all' }) as ClientScope
  );
  if (!scopeResult.ok) return scopeResult;

  return {
    ok: true,
    value: {
      name:
        typeof input.name === 'string' && input.name.trim()
          ? input.name.trim()
          : `${operation} ${headerName}`,
      enabled: input.enabled !== false,
      order: typeof input.order === 'number' && Number.isFinite(input.order) ? input.order : 0,
      urlPattern,
      clientScope: scopeResult.value,
      operation,
      headerName,
      ...(operation === 'put' ? { headerValue: input.headerValue as string } : {})
    }
  };
}

const STREAM_ALLOWED_FIELDS = new Set([
  'id',
  'name',
  'enabled',
  'urlPattern',
  'clientScope',
  'direction',
  'match',
  'action',
  'replacement',
  'replyPayload',
  'delayMs',
  'hitCount',
  'createdAt'
]);

export function validateStreamRuleInput(
  input: Record<string, unknown>
): ValidationResult<Omit<StreamRule, 'id' | 'hitCount' | 'createdAt'>> {
  const extra = rejectUnknownFields(input, STREAM_ALLOWED_FIELDS);
  if (extra) return extra;

  const urlPattern = typeof input.urlPattern === 'string' ? input.urlPattern.trim() : '';
  if (!urlPattern) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'urlPattern is required.' };
  }
  const action = input.action;
  if (action !== 'replace' && action !== 'drop' && action !== 'delay' && action !== 'reply') {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'action must be "replace", "drop", "delay", or "reply".' };
  }
  const direction = input.direction ?? 'both';
  if (direction !== 'in' && direction !== 'out' && direction !== 'both') {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'direction must be "in", "out", or "both".' };
  }
  const scopeResult = validateClientScope(
    (input.clientScope ?? { mode: 'all' }) as ClientScope
  );
  if (!scopeResult.ok) return scopeResult;

  const delayMs = input.delayMs;
  if (delayMs !== undefined && (typeof delayMs !== 'number' || delayMs < 0 || !Number.isFinite(delayMs))) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'delayMs must be a non-negative finite number.' };
  }

  return {
    ok: true,
    value: {
      name:
        typeof input.name === 'string' && input.name.trim()
          ? input.name.trim()
          : `${action} ${urlPattern}`,
      enabled: input.enabled !== false,
      urlPattern,
      clientScope: scopeResult.value,
      direction,
      match: typeof input.match === 'string' ? input.match : '',
      action,
      ...(typeof input.replacement === 'string' ? { replacement: input.replacement } : {}),
      ...(typeof input.replyPayload === 'string' ? { replyPayload: input.replyPayload } : {}),
      ...(typeof delayMs === 'number' ? { delayMs } : {})
    }
  };
}

const FAILOVER_RELAY_ALLOWED_FIELDS = new Set(['enabled', 'onNetworkError', 'on5xx', 'targets']);
const RELAY_TARGET_ALLOWED_FIELDS = new Set(['id', 'name', 'url', 'enabled']);

export function validateFailoverRelayInput(raw: unknown): ValidationResult<FailoverRelayConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'failoverRelay must be an object.' };
  }
  const input = raw as Record<string, unknown>;
  const extra = rejectUnknownFields(input, FAILOVER_RELAY_ALLOWED_FIELDS);
  if (extra) return extra;

  const enabled = Boolean(input.enabled);
  const onNetworkError = input.onNetworkError !== false;
  const on5xx = input.on5xx === true;
  if (!Array.isArray(input.targets)) {
    return { ok: false, code: 'INVALID_RULE_FIELD', reason: 'failoverRelay.targets must be an array.' };
  }

  const targets: RelayServerTarget[] = [];
  for (let i = 0; i < input.targets.length; i += 1) {
    const item = input.targets[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, code: 'INVALID_RULE_FIELD', reason: `failoverRelay.targets[${i}] must be an object.` };
    }
    const obj = item as Record<string, unknown>;
    const tExtra = rejectUnknownFields(obj, RELAY_TARGET_ALLOWED_FIELDS);
    if (tExtra) return tExtra;

    const rawUrl = typeof obj.url === 'string' ? obj.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, code: 'INVALID_RULE_FIELD', reason: `Invalid relay target URL: "${rawUrl}"` };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, code: 'INVALID_RULE_FIELD', reason: `Relay target URL must use http:// or https://: "${rawUrl}"` };
    }
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `relay-${i + 1}`;
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : parsed.host;
    targets.push({
      id,
      name,
      url: parsed.origin,
      enabled: obj.enabled !== false
    });
  }

  return {
    ok: true,
    value: {
      enabled,
      onNetworkError,
      on5xx,
      targets
    }
  };
}
