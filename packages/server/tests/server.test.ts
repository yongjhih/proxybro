import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProxybroServer, createDefaultServerConfig } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'proxybro-srv-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@proxybro/server unified port, persistence, auth, and MCP', () => {
  it('multiplexes proxy traffic, REST API, persistent mock hit counts, auth, and /mcp vs /app/mcp', async () => {
    const dir = makeTempDir();
    const server1 = new ProxybroServer({
      ...createDefaultServerConfig(dir),
      port: 0
    });
    const { port } = await server1.start();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. CA cert download (short URLs /ca, /ca.pem, /ca.crt + /api/ca.pem)
      for (const caPath of ['/ca', '/ca.pem', '/ca.crt', '/api/ca.pem']) {
        const caRes = await fetch(`${baseUrl}${caPath}`);
        expect(caRes.status).toBe(200);
        expect(await caRes.text()).toContain('BEGIN CERTIFICATE');
      }

      // 1b. Browser HTML navigation to 127.0.0.1 redirects 302 -> localhost so WebAuthn Passkey RP ID is valid
      const htmlRedirect = await fetch(`${baseUrl}/`, {
        headers: { accept: 'text/html' },
        redirect: 'manual'
      });
      expect(htmlRedirect.status).toBe(302);
      expect(htmlRedirect.headers.get('location')).toBe(`http://localhost:${port}/`);

      // 2. Untrusted cross-origin page requires API key; official hosted App on loopback connects directly
      const untrustedUnauth = await fetch(`${baseUrl}/api/mocks`, {
        headers: { origin: 'https://untrusted.example.test' }
      });
      expect(untrustedUnauth.status).toBe(401);

      const untrustedWithKey = await fetch(`${baseUrl}/api/mocks`, {
        headers: { origin: 'https://untrusted.example.test', 'x-proxybro-key': server1.apiKey }
      });
      expect(untrustedWithKey.status).toBe(200);

      const officialHostedLoopback = await fetch(`${baseUrl}/api/mocks`, {
        headers: { origin: 'https://yongjhih.github.io' }
      });
      expect(officialHostedLoopback.status).toBe(200);

      // 3. No silent widening: empty client scope refused with 400
      const badMock = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          urlPattern: 'http://demo.test/v1/*',
          clientScope: { mode: 'selected', clients: [] }
        })
      });
      expect(badMock.status).toBe(400);

      // 4. Create mock via /mcp (full) and verify /app/mcp refuses write tool
      const appMcpWrite = await fetch(`${baseUrl}/app/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'create_mock', arguments: { urlPattern: 'http://demo.test/a' } }
        })
      });
      const appMcpWriteJson = (await appMcpWrite.json()) as { error?: { code: number } };
      expect(appMcpWriteJson.error?.code).toBe(-32601);

      const fullMcpCreate = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'create_mock',
            arguments: {
              name: 'Demo 200',
              method: 'GET',
              urlPattern: 'http://demo.test/items/*',
              action: 'respond',
              status: 200,
              body: '{"items":["proxybro"]}'
            }
          }
        })
      });
      expect(fullMcpCreate.status).toBe(200);

      // 5. Send proxied HTTP request hitting that mock
      const proxied = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: 'http://demo.test/items/1',
            method: 'GET',
            headers: { host: 'demo.test' }
          },
          (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
          }
        );
        req.on('error', reject);
        req.end();
      });
      expect(proxied.status).toBe(200);
      expect(JSON.parse(proxied.body)).toEqual({ items: ['proxybro'] });

      // 5b. Global Mock List master switch disables all mocks via PATCH /api/settings without mutating individual rules
      const disableMocksRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mocksEnabled: false })
      });
      expect(disableMocksRes.status).toBe(200);
      const disabledCfg = (await disableMocksRes.json()) as { settings: { mocksEnabled: boolean } };
      expect(disabledCfg.settings.mocksEnabled).toBe(false);

      const reenableMocksRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mocksEnabled: true })
      });
      expect(reenableMocksRes.status).toBe(200);

      // 6. Verify /app/mcp read-only recipe & focus_app_view work
      const recipeRpc = await fetch(`${baseUrl}/app/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'recipe', arguments: { name: 'changes' } }
        })
      });
      const recipeJson = (await recipeRpc.json()) as { result: { content: { text: string }[] } };
      expect(recipeJson.result.content[0]?.text).toContain('http://demo.test/items/1');

      // 6b. Built-in traffic simulator generates HTTP 200/404/503, Protobuf, SSE, and WS traffic
      const simRes = await fetch(`${baseUrl}/api/sim/traffic`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rounds: 1 })
      });
      expect(simRes.status).toBe(200);
      const simJson = (await simRes.json()) as { ok: boolean; sent: number };
      expect(simJson.ok).toBe(true);
      expect(simJson.sent).toBe(11);

      const recsRes = await fetch(`${baseUrl}/api/records?limit=50`);
      const recsJson = (await recsRes.json()) as { records: { kind: string; status?: number; path: string }[] };
      expect(recsJson.records.some((r) => r.path === '/v1/checkout' && r.status === 503)).toBe(true);
      expect(recsJson.records.some((r) => r.path === '/v1/proto-event' && r.status === 200)).toBe(true);
      expect(recsJson.records.some((r) => r.kind === 'sse')).toBe(true);
      expect(recsJson.records.some((r) => r.kind === 'ws')).toBe(true);

      // 6c. Deleting an unarchived record is refused; bulk archive -> delete archived works
      const firstId = recsJson.records[0]!.id;
      const badDel = await fetch(`${baseUrl}/api/records/${firstId}`, { method: 'DELETE' });
      expect(badDel.status).toBe(400);

      const bulkArch = await fetch(`${baseUrl}/api/records/archive`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ archived: true })
      });
      expect(bulkArch.status).toBe(200);
      expect(((await bulkArch.json()) as { count: number }).count).toBeGreaterThanOrEqual(8);

      const purgeArch = await fetch(`${baseUrl}/api/records/archived`, { method: 'DELETE' });
      expect(purgeArch.status).toBe(200);
      expect(((await purgeArch.json()) as { deleted: number }).deleted).toBeGreaterThanOrEqual(8);
    } finally {
      await server1.stop();
    }

    // 7. Restart server on same dataDir and verify mock + hitCount survived restart!
    const server2 = new ProxybroServer({
      ...createDefaultServerConfig(dir),
      port: 0
    });
    const { port: port2 } = await server2.start();
    try {
      const mocksRes = await fetch(`http://127.0.0.1:${port2}/api/mocks`);
      const mocksJson = (await mocksRes.json()) as { mocks: { hitCount: number; name: string }[] };
      expect(mocksJson.mocks).toHaveLength(1);
      expect(mocksJson.mocks[0]?.name).toBe('Demo 200');
      expect(mocksJson.mocks[0]?.hitCount).toBe(1);
    } finally {
      await server2.stop();
    }
  });
});
