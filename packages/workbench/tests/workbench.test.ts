import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  WorkbenchStore,
  importWorkbenchSource,
  runApiCollection,
  runApiRequest,
  runWorkbenchAiSkill
} from '../src/index.js';

let server: http.Server;
let baseUrl = '';
let tempDir = '';

beforeAll(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'proxybro-wb-'));
  server = http.createServer((req, res) => {
    if (req.url === '/v1/login' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-req-id': 'login_01' });
      res.end(JSON.stringify({ token: 'tok_live_99', user: { id: 'usr_42' } }));
      return;
    }
    if (req.url === '/v1/profile' && req.method === 'GET') {
      const auth = req.headers.authorization;
      if (auth !== 'Bearer tok_live_99') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, id: 'usr_42', items: [{ id: 'ord_100' }] }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (addr && typeof addr === 'object') {
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(tempDir, { recursive: true, force: true });
});

describe('@proxybro/workbench engine', () => {
  it('persists collections & environments atomically and chains extracted variables across a Collection Run', async () => {
    const store = new WorkbenchStore(tempDir);
    const env = store.upsertEnvironment({
      name: 'Local Test',
      variables: [{ key: 'baseUrl', value: baseUrl, enabled: true }]
    });

    const col = store.upsertCollection({
      name: 'Auth Flow',
      requests: [
        {
          id: 'r-login',
          name: 'Login',
          method: 'POST',
          url: '{{baseUrl}}/v1/login',
          headers: { 'content-type': 'application/json' },
          body: '{"email":"qa@example.test"}',
          assertions: [
            { id: 'a1', name: '200 OK', source: 'status', operator: 'eq', expected: '200' },
            { id: 'a2', name: 'Token exists', source: 'jsonPath', target: '$.token', operator: 'exists' }
          ],
          extractors: [
            { id: 'e1', variableKey: 'authToken', source: 'jsonPath', path: '$.token', secret: true }
          ],
          createdAt: 1,
          updatedAt: 1
        },
        {
          id: 'r-profile',
          name: 'Get Profile',
          method: 'GET',
          url: '{{baseUrl}}/v1/profile',
          headers: { authorization: 'Bearer {{authToken}}' },
          assertions: [
            { id: 'a3', name: 'Authorized 200', source: 'status', operator: 'eq', expected: '200' },
            { id: 'a4', name: 'User prefix', source: 'jsonPath', target: '$.id', operator: 'matches', expected: '^usr_' }
          ],
          extractors: [],
          createdAt: 1,
          updatedAt: 1
        }
      ]
    });

    // Reload from disk to confirm persistence
    const reloaded = new WorkbenchStore(tempDir);
    expect(reloaded.listCollections().length).toBe(1);
    expect(reloaded.getActiveEnvironment()?.id).toBe(env.id);

    const run = await runApiCollection(col, { environment: env });
    expect(run.passed).toBe(true);
    expect(run.totalRequests).toBe(2);
    expect(run.passedRequests).toBe(2);
    expect(run.passedAssertions).toBe(4);
    expect(run.items[0]?.extractedVars['authToken']).toBe('tok_live_99');
  });

  it('blocks remote SSRF attempts targeting localhost/loopback targets', async () => {
    const res = await runApiRequest(
      {
        id: 'r-ssrf',
        name: 'Loopback Probe',
        method: 'GET',
        url: `${baseUrl}/v1/profile`,
        headers: {},
        assertions: [],
        extractors: [],
        createdAt: 1,
        updatedAt: 1
      },
      { blockLoopbackTargets: true }
    );
    expect(res.passed).toBe(false);
    expect(res.error).toContain('SSRF guard');
  });

  it('imports Postman v2.1 JSON, OpenAPI 3.0 JSON, and cURL commands', () => {
    const postman = importWorkbenchSource(
      JSON.stringify({
        info: { name: 'Shop API' },
        item: [
          {
            name: 'Orders',
            item: [
              {
                name: 'List Orders',
                request: {
                  method: 'GET',
                  url: { raw: 'https://shop.example.test/v1/orders' },
                  header: [{ key: 'X-Env', value: 'qa' }]
                }
              }
            ]
          }
        ]
      })
    );
    expect(postman.format).toBe('postman-v2.1');
    expect(postman.collection.requests[0]?.folder).toBe('Orders');

    const openapi = importWorkbenchSource(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Payments' },
        servers: [{ url: 'https://pay.example.test' }],
        paths: {
          '/v1/charges/{chargeId}': {
            post: {
              summary: 'Capture charge',
              requestBody: { content: { 'application/json': { example: { amount: 500 } } } }
            }
          }
        }
      })
    );
    expect(openapi.format).toBe('openapi-3');
    expect(openapi.collection.requests[0]?.url).toBe('{{baseUrl}}/v1/charges/{{chargeId}}');
    expect(openapi.suggestedEnvVars[0]?.value).toBe('https://pay.example.test');

    const curl = importWorkbenchSource(`curl -X POST 'https://api.example.test/v1/ping' -H 'X-Mode: fast' -d '{"a":1}'`);
    expect(curl.format).toBe('curl');
    expect(curl.collection.requests[0]?.method).toBe('POST');
  });

  it('runs AI Agent Skills (gen-tests, parameterize, diagnose, to-mock) cleanly', () => {
    const req = {
      id: 'r1',
      name: 'Checkout',
      method: 'POST' as const,
      url: 'https://api.example.test/v1/checkout',
      headers: { Authorization: 'Bearer secret-token-abc' },
      body: '{"cartId":"c1"}',
      assertions: [],
      extractors: [],
      createdAt: 1,
      updatedAt: 1
    };

    const param = runWorkbenchAiSkill({ skill: 'parameterize', request: req });
    expect(param.suggestedRequest?.url).toBe('{{baseUrl}}/v1/checkout');
    expect(param.suggestedRequest?.headers?.['Authorization']).toBe('Bearer {{authToken}}');
    expect(param.suggestedEnvVars?.some((v) => v.key === 'authToken' && v.secret === true)).toBe(true);

    const tests = runWorkbenchAiSkill({
      skill: 'gen-tests',
      request: req,
      response: {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'ord_999', ok: true, items: [{ id: 'it_1' }] }),
        byteLength: 55,
        durationMs: 32,
        url: req.url,
        method: 'POST'
      }
    });
    expect(tests.suggestedAssertions?.some((a) => a.target === '$.orderId' && a.operator === 'matches')).toBe(true);
    expect(tests.suggestedAssertions?.some((a) => a.target === '$.items[0].id')).toBe(true);

    const diag = runWorkbenchAiSkill({
      skill: 'diagnose',
      request: { ...req, headers: {} },
      response: {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        body: '{"error":"unauthorized"}',
        byteLength: 24,
        durationMs: 12,
        url: req.url,
        method: 'POST'
      },
      missingVars: ['baseUrl']
    });
    expect(diag.findings?.length).toBeGreaterThanOrEqual(2);
    expect(diag.suggestedRequest?.headers?.['Authorization']).toBe('Bearer {{authToken}}');
    expect(diag.suggestedRequest?.headers?.['content-type']).toBe('application/json');

    const mock = runWorkbenchAiSkill({ skill: 'to-mock', request: req });
    expect(mock.suggestedMock?.urlPattern).toBe('https://api.example.test/v1/checkout');
  });
});
