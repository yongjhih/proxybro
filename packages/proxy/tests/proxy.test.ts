import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { HeaderRule, MockRule, TrafficRecord } from '@proxybro/core';
import {
  CertificateAuthority,
  ProxyEngine,
  WsFrameDecoder,
  createBodySnapshot,
  encodeWsCloseFrame,
  encodeWsFrame,
  isBlockedRemoteTarget
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'proxybro-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('CertificateAuthority', () => {
  it('generates a valid self-signed Root CA and verifies dynamically minted leaf certificates', () => {
    const dir = makeTempDir();
    const ca = new CertificateAuthority(dir);
    const rootCert = new X509Certificate(ca.getRootCertPem());
    expect(rootCert.ca).toBe(true);
    expect(rootCert.subject).toContain('proxybro Root CA');

    const leaf = ca.getCertForHost('api.example.test');
    const leafCert = new X509Certificate(leaf.certPem);
    expect(leafCert.ca).toBe(false);
    expect(leafCert.checkHost('api.example.test')).toBe('api.example.test');
    expect(leafCert.verify(rootCert.publicKey)).toBe(true);
  });
});

describe('security & decoding', () => {
  it('blocks remote clients from targeting host-local addresses but allows loopback clients', async () => {
    expect(await isBlockedRemoteTarget('192.168.1.50', '127.0.0.1')).toBe(true);
    expect(await isBlockedRemoteTarget('192.168.1.50', 'localhost')).toBe(true);
    expect(await isBlockedRemoteTarget('192.168.1.50', '::1')).toBe(true);
    expect(await isBlockedRemoteTarget('127.0.0.1', '127.0.0.1')).toBe(false);
  });

  it('decompresses gzip and brotli payloads and enforces body cap truncation', () => {
    const json = '{"hello":"proxybro"}';
    const gz = zlib.gzipSync(Buffer.from(json));
    const snapGz = createBodySnapshot(gz, { contentType: 'application/json', contentEncoding: 'gzip' });
    expect(snapGz.encoding).toBe('utf8');
    expect(snapGz.content).toBe(json);

    const br = zlib.brotliCompressSync(Buffer.from(json));
    const snapBr = createBodySnapshot(br, { contentType: 'application/json', contentEncoding: 'br' });
    expect(snapBr.content).toBe(json);

    const truncated = createBodySnapshot(Buffer.from('0123456789abcdef'), {
      contentType: 'text/plain',
      maxBytes: 6
    });
    expect(truncated.truncated).toBe(true);
    expect(truncated.content).toBe('012345');
  });

  it('roundtrips masked/unmasked WebSocket frames and close frames', () => {
    const decoder = new WsFrameDecoder();
    const wire = encodeWsFrame({ opcode: 1, payload: Buffer.from('ping-msg'), masked: true });
    const frames = decoder.push(wire);
    expect(frames).toHaveLength(1);
    expect(frames[0]?.payload.toString('utf8')).toBe('ping-msg');

    const closeWire = encodeWsCloseFrame(1012, 'Restart', false);
    const closeFrames = decoder.push(closeWire);
    expect(closeFrames).toHaveLength(1);
    expect(closeFrames[0]?.opcode).toBe(8);
    expect(closeFrames[0]?.payload.readUInt16BE(0)).toBe(1012);
    expect(closeFrames[0]?.payload.subarray(2).toString('utf8')).toBe('Restart');
  });
});

describe('ProxyEngine end-to-end HTTP, rules, forwardTo, and HTTPS MITM', () => {
  it('handles pass-through, mocks, forwardTo, scheme-aware headers, and resend', async () => {
    const dir = makeTempDir();
    const records: TrafficRecord[] = [];
    const mockHits = new Map<string, number>();

    // Upstream target server
    const upstream = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          path: req.url,
          envHeader: req.headers['x-env'] ?? null,
          removedHeader: req.headers['x-drop-me'] ?? null
        })
      );
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const upAddr = upstream.address() as net.AddressInfo;

    const mocks: MockRule[] = [
      {
        id: 'mock-1',
        name: 'Mock items',
        enabled: true,
        method: 'GET',
        urlPattern: `http://127.0.0.1:${upAddr.port}/mocked`,
        clientScope: { mode: 'all' },
        action: 'respond',
        status: 201,
        body: '{"mocked":true}',
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1
      },
      {
        id: 'fwd-1',
        name: 'Forward v1 to v2',
        enabled: true,
        method: 'GET',
        urlPattern: `http://127.0.0.1:${upAddr.port}/v1/**`,
        clientScope: { mode: 'all' },
        action: 'forward',
        forwardTo: `http://127.0.0.1:${upAddr.port}/v2/`,
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1
      }
    ];

    const headerRules: HeaderRule[] = [
      {
        id: 'hdr-http',
        name: 'Add x-env',
        enabled: true,
        order: 1,
        urlPattern: `http://127.0.0.1:${upAddr.port}/**`,
        clientScope: { mode: 'all' },
        operation: 'put',
        headerName: 'x-env',
        headerValue: 'content-qa',
        hitCount: 0,
        createdAt: 1
      },
      {
        id: 'hdr-https-only',
        name: 'HTTPS only must not touch HTTP',
        enabled: true,
        order: 2,
        urlPattern: `https://127.0.0.1:${upAddr.port}/**`,
        clientScope: { mode: 'all' },
        operation: 'put',
        headerName: 'x-env',
        headerValue: 'WRONG-HTTPS-LEAK',
        hitCount: 0,
        createdAt: 1
      },
      {
        id: 'hdr-rm',
        name: 'Remove x-drop-me',
        enabled: true,
        order: 3,
        urlPattern: `http://127.0.0.1:${upAddr.port}/**`,
        clientScope: { mode: 'all' },
        operation: 'remove',
        headerName: 'x-drop-me',
        hitCount: 0,
        createdAt: 1
      }
    ];

    const engine = new ProxyEngine(
      { bindHost: '127.0.0.1', port: 0, dataDir: dir, blockRemoteLocalhost: true },
      {
        getMocks: () => mocks,
        getHeaderRules: () => headerRules,
        getStreamRules: () => [],
        getActiveNetworkProfile: () => null,
        getUpstreamProxies: () => [],
        onMockHit: (id) => mockHits.set(id, (mockHits.get(id) ?? 0) + 1),
        onHeaderRuleHit: () => {},
        onStreamRuleHit: () => {},
        onRecordCreated: (rec) => records.push(rec),
        onRecordUpdated: (rec) => {
          const idx = records.findIndex((r) => r.id === rec.id);
          if (idx >= 0) records[idx] = rec;
        }
      }
    );

    const proxyServer = http.createServer((req, res) => {
      void engine.handleProxyRequest(req, res, { scheme: 'http' });
    });
    proxyServer.on('connect', (req, sock, head) => {
      void engine.handleConnect(req, sock as net.Socket, head);
    });
    await new Promise<void>((r) => proxyServer.listen(0, '127.0.0.1', r));
    const proxyAddr = proxyServer.address() as net.AddressInfo;

    const sendProxied = (path: string, extraHeaders: Record<string, string> = {}) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: proxyAddr.port,
            path: `http://127.0.0.1:${upAddr.port}${path}`,
            method: 'GET',
            headers: { host: `127.0.0.1:${upAddr.port}`, ...extraHeaders }
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
          }
        );
        req.on('error', reject);
        req.end();
      });

    // 1. Mock hit
    const rMock = await sendProxied('/mocked');
    expect(rMock.status).toBe(201);
    expect(JSON.parse(rMock.body)).toEqual({ mocked: true });
    expect(mockHits.get('mock-1')).toBe(1);

    // 2. ForwardTo + scheme-aware headers
    const rFwd = await sendProxied('/v1/orders?page=2', { 'x-drop-me': 'gone' });
    expect(rFwd.status).toBe(200);
    expect(JSON.parse(rFwd.body)).toEqual({
      path: '/v2/orders?page=2',
      envHeader: 'content-qa',
      removedHeader: null
    });

    const fwdRecord = records.find((r) => r.path === '/v1/orders');
    expect(fwdRecord?.mutations.some((m) => m.kind === 'forward')).toBe(true);
    expect(fwdRecord?.mutations.some((m) => m.kind === 'header' && m.summary.includes('x-env'))).toBe(true);

    // 3. Resend preserves original client attribution
    const original = makeClientTaggedRecord(fwdRecord!);
    const resent = await engine.resendRequest(original);
    expect(resent.client.id).toBe('lan:10.0.0.77');
    expect(resent.status).toBe(200);

    // 4. HTTPS CONNECT MITM decryption with generated Root CA
    const mitmResult = await new Promise<string>((resolve, reject) => {
      const conn = net.connect(proxyAddr.port, '127.0.0.1', () => {
        conn.write('CONNECT secure.mock.test:443 HTTP/1.1\r\nHost: secure.mock.test:443\r\n\r\n');
      });
      mocks.push({
        id: 'mock-https',
        name: 'HTTPS Mock',
        enabled: true,
        method: 'GET',
        urlPattern: 'https://secure.mock.test/hello',
        clientScope: { mode: 'all' },
        action: 'respond',
        status: 200,
        body: '{"tls":"decrypted"}',
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1
      });

      conn.once('data', (chunk) => {
        expect(chunk.toString('utf8')).toContain('200 Connection Established');
        const tlsConn = tls.connect({
          socket: conn,
          servername: 'secure.mock.test',
          ca: [engine.ca.getRootCertPem()]
        });
        tlsConn.once('secureConnect', () => {
          tlsConn.write('GET /hello HTTP/1.1\r\nHost: secure.mock.test\r\nConnection: close\r\n\r\n');
        });
        let raw = '';
        tlsConn.on('data', (d) => (raw += d.toString('utf8')));
        tlsConn.on('end', () => resolve(raw));
        tlsConn.on('error', reject);
      });
      conn.on('error', reject);
    });
    expect(mitmResult).toContain('{"tls":"decrypted"}');

    proxyServer.close();
    upstream.close();
  });

  it('enforces slow network profiles (latency + throttle mutation) and offline mode', async () => {
    const dir = makeTempDir();
    const records: TrafficRecord[] = [];
    let activeProfile: {
      id: string;
      name: string;
      latencyMs: number;
      downloadBps?: number;
      uploadBps?: number;
      offline?: boolean;
    } | null = {
      id: 'test-slow',
      name: 'Test Slow 3G',
      latencyMs: 65,
      downloadBps: 50_000,
      uploadBps: 25_000
    };

    const mocks: MockRule[] = [
      {
        id: 'mock-slow',
        name: 'Slow Target',
        enabled: true,
        method: 'GET',
        urlPattern: 'http://slow.example.test/data',
        clientScope: { mode: 'all' },
        action: 'respond',
        status: 200,
        body: 'x'.repeat(512),
        hitCount: 0,
        createdAt: 1,
        updatedAt: 1
      }
    ];

    const engine = new ProxyEngine(
      { bindHost: '127.0.0.1', port: 0, dataDir: dir, blockRemoteLocalhost: true },
      {
        getMocks: () => mocks,
        getHeaderRules: () => [],
        getStreamRules: () => [],
        getActiveNetworkProfile: () => activeProfile,
        getUpstreamProxies: () => [],
        onMockHit: () => {},
        onHeaderRuleHit: () => {},
        onStreamRuleHit: () => {},
        onRecordCreated: (rec) => records.push(rec),
        onRecordUpdated: (rec) => {
          const idx = records.findIndex((r) => r.id === rec.id);
          if (idx >= 0) records[idx] = rec;
        }
      }
    );

    const proxyServer = http.createServer((req, res) => {
      void engine.handleProxyRequest(req, res, { scheme: 'http' });
    });
    await new Promise<void>((r) => proxyServer.listen(0, '127.0.0.1', r));
    const proxyAddr = proxyServer.address() as net.AddressInfo;

    try {
      const t0 = Date.now();
      const slowRes = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: proxyAddr.port,
            path: 'http://slow.example.test/data',
            method: 'GET',
            headers: { host: 'slow.example.test' }
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
          }
        );
        req.on('error', reject);
        req.end();
      });
      const elapsed = Date.now() - t0;
      expect(slowRes.status).toBe(200);
      expect(elapsed).toBeGreaterThanOrEqual(55);
      expect(records[0]?.mutations.some((m) => m.kind === 'throttle' && m.summary.includes('Test Slow 3G'))).toBe(
        true
      );

      // Offline profile drops the connection and stamps an offline error + throttle mutation
      activeProfile = { id: 'offline', name: 'Offline', latencyMs: 0, offline: true };
      const offlineErr = await new Promise<Error | null>((resolve) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: proxyAddr.port,
            path: 'http://slow.example.test/data',
            method: 'GET',
            headers: { host: 'slow.example.test' }
          },
          () => resolve(null)
        );
        req.on('error', (err) => resolve(err));
        req.end();
      });
      expect(offlineErr).not.toBeNull();
      const offlineRec = records[records.length - 1];
      expect(offlineRec?.error).toContain('Offline');
      expect(offlineRec?.mutations.some((m) => m.kind === 'throttle' && m.summary.includes('offline'))).toBe(true);
    } finally {
      proxyServer.close();
    }
  });

  it('automatically relays failed upstream requests (network error and 5xx) to peer proxy server when failoverRelay is enabled', async () => {
    const dir = makeTempDir();
    const records: TrafficRecord[] = [];
    let relayHits = 0;
    let lastHopHeader = '';

    // Peer backup proxy server that rescues failed requests
    const peerProxy = http.createServer((req, res) => {
      relayHits += 1;
      lastHopHeader = String(req.headers['x-proxybro-relay-hop'] ?? '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ relayed: true, url: req.url, hop: lastHopHeader }));
    });
    await new Promise<void>((r) => peerProxy.listen(0, '127.0.0.1', r));
    const peerAddr = peerProxy.address() as AddressInfo;

    // Failing upstream that returns HTTP 503
    const flakyUpstream = http.createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream_503' }));
    });
    await new Promise<void>((r) => flakyUpstream.listen(0, '127.0.0.1', r));
    const flakyAddr = flakyUpstream.address() as AddressInfo;

    // Grab and immediately close a dead port to deterministically trigger ECONNREFUSED
    const deadServer = http.createServer();
    await new Promise<void>((r) => deadServer.listen(0, '127.0.0.1', r));
    const deadPort = (deadServer.address() as AddressInfo).port;
    await new Promise<void>((r) => deadServer.close(() => r()));

    let failoverConfig = {
      enabled: true,
      onNetworkError: true,
      on5xx: true,
      targets: [
        {
          id: 'peer-1',
          name: 'Backup Peer Proxy',
          url: `http://127.0.0.1:${peerAddr.port}`,
          enabled: true
        }
      ]
    };

    const proxyServer = http.createServer();
    await new Promise<void>((r) => proxyServer.listen(0, '127.0.0.1', r));
    const proxyAddr = proxyServer.address() as AddressInfo;

    const engine = new ProxyEngine(
      { bindHost: '127.0.0.1', port: proxyAddr.port, dataDir: dir, blockRemoteLocalhost: false },
      {
        getMocks: () => [],
        getHeaderRules: () => [],
        getStreamRules: () => [],
        getActiveNetworkProfile: () => null,
        getUpstreamProxies: () => [],
        getFailoverRelay: () => failoverConfig,
        onMockHit: () => {},
        onHeaderRuleHit: () => {},
        onStreamRuleHit: () => {},
        onRecordCreated: (r) => records.push(r),
        onRecordUpdated: (r) => {
          const idx = records.findIndex((x) => x.id === r.id);
          if (idx >= 0) records[idx] = r;
        }
      }
    );
    proxyServer.on('request', (req, res) => void engine.handleProxyRequest(req, res, { scheme: 'http' }));

    const sendThroughPrimary = (targetUrl: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const u = new URL(targetUrl);
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: proxyAddr.port,
            path: targetUrl,
            method: 'GET',
            headers: { host: u.host }
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
          }
        );
        req.on('error', reject);
        req.end();
      });

    try {
      // 1. Network error (ECONNREFUSED on dead port) -> relayed to Backup Peer Proxy!
      const netRes = await sendThroughPrimary(`http://127.0.0.1:${deadPort}/orders`);
      expect(netRes.status).toBe(200);
      expect(JSON.parse(netRes.body)).toMatchObject({ relayed: true, hop: '1' });
      expect(records[0]?.mutations.some((m) => m.kind === 'forward' && m.summary.includes('Backup Peer Proxy'))).toBe(
        true
      );

      // 2. Upstream HTTP 503 with on5xx=true -> relayed to Backup Peer Proxy!
      const res5xx = await sendThroughPrimary(`http://127.0.0.1:${flakyAddr.port}/checkout`);
      expect(res5xx.status).toBe(200);
      expect(JSON.parse(res5xx.body)).toMatchObject({ relayed: true, hop: '1' });
      expect(
        records[1]?.mutations.some((m) => m.kind === 'forward' && m.summary.includes('HTTP 503'))
      ).toBe(true);
      expect(relayHits).toBe(2);

      // 3. When failoverRelay is disabled, upstream 503 is returned as-is without relaying
      failoverConfig = { ...failoverConfig, enabled: false };
      const raw503 = await sendThroughPrimary(`http://127.0.0.1:${flakyAddr.port}/checkout`);
      expect(raw503.status).toBe(503);
      expect(relayHits).toBe(2);
    } finally {
      proxyServer.close();
      peerProxy.close();
      flakyUpstream.close();
    }
  });
});

function makeClientTaggedRecord(rec: TrafficRecord): TrafficRecord {
  return {
    ...rec,
    client: { id: 'lan:10.0.0.77', kind: 'lan', label: 'lan:10.0.0.77' }
  };
}
