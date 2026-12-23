import type { TrafficRecord } from './types.js';

export type ApiHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | (string & {});

export interface ApiEnvVariable {
  readonly key: string;
  readonly value: string;
  readonly secret?: boolean;
  readonly enabled?: boolean;
}

export interface ApiEnvironment {
  readonly id: string;
  readonly name: string;
  readonly variables: readonly ApiEnvVariable[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type ApiAssertionSource = 'status' | 'latencyMs' | 'header' | 'jsonPath' | 'bodyContains';
export type ApiAssertionOperator = 'eq' | 'neq' | 'contains' | 'exists' | 'type' | 'matches' | 'gte' | 'lte';

export interface ApiAssertion {
  readonly id: string;
  readonly name: string;
  readonly source: ApiAssertionSource;
  /** Header name (for `header`) or dot/bracket path such as `$.items[0].id` (for `jsonPath`). */
  readonly target?: string;
  readonly operator: ApiAssertionOperator;
  readonly expected?: string;
  readonly enabled?: boolean;
}

export interface ApiVarExtractor {
  readonly id: string;
  readonly variableKey: string;
  readonly source: 'jsonPath' | 'header';
  readonly path: string;
  readonly secret?: boolean;
}

export interface ApiRequestItem {
  readonly id: string;
  readonly name: string;
  readonly folder?: string;
  readonly description?: string;
  readonly method: ApiHttpMethod;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly assertions: readonly ApiAssertion[];
  readonly extractors: readonly ApiVarExtractor[];
  readonly sourceRecordId?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ApiCollection {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly requests: readonly ApiRequestItem[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ApiAssertionResult {
  readonly assertionId: string;
  readonly name: string;
  readonly passed: boolean;
  readonly actual?: string;
  readonly expected?: string;
  readonly message?: string;
}

export interface ApiResponseSnapshot {
  readonly status: number;
  readonly statusText: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly byteLength: number;
  readonly durationMs: number;
  readonly url: string;
  readonly method: ApiHttpMethod;
  readonly error?: string;
}

export interface ApiRunItemResult {
  readonly requestId: string;
  readonly requestName: string;
  readonly method: ApiHttpMethod;
  readonly resolvedUrl: string;
  readonly missingVars: readonly string[];
  readonly response?: ApiResponseSnapshot;
  readonly assertions: readonly ApiAssertionResult[];
  readonly extractedVars: Readonly<Record<string, string>>;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly error?: string;
}

export interface ApiCollectionRunResult {
  readonly collectionId: string;
  readonly collectionName: string;
  readonly environmentId?: string;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly totalRequests: number;
  readonly passedRequests: number;
  readonly failedRequests: number;
  readonly totalAssertions: number;
  readonly passedAssertions: number;
  readonly passed: boolean;
  readonly items: readonly ApiRunItemResult[];
}

export type WorkbenchAiSkillName = 'gen-tests' | 'parameterize' | 'diagnose' | 'to-mock';

export interface WorkbenchAiSkillResult {
  readonly skill: WorkbenchAiSkillName;
  readonly summary: string;
  readonly suggestedAssertions?: readonly ApiAssertion[];
  readonly suggestedRequest?: Partial<ApiRequestItem>;
  readonly suggestedEnvVars?: readonly ApiEnvVariable[];
  readonly suggestedMock?: {
    readonly name: string;
    readonly method: ApiHttpMethod;
    readonly urlPattern: string;
    readonly status: number;
    readonly body: string;
    readonly headers?: Readonly<Record<string, string>>;
  };
  readonly findings?: readonly string[];
}

export interface WorkbenchSnapshot {
  readonly collections: readonly ApiCollection[];
  readonly environments: readonly ApiEnvironment[];
  readonly activeEnvironmentId: string | null;
}

const TEMPLATE_VAR_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

export function buildEnvVariableMap(
  env?: ApiEnvironment | null,
  overrides?: Readonly<Record<string, string>>
): Record<string, string> {
  const out: Record<string, string> = {};
  if (env) {
    for (const v of env.variables) {
      if (v.enabled !== false && v.key.trim()) {
        out[v.key.trim()] = v.value;
      }
    }
  }
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (k.trim()) out[k.trim()] = v;
    }
  }
  return out;
}

export function interpolateTemplate(
  input: string,
  vars: Readonly<Record<string, string>>
): { readonly rendered: string; readonly missingVars: readonly string[] } {
  const missing = new Set<string>();
  const rendered = input.replace(TEMPLATE_VAR_RE, (full, key: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key] ?? '';
    }
    missing.add(key);
    return full;
  });
  return { rendered, missingVars: [...missing] };
}

/**
 * Lightweight, zero-eval JSONPath evaluator supporting dot and index segments:
 * e.g. `$.data.user.id`, `$.items[0].name`, `$.items.length`.
 */
export function evaluateJsonPath(data: unknown, rawPath: string): { readonly found: boolean; readonly value: unknown } {
  const trimmed = rawPath.trim().replace(/^\$\.?/, '');
  if (!trimmed) return { found: true, value: data };

  const tokens: string[] = [];
  const tokenRe = /([^.[\]]+)|\[(\d+|'[^']*'|"[^"]*")]/g;
  for (const m of trimmed.matchAll(tokenRe)) {
    const raw = m[1] ?? m[2];
    if (raw === undefined) continue;
    tokens.push(raw.replace(/^['"]|['"]$/g, ''));
  }

  let cursor: unknown = data;
  for (const token of tokens) {
    if (cursor === null || cursor === undefined) {
      return { found: false, value: undefined };
    }
    if (Array.isArray(cursor)) {
      if (token === 'length') {
        cursor = cursor.length;
        continue;
      }
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return { found: false, value: undefined };
      }
      cursor = cursor[idx];
      continue;
    }
    if (typeof cursor === 'object') {
      const rec = cursor as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(rec, token)) {
        return { found: false, value: undefined };
      }
      cursor = rec[token];
      continue;
    }
    return { found: false, value: undefined };
  }

  return { found: true, value: cursor };
}

function getHeaderCaseInsensitive(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  const target = name.trim().toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function compareOperator(
  found: boolean,
  actual: unknown,
  operator: ApiAssertionOperator,
  expected?: string
): { readonly passed: boolean; readonly actualStr: string; readonly message?: string } {
  const actualStr =
    !found
      ? '<missing>'
      : typeof actual === 'string'
        ? actual
        : actual === undefined
          ? 'undefined'
          : JSON.stringify(actual);
  const exp = expected ?? '';

  switch (operator) {
    case 'exists':
      return {
        passed: found && actual !== undefined && actual !== null,
        actualStr,
        ...(!found ? { message: 'Expected value to exist' } : {})
      };
    case 'type': {
      const actualType = Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual;
      const passed = found && actualType === exp.toLowerCase();
      return {
        passed,
        actualStr: actualType,
        ...(!passed ? { message: `Expected type "${exp}", got "${actualType}"` } : {})
      };
    }
    case 'eq': {
      const passed = found && (actualStr === exp || String(actual) === exp);
      return {
        passed,
        actualStr,
        ...(!passed ? { message: `Expected "${exp}", got "${actualStr}"` } : {})
      };
    }
    case 'neq': {
      const passed = found && actualStr !== exp && String(actual) !== exp;
      return {
        passed,
        actualStr,
        ...(!passed ? { message: `Expected value not to equal "${exp}"` } : {})
      };
    }
    case 'contains': {
      const passed = found && actualStr.toLowerCase().includes(exp.toLowerCase());
      return {
        passed,
        actualStr,
        ...(!passed ? { message: `Expected "${actualStr}" to contain "${exp}"` } : {})
      };
    }
    case 'matches': {
      try {
        const re = new RegExp(exp);
        const passed = found && re.test(actualStr);
        return {
          passed,
          actualStr,
          ...(!passed ? { message: `Expected "${actualStr}" to match /${exp}/` } : {})
        };
      } catch {
        return { passed: false, actualStr, message: `Invalid regex "${exp}"` };
      }
    }
    case 'gte':
    case 'lte': {
      const aNum = Number(actual);
      const eNum = Number(exp);
      if (!found || !Number.isFinite(aNum) || !Number.isFinite(eNum)) {
        return { passed: false, actualStr, message: `Expected numeric comparison (${operator} ${exp})` };
      }
      const passed = operator === 'gte' ? aNum >= eNum : aNum <= eNum;
      return {
        passed,
        actualStr: String(aNum),
        ...(!passed ? { message: `Expected ${aNum} ${operator === 'gte' ? '>=' : '<='} ${eNum}` } : {})
      };
    }
  }
}

export function evaluateApiAssertions(
  assertions: readonly ApiAssertion[],
  response: ApiResponseSnapshot
): readonly ApiAssertionResult[] {
  let parsedJson: { readonly ok: boolean; readonly data: unknown } | null = null;
  const getJson = () => {
    if (parsedJson) return parsedJson;
    try {
      parsedJson = { ok: true, data: JSON.parse(response.body) };
    } catch {
      parsedJson = { ok: false, data: undefined };
    }
    return parsedJson;
  };

  const results: ApiAssertionResult[] = [];
  for (const a of assertions) {
    if (a.enabled === false) continue;

    if (a.source === 'status') {
      const cmp = compareOperator(true, response.status, a.operator, a.expected);
      results.push({
        assertionId: a.id,
        name: a.name,
        passed: cmp.passed,
        actual: cmp.actualStr,
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(cmp.message ? { message: cmp.message } : {})
      });
      continue;
    }

    if (a.source === 'latencyMs') {
      const cmp = compareOperator(true, response.durationMs, a.operator, a.expected);
      results.push({
        assertionId: a.id,
        name: a.name,
        passed: cmp.passed,
        actual: `${response.durationMs}ms`,
        ...(a.expected !== undefined ? { expected: `${a.expected}ms` } : {}),
        ...(cmp.message ? { message: cmp.message } : {})
      });
      continue;
    }

    if (a.source === 'header') {
      const val = a.target ? getHeaderCaseInsensitive(response.headers, a.target) : undefined;
      const cmp = compareOperator(val !== undefined, val, a.operator, a.expected);
      results.push({
        assertionId: a.id,
        name: a.name,
        passed: cmp.passed,
        actual: cmp.actualStr,
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(cmp.message ? { message: cmp.message } : {})
      });
      continue;
    }

    if (a.source === 'bodyContains') {
      const cmp = compareOperator(true, response.body, a.operator === 'eq' ? 'contains' : a.operator, a.expected);
      results.push({
        assertionId: a.id,
        name: a.name,
        passed: cmp.passed,
        actual: response.body.slice(0, 120),
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(cmp.message ? { message: cmp.message } : {})
      });
      continue;
    }

    if (a.source === 'jsonPath') {
      const json = getJson();
      if (!json.ok) {
        results.push({
          assertionId: a.id,
          name: a.name,
          passed: false,
          actual: '<non-json>',
          ...(a.expected !== undefined ? { expected: a.expected } : {}),
          message: 'Response body is not valid JSON'
        });
        continue;
      }
      const res = evaluateJsonPath(json.data, a.target ?? '$');
      const cmp = compareOperator(res.found, res.value, a.operator, a.expected);
      results.push({
        assertionId: a.id,
        name: a.name,
        passed: cmp.passed,
        actual: cmp.actualStr,
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(cmp.message ? { message: cmp.message } : {})
      });
    }
  }
  return results;
}

export function extractVariablesFromResponse(
  extractors: readonly ApiVarExtractor[],
  response: ApiResponseSnapshot
): Record<string, string> {
  const out: Record<string, string> = {};
  if (extractors.length === 0) return out;

  let jsonData: unknown;
  let jsonTried = false;
  let jsonOk = false;

  for (const ex of extractors) {
    const key = ex.variableKey.trim();
    if (!key) continue;
    if (ex.source === 'header') {
      const val = getHeaderCaseInsensitive(response.headers, ex.path);
      if (val !== undefined) out[key] = val;
      continue;
    }
    if (!jsonTried) {
      jsonTried = true;
      try {
        jsonData = JSON.parse(response.body);
        jsonOk = true;
      } catch {
        jsonOk = false;
      }
    }
    if (jsonOk) {
      const res = evaluateJsonPath(jsonData, ex.path);
      if (res.found && res.value !== undefined && res.value !== null) {
        out[key] = typeof res.value === 'string' ? res.value : JSON.stringify(res.value);
      }
    }
  }
  return out;
}

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade'
]);

export function trafficRecordToApiRequest(record: TrafficRecord, now = Date.now()): ApiRequestItem {
  const headers: Record<string, string> = {};
  for (const [k, rawVal] of Object.entries(record.requestHeaders)) {
    if (HOP_BY_HOP_HEADERS.has(k.toLowerCase())) continue;
    headers[k] = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
  }

  let body: string | undefined;
  if (record.requestBody) {
    body = record.requestBody.content;
  }

  const expectedStatus = record.status && record.status >= 100 && record.status < 600 ? record.status : 200;
  return {
    id: `req-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: `${record.method} ${record.path}`,
    folder: record.host,
    method: record.method,
    url: record.url,
    headers,
    ...(body !== undefined ? { body } : {}),
    assertions: [
      {
        id: 'assert-status',
        name: `Status is ${expectedStatus}`,
        source: 'status',
        operator: 'eq',
        expected: String(expectedStatus),
        enabled: true
      }
    ],
    extractors: [],
    sourceRecordId: record.id,
    createdAt: now,
    updatedAt: now
  };
}

function tokenizeShellArgs(input: string): string[] {
  const normalized = input.replace(/\\\r?\n/g, ' ').trim();
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escape = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

const VALID_METHODS = new Set<string>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

export function parseCurlCommand(raw: string, now = Date.now()): ApiRequestItem | null {
  const tokens = tokenizeShellArgs(raw);
  if (tokens.length === 0) return null;
  const startIdx = tokens[0]?.toLowerCase() === 'curl' ? 1 : 0;

  let method: ApiHttpMethod | null = null;
  let url = '';
  const headers: Record<string, string> = {};
  const bodyParts: string[] = [];

  for (let i = startIdx; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if ((tok === '-X' || tok === '--request') && i + 1 < tokens.length) {
      const m = tokens[++i]!.toUpperCase();
      if (VALID_METHODS.has(m)) method = m as ApiHttpMethod;
      continue;
    }
    if ((tok === '-H' || tok === '--header') && i + 1 < tokens.length) {
      const line = tokens[++i]!;
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k) headers[k] = v;
      }
      continue;
    }
    if ((tok === '-d' || tok === '--data' || tok === '--data-raw' || tok === '--data-binary') && i + 1 < tokens.length) {
      bodyParts.push(tokens[++i]!);
      continue;
    }
    if ((tok === '--url') && i + 1 < tokens.length) {
      url = tokens[++i]!;
      continue;
    }
    if (!tok.startsWith('-') && /^https?:\/\//i.test(tok)) {
      url = tok;
    } else if (!tok.startsWith('-') && !url && tok.includes('{{')) {
      url = tok;
    }
  }

  if (!url) return null;
  const body = bodyParts.length > 0 ? bodyParts.join('&') : undefined;
  const resolvedMethod: ApiHttpMethod = method ?? (body !== undefined ? 'POST' : 'GET');
  let name = `${resolvedMethod} ${url}`;
  try {
    const parsed = new URL(url);
    name = `${resolvedMethod} ${parsed.pathname || '/'}`;
  } catch {
    // URL may contain {{var}} template
  }

  return {
    id: `req-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    method: resolvedMethod,
    url,
    headers,
    ...(body !== undefined ? { body } : {}),
    assertions: [
      {
        id: 'assert-status',
        name: 'Status is 200',
        source: 'status',
        operator: 'eq',
        expected: '200',
        enabled: true
      }
    ],
    extractors: [],
    createdAt: now,
    updatedAt: now
  };
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function toCurlCommand(
  request: Pick<ApiRequestItem, 'method' | 'url' | 'headers' | 'body'>,
  vars?: Readonly<Record<string, string>>
): string {
  const url = vars ? interpolateTemplate(request.url, vars).rendered : request.url;
  const parts: string[] = ['curl', '-X', request.method, shellSingleQuote(url)];
  for (const [k, rawVal] of Object.entries(request.headers)) {
    const val = vars ? interpolateTemplate(rawVal, vars).rendered : rawVal;
    parts.push('-H', shellSingleQuote(`${k}: ${val}`));
  }
  if (request.body && request.body.length > 0) {
    const body = vars ? interpolateTemplate(request.body, vars).rendered : request.body;
    parts.push('--data-raw', shellSingleQuote(body));
  }
  return parts.join(' ');
}
