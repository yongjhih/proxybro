import { createHash } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import { encodeWsFrame } from '@proxybro/proxy';

export interface SimTrafficOptions {
  readonly proxyHost?: string;
  readonly proxyPort: number;
  readonly rounds?: number;
}

export interface SimTrafficResult {
  readonly sent: number;
  readonly rounds: number;
  readonly kinds: readonly string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Valid wire-format protobuf: field 1 (string) = "checkout.started", field 2 (varint) = 42
const SAMPLE_PROTOBUF = Buffer.concat([
  Buffer.from([0x0a, 0x10]),
  Buffer.from('checkout.started', 'utf8'),
  Buffer.from([0x10, 0x2a])
]);

function sendProxiedHttp(params: {
  proxyHost: string;
  proxyPort: number;
  targetPort: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<number> {
  return new Promise((resolve) => {
    const fullUrl = `http://127.0.0.1:${params.targetPort}${params.path}`;
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code);
    };
    const req = http.request(
      {
        hostname: params.proxyHost,
        port: params.proxyPort,
        path: fullUrl,
        method: params.method,
        agent: false,
        headers: {
          host: `127.0.0.1:${params.targetPort}`,
          connection: 'close',
          ...(params.body ? { 'content-length': String(Buffer.byteLength(params.body)) } : {}),
          ...params.headers
        }
      },
      (res) => {
        res.resume();
        res.on('end', () => finish(res.statusCode ?? 0));
        res.on('close', () => finish(res.statusCode ?? 0));
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      finish(0);
    }, 2000);
    req.on('error', () => finish(0));
    if (params.body) req.write(params.body);
    req.end();
  });
}

function sendProxiedWs(proxyHost: string, proxyPort: number, targetPort: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect(proxyPort, proxyHost, () => {
      const key = Buffer.from('proxybro-sim-ws!').toString('base64');
      sock.write(
        [
          `GET http://127.0.0.1:${targetPort}/ws/live HTTP/1.1`,
          `Host: 127.0.0.1:${targetPort}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          'User-Agent: Chrome/134.0',
          '',
          ''
        ].join('\r\n')
      );
    });
    let upgraded = false;
    const timer = setTimeout(() => {
      sock.destroy();
      resolve(upgraded);
    }, 1500);

    sock.on('data', (chunk) => {
      if (!upgraded && chunk.toString('utf8').includes('101')) {
        upgraded = true;
        const msg = encodeWsFrame({
          opcode: 1,
          payload: Buffer.from(JSON.stringify({ event: 'subscribe', channel: 'orders' })),
          masked: true
        });
        sock.write(msg);
        setTimeout(() => {
          sock.destroy();
          clearTimeout(timer);
          resolve(true);
        }, 160);
      }
    });
    sock.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

/**
 * Spins up an ephemeral local fixture server (HTTP + gzip/brotli + Protobuf + SSE + WS)
 * and drives a realistic burst of traffic through the running proxybro instance so users
 * can immediately inspect waterfall timing, decoding, filtering, throttling, and recipes.
 */
export async function runTrafficSimulation(options: SimTrafficOptions): Promise<SimTrafficResult> {
  const proxyHost = options.proxyHost ?? '127.0.0.1';
  const rounds = Math.max(1, Math.min(5, Math.floor(options.rounds ?? 1)));

  const target = http.createServer(async (req, res) => {
    const url = req.url ?? '/';
      if (url.startsWith('/v1/heartbeat')) {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'ok', service: 'proxybro-sim', ts: Date.now() }));
        return;
      }
      if (url.startsWith('/v1/me')) {
      const gz = zlib.gzipSync(
        Buffer.from(JSON.stringify({ userId: 'usr_demo_01', plan: 'pro', locale: 'zh-TW' }))
      );
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip' });
      res.end(gz);
      return;
    }
    if (url.startsWith('/v2/feed')) {
      const nestedMeta = JSON.stringify({
        experiment: 'rejson-v2',
        flags: JSON.stringify({ fastCheckout: true, darkTheme: true })
      });
      const b64Config = Buffer.from(JSON.stringify({ region: 'ap-east-1', retries: 2 })).toString('base64');
      const protoB64 = SAMPLE_PROTOBUF.toString('base64');
      const br = zlib.brotliCompressSync(
        Buffer.from(
          JSON.stringify({
            items: [
              { id: 'sku-101', title: 'Titanium USB-C Hub', price: 79 },
              { id: 'sku-204', title: 'Mechanical Split Keyboard', price: 219 }
            ],
            nextCursor: 'cur_002',
            metaJson: nestedMeta,
            configB64: b64Config,
            protoB64
          })
        )
      );
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'br' });
      res.end(br);
      return;
    }
    if (url.startsWith('/v1/checkout')) {
      await sleep(85);
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'retry-after': '3' });
      res.end(JSON.stringify({ error: 'service_unavailable', message: 'Simulated payment gateway outage' }));
      return;
    }
    if (url.startsWith('/v1/promos/')) {
      await sleep(30);
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'promo_not_found', code: 'WINTER26' }));
      return;
    }
    if (url.startsWith('/v1/slow-report')) {
      await sleep(160);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      const rows = Array.from({ length: 40 }, (_, i) => ({ idx: i + 1, metric: 'p95_ms', value: 110 + i * 3 }));
      res.end(JSON.stringify({ report: 'daily-latency', rows }));
      return;
    }
    if (url.startsWith('/v1/proto-event')) {
      res.writeHead(200, { 'content-type': 'application/x-protobuf' });
      res.end(SAMPLE_PROTOBUF);
      return;
    }
    if (url.startsWith('/v1/events')) {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache'
      });
      res.write('event: status\ndata: {"state":"connected"}\n\n');
      await sleep(35);
      res.write('event: order\ndata: {"orderId":"ord_881","step":"packed"}\n\n');
      await sleep(35);
      res.write('event: order\ndata: {"orderId":"ord_881","step":"shipped"}\n\n');
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
  });

  const openSockets = new Set<net.Socket>();
  target.on('connection', (sock) => {
    openSockets.add(sock);
    sock.on('close', () => openSockets.delete(sock));
  });

  target.on('upgrade', (req, sock) => {
    openSockets.add(sock as net.Socket);
    sock.on('close', () => openSockets.delete(sock as net.Socket));
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      sock.destroy();
      return;
    }
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    sock.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        ''
      ].join('\r\n')
    );
    const welcome = encodeWsFrame({
      opcode: 1,
      payload: Buffer.from(JSON.stringify({ type: 'welcome', server: 'proxybro-sim' })),
      masked: false
    });
    sock.write(welcome);
    // Send 3 consecutive identical-schema price ticks so stream response-key grouping (×3) is testable immediately
    const prices = [98210.5, 98225.0, 98240.25];
    prices.forEach((price, idx) => {
      setTimeout(() => {
        if (sock.destroyed) return;
        sock.write(
          encodeWsFrame({
            opcode: 1,
            payload: Buffer.from(JSON.stringify({ symbol: 'BTC-USD', price })),
            masked: false
          })
        );
      }, 25 + idx * 25);
    });
    setTimeout(() => sock.destroy(), 220);
  });

  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  const { port: targetPort } = target.address() as net.AddressInfo;

  let sent = 0;
  try {
    for (let r = 0; r < rounds; r++) {
      // 3 consecutive identical polling requests -> verifies HTTP request-key grouping (×3)
      for (let h = 0; h < 3; h++) {
        await sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'GET',
          path: '/v1/heartbeat',
          headers: { 'user-agent': 'Chrome/134.0' }
        });
        sent += 1;
      }

      await sendProxiedHttp({
        proxyHost,
        proxyPort: options.proxyPort,
        targetPort,
        method: 'GET',
        path: '/v1/me',
        headers: {
          'user-agent': 'Chrome/134.0',
          authorization: 'Bearer sim-demo-token-001',
          cookie: 'sid=sim-demo-cookie-abc'
        }
      });
      sent += 1;

      await Promise.all([
        sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'GET',
          path: `/v2/feed?limit=20&round=${r + 1}`,
          headers: { 'user-agent': 'OkHttp/4.12.0' }
        }),
        sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'GET',
          path: '/v1/promos/WINTER26',
          headers: { 'user-agent': 'curl/8.7.1' }
        })
      ]);
      sent += 2;

      await sendProxiedHttp({
        proxyHost,
        proxyPort: options.proxyPort,
        targetPort,
        method: 'POST',
        path: '/v1/checkout',
        headers: {
          'user-agent': 'Chrome/134.0',
          'content-type': 'application/json',
          authorization: 'Bearer sim-checkout-token-992'
        },
        body: JSON.stringify({ cartId: `cart_${r + 1}`, total: 298, currency: 'USD' })
      });
      sent += 1;

      await Promise.all([
        sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'GET',
          path: '/v1/slow-report',
          headers: { 'user-agent': 'MobileSafari/18.0' }
        }),
        sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'POST',
          path: '/v1/proto-event',
          headers: { 'user-agent': 'OkHttp/4.12.0', 'content-type': 'application/x-protobuf' }
        }),
        sendProxiedHttp({
          proxyHost,
          proxyPort: options.proxyPort,
          targetPort,
          method: 'GET',
          path: '/v1/events',
          headers: { 'user-agent': 'Chrome/134.0', accept: 'text/event-stream' }
        })
      ]);
      sent += 3;

      // Run WS last in a clean burst so its 3 consecutive BTC-USD ticks stay adjacent and group into ×3
      await sendProxiedWs(proxyHost, options.proxyPort, targetPort);
      sent += 1;
    }
  } finally {
    for (const sock of openSockets) sock.destroy();
    target.closeAllConnections?.();
    await new Promise<void>((resolve) => target.close(() => resolve()));
  }

  return {
    sent,
    rounds,
    kinds: ['http:heartbeat-group-x3', 'http:200-gzip', 'http:200-brotli', 'http:404', 'http:503', 'http:slow', 'protobuf', 'sse', 'ws:ticks-group-x3']
  };
}
