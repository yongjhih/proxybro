import type {
  ApiAssertion,
  ApiEnvVariable,
  ApiRequestItem,
  ApiResponseSnapshot,
  WorkbenchAiSkillName,
  WorkbenchAiSkillResult
} from '@proxybro/core';

export interface RunAiSkillInput {
  readonly skill: WorkbenchAiSkillName;
  readonly request: ApiRequestItem;
  readonly response?: ApiResponseSnapshot;
  readonly missingVars?: readonly string[];
}

function generateAssertionsFromResponse(
  request: ApiRequestItem,
  response?: ApiResponseSnapshot
): WorkbenchAiSkillResult {
  const assertions: ApiAssertion[] = [];
  if (!response) {
    assertions.push(
      {
        id: 'ai-status-200',
        name: 'Status is 200',
        source: 'status',
        operator: 'eq',
        expected: '200',
        enabled: true
      },
      {
        id: 'ai-latency',
        name: 'Latency under 1000ms',
        source: 'latencyMs',
        operator: 'lte',
        expected: '1000',
        enabled: true
      }
    );
    return {
      skill: 'gen-tests',
      summary: `Generated ${assertions.length} baseline assertions for ${request.method} ${request.url}. Send the request once to synthesize response-schema assertions.`,
      suggestedAssertions: assertions
    };
  }

  assertions.push({
    id: `ai-status-${response.status}`,
    name: `Status is ${response.status}`,
    source: 'status',
    operator: 'eq',
    expected: String(response.status),
    enabled: true
  });

  const latencyBudget = Math.max(250, Math.ceil((response.durationMs * 3) / 50) * 50);
  assertions.push({
    id: 'ai-latency-budget',
    name: `Latency <= ${latencyBudget}ms`,
    source: 'latencyMs',
    operator: 'lte',
    expected: String(latencyBudget),
    enabled: true
  });

  const ct = Object.entries(response.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1];
  if (ct?.toLowerCase().includes('json')) {
    assertions.push({
      id: 'ai-ct-json',
      name: 'Content-Type is JSON',
      source: 'header',
      target: 'content-type',
      operator: 'contains',
      expected: 'application/json',
      enabled: true
    });
  }

  try {
    const parsed = JSON.parse(response.body) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed as Record<string, unknown>).slice(0, 6);
      for (const [key, val] of entries) {
        const path = `$.${key}`;
        if (Array.isArray(val)) {
          assertions.push({
            id: `ai-json-${key}-type`,
            name: `${path} is array`,
            source: 'jsonPath',
            target: path,
            operator: 'type',
            expected: 'array',
            enabled: true
          });
          if (val.length > 0 && val[0] && typeof val[0] === 'object' && 'id' in (val[0] as object)) {
            assertions.push({
              id: `ai-json-${key}-first-id`,
              name: `${path}[0].id exists`,
              source: 'jsonPath',
              target: `${path}[0].id`,
              operator: 'exists',
              enabled: true
            });
          }
        } else if (typeof val === 'string') {
          const prefixMatch = /^([a-z]{2,8}_)[A-Za-z0-9-]+$/.exec(val);
          if (prefixMatch?.[1]) {
            assertions.push({
              id: `ai-json-${key}-prefix`,
              name: `${path} matches ${prefixMatch[1]}* format`,
              source: 'jsonPath',
              target: path,
              operator: 'matches',
              expected: `^${prefixMatch[1]}`,
              enabled: true
            });
          } else {
            assertions.push({
              id: `ai-json-${key}-exists`,
              name: `${path} is string`,
              source: 'jsonPath',
              target: path,
              operator: 'type',
              expected: 'string',
              enabled: true
            });
          }
        } else if (typeof val === 'number' || typeof val === 'boolean') {
          assertions.push({
            id: `ai-json-${key}-val`,
            name: `${path} equals ${String(val)}`,
            source: 'jsonPath',
            target: path,
            operator: 'eq',
            expected: String(val),
            enabled: true
          });
        }
      }
    }
  } catch {
    if (response.body.trim().length > 0) {
      assertions.push({
        id: 'ai-body-nonempty',
        name: 'Body is non-empty',
        source: 'bodyContains',
        operator: 'contains',
        expected: response.body.trim().slice(0, 24),
        enabled: true
      });
    }
  }

  return {
    skill: 'gen-tests',
    summary: `Analyzed live ${response.status} response (${response.durationMs}ms) and generated ${assertions.length} context-aware assertions.`,
    suggestedAssertions: assertions
  };
}

function parameterizeRequest(request: ApiRequestItem): WorkbenchAiSkillResult {
  const suggestedEnvVars: ApiEnvVariable[] = [];
  let nextUrl = request.url;
  const nextHeaders: Record<string, string> = { ...request.headers };

  try {
    const parsed = new URL(request.url);
    suggestedEnvVars.push({
      key: 'baseUrl',
      value: parsed.origin,
      enabled: true
    });
    nextUrl = `{{baseUrl}}${parsed.pathname}${parsed.search}`;
  } catch {
    // Already templated with {{baseUrl}}
  }

  for (const [k, v] of Object.entries(request.headers)) {
    const lk = k.toLowerCase();
    if (lk === 'authorization' && /^Bearer\s+\S+/i.test(v) && !v.includes('{{')) {
      const token = v.replace(/^Bearer\s+/i, '').trim();
      suggestedEnvVars.push({ key: 'authToken', value: token, secret: true, enabled: true });
      nextHeaders[k] = 'Bearer {{authToken}}';
    } else if ((lk === 'x-api-key' || lk === 'api-key') && v.trim() && !v.includes('{{')) {
      suggestedEnvVars.push({ key: 'apiKey', value: v.trim(), secret: true, enabled: true });
      nextHeaders[k] = '{{apiKey}}';
    }
  }

  return {
    skill: 'parameterize',
    summary:
      suggestedEnvVars.length > 0
        ? `Extracted ${suggestedEnvVars.length} environment variable(s) (${suggestedEnvVars.map((v) => v.key).join(', ')}) and templated the request.`
        : 'Request is already parameterized — no hardcoded origins or credentials detected.',
    suggestedEnvVars,
    suggestedRequest: {
      url: nextUrl,
      headers: nextHeaders
    }
  };
}

function diagnoseRequest(
  request: ApiRequestItem,
  response?: ApiResponseSnapshot,
  missingVars: readonly string[] = []
): WorkbenchAiSkillResult {
  const findings: string[] = [];
  const nextHeaders: Record<string, string> = { ...request.headers };
  let patched = false;

  if (missingVars.length > 0) {
    findings.push(`Unresolved environment variables: ${missingVars.map((v) => `{{${v}}}`).join(', ')}. Define them in the active Environment.`);
  }

  const hasContentType = Object.keys(request.headers).some((k) => k.toLowerCase() === 'content-type');
  if (request.body && request.body.trim().startsWith('{') && !hasContentType) {
    findings.push('JSON request body is missing `Content-Type: application/json` header.');
    nextHeaders['content-type'] = 'application/json';
    patched = true;
  }

  if (response) {
    if (response.status === 401 || response.status === 403) {
      const hasAuth = Object.keys(request.headers).some((k) => {
        const lk = k.toLowerCase();
        return lk === 'authorization' || lk === 'x-api-key' || lk === 'cookie';
      });
      findings.push(
        hasAuth
          ? `Server returned ${response.status}. Verify that {{authToken}} / credentials have not expired or lack required scope.`
          : `Server returned ${response.status} and no Authorization/API-Key header was sent. Added placeholder Authorization header.`
      );
      if (!hasAuth) {
        nextHeaders['Authorization'] = 'Bearer {{authToken}}';
        patched = true;
      }
    } else if (response.status === 404) {
      findings.push(`404 Not Found for ${response.url}. Double-check {{baseUrl}} and path segments.`);
    } else if (response.status >= 500) {
      findings.push(`Upstream returned ${response.status}. Consider creating a proxybro Mock or checking Failover Relay settings.`);
    } else if (response.status >= 200 && response.status < 300) {
      findings.push(`Request succeeded with ${response.status} in ${response.durationMs}ms.`);
    }
  } else {
    findings.push('No response captured yet. Run the request to collect live diagnostic signals.');
  }

  return {
    skill: 'diagnose',
    summary: findings[0] ?? 'Diagnostic check completed.',
    findings,
    ...(patched ? { suggestedRequest: { headers: nextHeaders } } : {})
  };
}

function synthesizeMockFromRequest(
  request: ApiRequestItem,
  response?: ApiResponseSnapshot
): WorkbenchAiSkillResult {
  let urlPattern = request.url;
  try {
    const u = new URL(response?.url || request.url);
    urlPattern = `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    // Keep templated pattern
  }

  const status = response?.status && response.status >= 100 ? response.status : 200;
  const body = response?.body ?? JSON.stringify({ ok: true, mockedBy: 'proxybro-workbench' }, null, 2);

  return {
    skill: 'to-mock',
    summary: `Synthesized proxybro Mock rule for ${request.method} ${urlPattern} -> HTTP ${status}.`,
    suggestedMock: {
      name: `Mock ${request.name}`,
      method: request.method,
      urlPattern,
      status,
      body,
      headers: { 'content-type': 'application/json; charset=utf-8' }
    }
  };
}

/**
 * Deterministic, context-aware Postman Agent Mode / Postbot-style AI Skills engine.
 * Works offline & over MCP with zero external API keys required.
 */
export function runWorkbenchAiSkill(input: RunAiSkillInput): WorkbenchAiSkillResult {
  switch (input.skill) {
    case 'gen-tests':
      return generateAssertionsFromResponse(input.request, input.response);
    case 'parameterize':
      return parameterizeRequest(input.request);
    case 'diagnose':
      return diagnoseRequest(input.request, input.response, input.missingVars);
    case 'to-mock':
      return synthesizeMockFromRequest(input.request, input.response);
  }
}
