import type { HeaderRule, MockRule, TrafficRecord } from '@proxybro/core';

const now = Date.now();

/**
 * Clearly labeled synthetic sample traffic shown only when no local proxybro
 * daemon is reachable (e.g., first load on the static GitHub Pages host).
 */
export const SAMPLE_RECORDS: readonly TrafficRecord[] = [
  {
    id: 'sample-1',
    seq: 1,
    kind: 'https',
    method: 'GET',
    url: 'https://api.example.test/v2/feed?cursor=0',
    scheme: 'https',
    host: 'api.example.test',
    path: '/v2/feed',
    query: 'cursor=0',
    status: 200,
    contentType: 'application/json',
    requestHeaders: {
      host: 'api.example.test',
      authorization: 'Bearer sample-synthetic-token-001',
      'x-env': 'content-qa'
    },
    responseHeaders: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    },
    responseBody: {
      encoding: 'utf8',
      content: JSON.stringify({ items: [{ id: 101, title: 'Sample Feed Item' }], nextCursor: '102' }),
      byteLength: 74,
      truncated: false
    },
    client: { id: 'lan:192.168.1.42', kind: 'lan', label: 'QA Phone (192.168.1.42)' },
    timing: { startedAt: now - 42_000, waitingMs: 48, downloadingMs: 14, totalMs: 62 },
    archived: false,
    mutations: [
      { ruleId: 'hdr-demo1', kind: 'header', summary: 'put x-env: content-qa' },
      { ruleId: 'mock-demo2', kind: 'forward', summary: 'forwardTo https://staging.example.test/v2/feed?cursor=0' }
    ]
  },
  {
    id: 'sample-2',
    seq: 2,
    kind: 'https',
    method: 'POST',
    url: 'https://api.example.test/v1/checkout',
    scheme: 'https',
    host: 'api.example.test',
    path: '/v1/checkout',
    query: '',
    status: 503,
    contentType: 'application/json',
    requestHeaders: {
      host: 'api.example.test',
      'content-type': 'application/json',
      cookie: 'sid=sample-cookie-value-999'
    },
    responseHeaders: { 'content-type': 'application/json; charset=utf-8' },
    requestBody: {
      encoding: 'utf8',
      content: JSON.stringify({ cartId: 'cart-88', total: 1490 }),
      byteLength: 34,
      truncated: false
    },
    responseBody: {
      encoding: 'utf8',
      content: JSON.stringify({ error: 'service_unavailable', retryAfterMs: 3000 }),
      byteLength: 52,
      truncated: false
    },
    client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
    timing: { startedAt: now - 20_000, waitingMs: 180, downloadingMs: 8, totalMs: 188 },
    archived: false,
    mutations: [{ ruleId: 'mock-demo1', kind: 'mock', summary: 'mock 503 (+180ms)' }]
  },
  {
    id: 'sample-3',
    seq: 3,
    kind: 'ws',
    method: 'GET',
    url: 'wss://stream.example.test/v1/prices',
    scheme: 'wss',
    host: 'stream.example.test',
    path: '/v1/prices',
    query: '',
    status: 101,
    requestHeaders: { host: 'stream.example.test', upgrade: 'websocket' },
    responseHeaders: { upgrade: 'websocket', connection: 'Upgrade' },
    frames: [
      {
        id: 'f-1',
        timestamp: now - 28_000,
        direction: 'out',
        opcode: 'text',
        data: '{"subscribe":"BTC-USD"}'
      },
      {
        id: 'f-2',
        timestamp: now - 12_000,
        direction: 'in',
        opcode: 'text',
        data: '{"symbol":"BTC-USD","price":98210.5}'
      },
      {
        id: 'f-3',
        timestamp: now - 10_000,
        direction: 'in',
        opcode: 'text',
        data: '{"symbol":"BTC-USD","price":98245.0}'
      }
    ],
    streamState: 'open',
    client: { id: 'usb:adb', kind: 'usb', label: 'usb:adb' },
    timing: { startedAt: now - 30_000, waitingMs: 32, downloadingMs: 20_000, totalMs: 20_032 },
    archived: false,
    mutations: []
  }
];

export const SAMPLE_MOCKS: readonly MockRule[] = [
  {
    id: 'mock-demo1',
    name: 'Checkout 503',
    enabled: true,
    method: 'POST',
    urlPattern: 'https://api.example.test/v1/checkout',
    clientScope: { mode: 'selected', clients: ['local:Chrome'] },
    action: 'respond',
    status: 503,
    body: '{"error":"service_unavailable","retryAfterMs":3000}',
    delayMs: 180,
    hitCount: 4,
    createdAt: now - 60_000,
    updatedAt: now - 25_000
  },
  {
    id: 'mock-demo2',
    name: 'Feed -> Staging',
    enabled: true,
    method: 'GET',
    urlPattern: 'https://api.example.test/v2/**',
    clientScope: { mode: 'selected', clients: ['lan:192.168.1.42'] },
    action: 'forward',
    forwardTo: 'https://staging.example.test/v2/',
    hitCount: 9,
    createdAt: now - 90_000,
    updatedAt: now - 42_000
  }
];

export const SAMPLE_HEADERS: readonly HeaderRule[] = [
  {
    id: 'hdr-demo1',
    name: 'QA env header',
    enabled: true,
    order: 1,
    urlPattern: 'https://api.example.test/**',
    clientScope: { mode: 'selected', clients: ['lan:192.168.1.42'] },
    operation: 'put',
    headerName: 'x-env',
    headerValue: 'content-qa',
    hitCount: 12,
    createdAt: now - 100_000
  }
];
