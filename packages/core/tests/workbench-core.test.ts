import { describe, expect, it } from 'vitest';
import {
  buildEnvVariableMap,
  evaluateApiAssertions,
  evaluateJsonPath,
  extractVariablesFromResponse,
  interpolateTemplate,
  parseCurlCommand,
  toCurlCommand,
  trafficRecordToApiRequest,
  type ApiEnvironment,
  type ApiResponseSnapshot,
  type TrafficRecord
} from '../src/index.js';

describe('@proxybro/core API Workbench helpers', () => {
  it('interpolates {{var}} templates and reports missing variables', () => {
    const env: ApiEnvironment = {
      id: 'env-1',
      name: 'Staging',
      variables: [
        { key: 'baseUrl', value: 'https://staging.example.com', enabled: true },
        { key: 'token', value: 'sec-123', secret: true, enabled: true },
        { key: 'disabledVar', value: 'ignored', enabled: false }
      ],
      createdAt: 1,
      updatedAt: 1
    };
    const vars = buildEnvVariableMap(env);
    const out = interpolateTemplate('{{baseUrl}}/v1/orders?k={{missingKey}}', vars);
    expect(out.rendered).toBe('https://staging.example.com/v1/orders?k={{missingKey}}');
    expect(out.missingVars).toEqual(['missingKey']);
  });

  it('evaluates JSONPath, declarative assertions, and variable extractors without eval', () => {
    const response: ApiResponseSnapshot = {
      status: 201,
      statusText: 'Created',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-request-id': 'req_991'
      },
      body: JSON.stringify({
        ok: true,
        order: { id: 'ord_42', total: 1500 },
        items: [{ sku: 'A1' }, { sku: 'B2' }]
      }),
      byteLength: 82,
      durationMs: 48,
      url: 'https://api.example.com/v1/orders',
      method: 'POST'
    };

    expect(evaluateJsonPath(JSON.parse(response.body), '$.items[1].sku')).toEqual({ found: true, value: 'B2' });
    expect(evaluateJsonPath(JSON.parse(response.body), '$.items.length')).toEqual({ found: true, value: 2 });

    const results = evaluateApiAssertions(
      [
        { id: 'a1', name: 'Status 201', source: 'status', operator: 'eq', expected: '201' },
        { id: 'a2', name: 'Fast response', source: 'latencyMs', operator: 'lte', expected: '200' },
        { id: 'a3', name: 'JSON header', source: 'header', target: 'Content-Type', operator: 'contains', expected: 'json' },
        { id: 'a4', name: 'Order ID format', source: 'jsonPath', target: '$.order.id', operator: 'matches', expected: '^ord_\\d+$' },
        { id: 'a5', name: 'Items array', source: 'jsonPath', target: '$.items', operator: 'type', expected: 'array' },
        { id: 'a6', name: 'Intentional fail', source: 'jsonPath', target: '$.order.total', operator: 'gte', expected: '9999' }
      ],
      response
    );

    expect(results.slice(0, 5).every((r) => r.passed)).toBe(true);
    expect(results[5]?.passed).toBe(false);

    const extracted = extractVariablesFromResponse(
      [
        { id: 'e1', variableKey: 'orderId', source: 'jsonPath', path: '$.order.id' },
        { id: 'e2', variableKey: 'reqId', source: 'header', path: 'x-request-id' }
      ],
      response
    );
    expect(extracted).toEqual({ orderId: 'ord_42', reqId: 'req_991' });
  });

  it('converts captured TrafficRecord and cURL commands cleanly', () => {
    const rec: TrafficRecord = {
      id: 'rec-1',
      kind: 'https',
      method: 'POST',
      url: 'https://api.example.com/v1/login',
      scheme: 'https',
      host: 'api.example.com',
      path: '/v1/login',
      query: '',
      status: 200,
      requestHeaders: {
        host: 'api.example.com',
        'content-length': '22',
        'content-type': 'application/json',
        'x-trace': 'abc'
      },
      responseHeaders: {},
      requestBody: { encoding: 'utf8', content: '{"email":"a@b.test"}', byteLength: 20, truncated: false },
      client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
      timing: { startedAt: 1000, waitingMs: 10, downloadingMs: 5, totalMs: 15 },
      archived: false,
      mutations: []
    };

    const req = trafficRecordToApiRequest(rec, 2000);
    expect(req.method).toBe('POST');
    expect(req.headers).toEqual({ 'content-type': 'application/json', 'x-trace': 'abc' });
    expect(req.body).toBe('{"email":"a@b.test"}');
    expect(req.assertions[0]?.expected).toBe('200');

    const curl = toCurlCommand(req);
    expect(curl).toContain("curl -X POST 'https://api.example.com/v1/login'");
    const parsed = parseCurlCommand(curl, 3000);
    expect(parsed?.method).toBe('POST');
    expect(parsed?.url).toBe('https://api.example.com/v1/login');
    expect(parsed?.headers['x-trace']).toBe('abc');
    expect(parsed?.body).toBe('{"email":"a@b.test"}');
  });
});
