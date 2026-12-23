import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BIND_HOST,
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_MAX_RECORDS,
  DEFAULT_PORT,
  SUPPORTED_LOCALES,
  buildTrafficListEntries,
  buildViewLink,
  createEmptyViewState,
  decodeProtobufSchemaless,
  decodeViewParams,
  deepDecodeJson,
  formatSmartBody,
  groupConsecutiveTrafficEntries,
  reencodeRejsonDocument,
  renderRejsonAnnotated,
  isSensitiveFieldName,
  isSensitiveHeader,
  maskSecretValue,
  matchUrlPattern,
  matchesViewFilter,
  parseHostedHash,
  resolveForwardUrl,
  resolveLocale,
  runRecipe,
  summarizeSidebar,
  tryDecodeBase64Text,
  validateClientScope,
  validateHeaderRuleInput,
  validateMockRuleInput,
  validateStreamRuleInput,
  type MockRule,
  type TrafficRecord
} from '../src/index.js';

function makeRecord(overrides: Partial<TrafficRecord> = {}): TrafficRecord {
  return {
    id: 'rec-1',
    kind: 'https',
    method: 'GET',
    url: 'https://api.example.com/v1/users/42?lang=zh',
    scheme: 'https',
    host: 'api.example.com',
    path: '/v1/users/42',
    query: 'lang=zh',
    status: 200,
    contentType: 'application/json',
    requestHeaders: { host: 'api.example.com' },
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: {
      encoding: 'utf8',
      content: '{"name":"alice","ok":true}',
      byteLength: 26,
      truncated: false
    },
    client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' },
    timing: { startedAt: 1_700_000_000_000, waitingMs: 40, downloadingMs: 10, totalMs: 50 },
    archived: false,
    mutations: [],
    ...overrides
  };
}

describe('@proxybro/core defaults & i18n', () => {
  it('uses safe defaults and 4 locales', () => {
    expect(DEFAULT_BIND_HOST).toBe('127.0.0.1');
    expect(DEFAULT_PORT).toBe(8888);
    expect(DEFAULT_MAX_RECORDS).toBe(50_000);
    expect(DEFAULT_MAX_BODY_BYTES).toBe(10 * 1024 * 1024);
    expect(SUPPORTED_LOCALES).toEqual(['zh-TW', 'en', 'ja', 'ko']);
  });

  it('resolves zh-TW, en, ja, ko locales cleanly', () => {
    expect(resolveLocale('zh-Hant-TW')).toBe('zh-TW');
    expect(resolveLocale('ja-JP')).toBe('ja');
    expect(resolveLocale('ko_KR')).toBe('ko');
    expect(resolveLocale(['fr-FR', 'ja'])).toBe('ja');
    expect(resolveLocale('de-DE')).toBe('en');
    expect(resolveLocale()).toBe('en');
  });
});

describe('no-silent-widening validation', () => {
  it('accepts valid client scopes and deduplicates trimmed IDs', () => {
    expect(validateClientScope({ mode: 'all' })).toEqual({ ok: true, value: { mode: 'all' } });
    expect(
      validateClientScope({ mode: 'selected', clients: [' local:Chrome ', 'lan:192.168.1.42', 'local:Chrome'] })
    ).toEqual({
      ok: true,
      value: { mode: 'selected', clients: ['local:Chrome', 'lan:192.168.1.42'] }
    });
  });

  it('refuses empty selected client list and blank identifiers', () => {
    const empty = validateClientScope({ mode: 'selected', clients: [] });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe('EMPTY_CLIENT_SCOPE');

    const blank = validateClientScope({ mode: 'selected', clients: ['   '] });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.code).toBe('INVALID_CLIENT_ID');
  });

  it('refuses unknown fields on mock, header, and stream rules', () => {
    const mockRes = validateMockRuleInput({
      urlPattern: 'https://api.example.com/v1/*',
      unknownFutureField: true
    });
    expect(mockRes.ok).toBe(false);
    if (!mockRes.ok) expect(mockRes.code).toBe('UNKNOWN_FIELDS');

    const headerRes = validateHeaderRuleInput({
      urlPattern: 'https://api.example.com/**',
      operation: 'put',
      headerName: 'x-env',
      headerValue: 'qa',
      bogus: 1
    });
    expect(headerRes.ok).toBe(false);

    const streamRes = validateStreamRuleInput({
      urlPattern: 'wss://stream.example.com/**',
      action: 'drop',
      clientScope: { mode: 'selected', clients: [] }
    });
    expect(streamRes.ok).toBe(false);
  });
});

describe('URL pattern matching & forwardTo resolution', () => {
  it('supports * single segment and ** multi-segment', () => {
    expect(matchUrlPattern('https://api.example.com/v1/users/*', 'https://api.example.com/v1/users/42')).toBe(true);
    expect(matchUrlPattern('https://api.example.com/v1/users/*', 'https://api.example.com/v1/users/42/posts')).toBe(false);
    expect(matchUrlPattern('https://api.example.com/v1/**', 'https://api.example.com/v1/users/42/posts')).toBe(true);
  });

  it('enforces strict scheme on full URLs (https rule never matches plain http)', () => {
    expect(matchUrlPattern('https://api.example.com/v1/**', 'https://api.example.com/v1/feed')).toBe(true);
    expect(matchUrlPattern('https://api.example.com/v1/**', 'http://api.example.com/v1/feed')).toBe(false);
  });

  it('supports any host (path-only) and exact query match', () => {
    expect(matchUrlPattern('/v1/items?page=2', 'https://any.host.test/v1/items?page=2')).toBe(true);
    expect(matchUrlPattern('/v1/items?page=2', 'https://any.host.test/v1/items?page=3')).toBe(false);
  });

  it('resolves forwardTo preserving query string and wildcard suffix', () => {
    expect(
      resolveForwardUrl(
        'https://api.example.com/v2/orders/99?expand=items',
        'https://staging.example.com/v2/',
        'https://api.example.com/v2/**'
      )
    ).toBe('https://staging.example.com/v2/orders/99?expand=items');
  });
});

describe('filter query, sidebar narrowing, and view links', () => {
  it('filters by terms, wildcard, exclusion, body:, chips, and time range', () => {
    const rec = makeRecord();
    expect(matchesViewFilter(rec, { query: 'api.* -health body:alice' })).toBe(true);
    expect(matchesViewFilter(rec, { query: '-users' })).toBe(false);
    expect(matchesViewFilter(rec, { query: 'body:missing' })).toBe(false);
    expect(matchesViewFilter(rec, { statusClasses: ['2xx'], methods: ['GET'], types: ['json'] })).toBe(true);
    expect(matchesViewFilter(rec, { statusClasses: ['5xx'] })).toBe(false);
    expect(matchesViewFilter(makeRecord({ archived: true }), { includeArchived: false })).toBe(false);
    expect(matchesViewFilter(makeRecord({ archived: true }), { includeArchived: true })).toBe(true);
  });

  it('narrows sidebar hosts and stream counts by picked clients and timeline range', () => {
    const records = [
      makeRecord({ id: '1', host: 'a.test', client: { id: 'local:Chrome', kind: 'local', label: 'local:Chrome' } }),
      makeRecord({
        id: '2',
        host: 'b.test',
        kind: 'ws',
        client: { id: 'lan:10.0.0.5', kind: 'lan', label: 'lan:10.0.0.5' }
      })
    ];
    const summary = summarizeSidebar(records, { selectedClients: ['lan:10.0.0.5'] });
    expect(summary.clients).toHaveLength(2);
    expect(summary.hosts).toEqual([{ id: 'b.test', label: 'b.test', count: 1 }]);
    expect(summary.streamCount).toBe(1);
  });

  it('encodes local ?q= and hosted #view= links and strips #key= without storage leaks', () => {
    const view = {
      ...createEmptyViewState(),
      query: 'api body:err',
      clients: ['lan:10.0.0.5'],
      selectedRecordId: 'rec-9'
    };
    const localLink = buildViewLink(view, false);
    expect(localLink.startsWith('?')).toBe(true);
    expect(decodeViewParams(new URLSearchParams(localLink.slice(1)))).toEqual(view);

    const hostedHash = `${buildViewLink(view, true)}&key=secret-demo-token&proxy=http%3A%2F%2F127.0.0.1%3A8888`;
    const extracted = parseHostedHash(hostedHash);
    expect(extracted.apiKey).toBe('secret-demo-token');
    expect(extracted.proxyUrl).toBe('http://127.0.0.1:8888');
    expect(extracted.view).toEqual(view);
    expect(extracted.cleanedHash).not.toContain('secret-demo-token');

    const collapsedView = { ...createEmptyViewState(), expandStreams: false, groupConsecutive: false };
    const collapsedLink = buildViewLink(collapsedView, false);
    expect(collapsedLink).toContain('streams=0');
    expect(collapsedLink).toContain('group=0');
    const decodedCollapsed = decodeViewParams(new URLSearchParams(collapsedLink.slice(1)));
    expect(decodedCollapsed.expandStreams).toBe(false);
    expect(decodedCollapsed.groupConsecutive).toBe(false);
  });

  it('groups consecutive identical requests (request key) and stream frames (response key) with expand/collapse', () => {
    const t0 = 1_700_000_000_000;
    const poll1 = makeRecord({ id: 'p1', seq: 1, path: '/v1/health', url: 'https://api.example.com/v1/health', timing: { startedAt: t0 + 100, waitingMs: 10, downloadingMs: 5, totalMs: 15 } });
    const poll2 = makeRecord({ id: 'p2', seq: 2, path: '/v1/health', url: 'https://api.example.com/v1/health', timing: { startedAt: t0 + 200, waitingMs: 10, downloadingMs: 5, totalMs: 15 } });
    const pollErr = makeRecord({ id: 'p3', seq: 3, status: 503, path: '/v1/health', url: 'https://api.example.com/v1/health', timing: { startedAt: t0 + 300, waitingMs: 10, downloadingMs: 5, totalMs: 15 } });
    const wsRec = makeRecord({
      id: 'ws1',
      seq: 4,
      kind: 'ws',
      timing: { startedAt: t0 + 400, waitingMs: 10, downloadingMs: 500, totalMs: 510 },
      frames: [
        { id: 'f1', timestamp: t0 + 450, direction: 'in', opcode: 'text', data: '{"symbol":"BTC-USD","price":98000}' },
        { id: 'f2', timestamp: t0 + 500, direction: 'in', opcode: 'text', data: '{"symbol":"BTC-USD","price":98050}' },
        { id: 'f3', timestamp: t0 + 550, direction: 'in', opcode: 'text', data: '{"symbol":"ETH-USD","price":3200}' }
      ]
    });

    const entries = buildTrafficListEntries([poll1, poll2, pollErr, wsRec]);
    const grouped = groupConsecutiveTrafficEntries(entries);

    // Expected newest-first: f3 (ETH single), group(f2+f1 BTC x2), ws1 handshake, pollErr (503 separate!), group(poll2+poll1 x2)
    expect(grouped.map((r) => (r.rowType === 'group' ? `group:${r.count}` : r.entry.key))).toEqual([
      'ws1::frame::f3',
      'group:2',
      'ws1',
      'p3',
      'group:2'
    ]);

    // Expanding the BTC group materializes its 2 members inline directly below the header
    const btcGroupKey = grouped[1]!.key;
    const withExpanded = groupConsecutiveTrafficEntries(entries, {
      expandedGroupKeys: new Set([btcGroupKey])
    });
    expect(withExpanded).toHaveLength(grouped.length + 2);
    expect(withExpanded[2]?.rowType === 'entry' && withExpanded[2].groupMember).toBe(true);
    expect(withExpanded[3]?.rowType === 'entry' && withExpanded[3].groupMember).toBe(true);

    // Disabling grouping flattens all 7 entries
    expect(groupConsecutiveTrafficEntries(entries, { groupConsecutive: false })).toHaveLength(7);

    // Configurable Stream Event Group Key modes: exact_payload splits BTC ticks with different prices,
    // while custom json_fields (`symbol`) groups them by the exact field value!
    const exactStreamGrouped = groupConsecutiveTrafficEntries(entries, {
      grouping: { streamMode: 'exact_payload' }
    });
    expect(exactStreamGrouped.filter((r) => r.rowType === 'group')).toHaveLength(1); // only HTTP poll group

    const customFieldGrouped = groupConsecutiveTrafficEntries(entries, {
      grouping: { streamMode: 'json_fields', streamJsonFields: ['symbol'] }
    });
    expect(customFieldGrouped.filter((r) => r.rowType === 'group')).toHaveLength(2); // BTC group + HTTP poll group

    // Custom REST Group Key mode `endpoint` ignores status code so pollErr (503) merges with poll1/poll2 (200)
    const restOnlyEntries = buildTrafficListEntries([poll1, poll2, pollErr]);
    const restByEndpoint = groupConsecutiveTrafficEntries(restOnlyEntries, {
      grouping: { restMode: 'endpoint' }
    });
    expect(restByEndpoint).toHaveLength(1);
    expect(restByEndpoint[0]?.rowType === 'group' && restByEndpoint[0].count).toBe(3);
  });

  it('expands stream frames interleaved chronologically by default and hides them when expandStreams is false', () => {
    const t0 = 1_700_000_000_000;
    const httpEarly = makeRecord({
      id: 'r1',
      seq: 1,
      timing: { startedAt: t0 + 100, waitingMs: 10, downloadingMs: 5, totalMs: 15 }
    });
    const wsRec = makeRecord({
      id: 'r2',
      seq: 2,
      kind: 'ws',
      timing: { startedAt: t0 + 200, waitingMs: 10, downloadingMs: 500, totalMs: 510 },
      frames: [
        { id: 'f1', timestamp: t0 + 250, direction: 'out', opcode: 'text', data: '{"sub":1}' },
        { id: 'f2', timestamp: t0 + 450, direction: 'in', opcode: 'text', data: '{"price":99}' }
      ]
    });
    const httpMid = makeRecord({
      id: 'r3',
      seq: 3,
      timing: { startedAt: t0 + 350, waitingMs: 10, downloadingMs: 5, totalMs: 15 }
    });

    const expanded = buildTrafficListEntries([httpEarly, wsRec, httpMid]);
    expect(expanded.map((e) => (e.entryType === 'stream_frame' ? `${e.record.id}:${e.frame.id}` : e.record.id))).toEqual([
      'r2:f2',
      'r3',
      'r2:f1',
      'r2',
      'r1'
    ]);

    const collapsed = buildTrafficListEntries([httpEarly, wsRec, httpMid], { expandStreams: false });
    expect(collapsed.map((e) => e.record.id)).toEqual(['r3', 'r2', 'r1']);

    // Time range filtering includes only entries whose timestamps fall inside the window
    const ranged = buildTrafficListEntries([httpEarly, wsRec, httpMid], { timeRange: [t0 + 240, t0 + 400] });
    expect(ranged.map((e) => (e.entryType === 'stream_frame' ? `${e.record.id}:${e.frame.id}` : e.record.id))).toEqual([
      'r3',
      'r2:f1'
    ]);
  });
});

describe('decoders, secrets, and recipes', () => {
  it('decodes schema-less protobuf wire data and base64 text', () => {
    // field 1 (varint) = 150 -> 0x08 0x96 0x01; field 2 (string) = "hello" -> 0x12 0x05 "hello"
    const payload = new Uint8Array([0x08, 0x96, 0x01, 0x12, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f]);
    expect(decodeProtobufSchemaless(payload)).toEqual([
      { fieldNumber: 1, wireType: 0, value: 150 },
      { fieldNumber: 2, wireType: 2, value: 'hello' }
    ]);

    expect(tryDecodeBase64Text('eyJ1c2VyIjoicHJveHlicm8ifQ==')).toBe('{"user":"proxybro"}');
  });

  it('recursively decodes nested JSON strings, JWTs, URL-encoded JSON, Base64 JSON, and Base64 Protobuf (ReJSON)', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'u1', nested: JSON.stringify({ role: 'qa' }) })).toString(
      'base64url'
    );
    const jwt = `${header}.${payload}.sig`;
    const protoB64 = Buffer.from([0x08, 0x96, 0x01, 0x12, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f]).toString('base64');
    const urlEncoded = encodeURIComponent(JSON.stringify({ escaped: true }));

    const result = deepDecodeJson({
      nestedStr: JSON.stringify({ inner: JSON.stringify({ ok: 1 }) }),
      token: jwt,
      b64Json: Buffer.from(JSON.stringify({ region: 'ap-east-1' })).toString('base64'),
      b64Proto: protoB64,
      urlJson: urlEncoded
    });

    expect(result.decodedCount).toBeGreaterThanOrEqual(6);
    expect(result.kinds).toContain('json-string');
    expect(result.kinds).toContain('jwt');
    expect(result.kinds).toContain('base64-json');
    expect(result.kinds).toContain('base64-protobuf');
    expect(result.kinds).toContain('url-json');

    const val = result.value as Record<string, unknown>;
    expect(val.nestedStr).toEqual({ inner: { ok: 1 } });
    expect((val.token as { __rejson: string; payload: { nested: { role: string } } }).__rejson).toBe('jwt');
    expect((val.token as { payload: { nested: { role: string } } }).payload.nested.role).toBe('qa');
    expect(val.b64Json).toEqual({ region: 'ap-east-1' });
    expect(val.b64Proto).toEqual({ __rejson: 'protobuf', '#1': 150, '#2': 'hello' });
    expect(val.urlJson).toEqual({ escaped: true });

    // renderRejsonAnnotated allows toggling individual field paths independently with exact line numbers
    const sampleObj = {
      metaJson: JSON.stringify({ experiment: 'v2', flags: JSON.stringify({ fast: true }) }),
      configB64: Buffer.from(JSON.stringify({ region: 'ap-east-1' })).toString('base64')
    };
    const allRaw = renderRejsonAnnotated(sampleObj);
    expect(allRaw.decodedCount).toBe(0);
    expect(allRaw.annotations.map((a) => `${a.path}:${a.shortCodec}:${a.state}`)).toEqual([
      '$.metaJson:json:raw',
      '$.configB64:base64:raw'
    ]);

    // Decode ONLY $.metaJson -> reveals inner $.metaJson.flags raw pill while $.configB64 stays raw,
    // AND keeps $.metaJson's insertCol identical across raw <-> decoded so the pill never jumps!
    const onlyMeta = renderRejsonAnnotated(sampleObj, { decodedPaths: new Set(['$.metaJson']) });
    expect(onlyMeta.decodedCount).toBe(1);
    expect(onlyMeta.annotations[0]?.insertCol).toBe(allRaw.annotations[0]?.insertCol);
    expect(onlyMeta.annotations[0]?.insertCol).toBe('  "metaJson": '.length);
    expect(onlyMeta.annotations.map((a) => `${a.path}:${a.state}`)).toEqual([
      '$.metaJson:decoded',
      '$.metaJson.flags:raw',
      '$.configB64:raw'
    ]);
    expect(onlyMeta.text).toContain('"experiment": "v2"');
    expect(onlyMeta.text).not.toContain('"region": "ap-east-1"');

    // Decode both $.metaJson and nested $.metaJson.flags
    const nestedDecoded = renderRejsonAnnotated(sampleObj, {
      decodedPaths: new Set(['$.metaJson', '$.metaJson.flags'])
    });
    expect(nestedDecoded.decodedCount).toBe(2);
    expect(nestedDecoded.text).toContain('"fast": true');

    // Re-encoding edited ReJSON preview preserves the exact original codecs (nested JSON string, Base64 JSON, URL JSON, JWT)
    const fullSample = {
      metaJson: JSON.stringify({ experiment: 'v2', flags: JSON.stringify({ fast: true }) }),
      configB64: Buffer.from(JSON.stringify({ region: 'ap-east-1' })).toString('base64'),
      urlJson: urlEncoded,
      token: jwt
    };
    const allDecoded = renderRejsonAnnotated(fullSample, { decodeAll: true });
    expect(allDecoded.decodedCount).toBeGreaterThanOrEqual(5);
    const editedDecoded = allDecoded.text
      .replace('"experiment": "v2"', '"experiment": "v3"')
      .replace('"fast": true', '"fast": false')
      .replace('"region": "ap-east-1"', '"region": "us-west-2"')
      .replace('"escaped": true', '"escaped": false')
      .replace('"role": "qa"', '"role": "admin"');

    const reencodedStr = reencodeRejsonDocument(editedDecoded, allDecoded.annotations, { compact: true });
    const reencodedObj = JSON.parse(reencodedStr) as Record<string, string>;
    // Nested JSON strings were re-stringified bottom-up!
    expect(typeof reencodedObj.metaJson).toBe('string');
    const parsedMeta = JSON.parse(reencodedObj.metaJson!) as { experiment: string; flags: string };
    expect(parsedMeta.experiment).toBe('v3');
    expect(typeof parsedMeta.flags).toBe('string');
    expect(JSON.parse(parsedMeta.flags)).toEqual({ fast: false });
    // Base64 JSON was re-encoded back to Base64!
    expect(Buffer.from(reencodedObj.configB64!, 'base64').toString('utf8')).toBe('{"region":"us-west-2"}');
    // URL-encoded JSON was re-encoded back to %7B...%7D!
    expect(reencodedObj.urlJson).toBe(encodeURIComponent('{"escaped":false}'));
    // JWT payload + nested JSON inside JWT were re-encoded back to 3-segment JWT!
    const jwtParts = reencodedObj.token!.split('.');
    expect(jwtParts).toHaveLength(3);
    expect(jwtParts[2]).toBe('sig');
    const reencodedJwtPayload = JSON.parse(Buffer.from(jwtParts[1]!, 'base64url').toString('utf8')) as {
      sub: string;
      nested: string;
    };
    expect(typeof reencodedJwtPayload.nested).toBe('string');
    expect(JSON.parse(reencodedJwtPayload.nested)).toEqual({ role: 'admin' });

    // formatSmartBody distinguishes SSE metadata (`event: order`) from embedded JSON (`data: {...}`)
    const sseRaw = 'event: order\ndata: {"orderId":"ord_881","step":"packed"}\n\nevent: order\ndata: {"orderId":"ord_881","step":"shipped"}';
    const sseFmt = formatSmartBody(sseRaw);
    expect(sseFmt.ok).toBe(true);
    if (sseFmt.ok) {
      expect(sseFmt.mode).toBe('sse-json');
      expect(sseFmt.formatted).toContain('event: order\ndata: {\n  "orderId": "ord_881",\n  "step": "packed"\n}');
      // Re-formatting already formatted SSE JSON is idempotent!
      const sseFmtAgain = formatSmartBody(sseFmt.formatted);
      expect(sseFmtAgain).toEqual(sseFmt);
    }
  });

  it('detects and masks sensitive headers and fields', () => {
    expect(isSensitiveHeader('Authorization')).toBe(true);
    expect(isSensitiveHeader('Cookie')).toBe(true);
    expect(isSensitiveHeader('Content-Type')).toBe(false);
    expect(isSensitiveFieldName('access_token')).toBe(true);
    expect(maskSecretValue('Bearer super-secret-value')).toBe('Bea••••••ue');
  });

  it('produces compact markdown tables for all 5 recipes', () => {
    const records = [
      makeRecord({ id: 'ok-1', timing: { startedAt: 1, waitingMs: 10, downloadingMs: 5, totalMs: 15 } }),
      makeRecord({
        id: 'fail-1',
        status: 502,
        timing: { startedAt: 2, waitingMs: 300, downloadingMs: 20, totalMs: 320 },
        mutations: [{ ruleId: 'm-1', kind: 'mock', summary: 'Mock 502' }]
      })
    ];
    const mocks: MockRule[] = [
      {
        id: 'm-1',
        name: 'Force 502',
        enabled: true,
        method: 'GET',
        urlPattern: 'https://api.example.com/v1/*',
        clientScope: { mode: 'all' },
        action: 'respond',
        status: 502,
        hitCount: 3,
        createdAt: 1,
        updatedAt: 1
      }
    ];

    expect(runRecipe('failures', records).rowCount).toBe(1);
    expect(runRecipe('slowest', records).table).toContain('320ms');
    expect(runRecipe('endpoints', records).table).toContain('api.example.com/v1/users/:id');
    expect(runRecipe('mocks', records, mocks).table).toContain('| 3 |');
    expect(runRecipe('changes', records).table).toContain('[mock:m-1] Mock 502');
  });
});
