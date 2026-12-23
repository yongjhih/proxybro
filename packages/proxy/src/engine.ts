import { randomUUID } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import net, { type Socket } from 'node:net';
import tls from 'node:tls';
import {
  DEFAULT_MAX_BODY_BYTES,
  clientMatchesScope,
  matchHostPattern,
  matchMethod,
  matchUrlPattern,
  resolveForwardUrl,
  type ClientRef,
  type FailoverRelayConfig,
  type HeaderRule,
  type MockRule,
  type NetworkProfile,
  type RecordMutation,
  type RelayServerTarget,
  type StreamCloseRequest,
  type StreamFrame,
  type StreamRule,
  type TrafficKind,
  type TrafficRecord,
  type UpstreamProxyRule
} from '@proxybro/core';
import { CertificateAuthority } from './ca.js';
import { createBodySnapshot } from './decode.js';
import { isBlockedRemoteTarget, isLoopbackIp, normalizeIp } from './security.js';
import { WsFrameDecoder, encodeWsCloseFrame, encodeWsFrame } from './ws.js';

export interface ProxyEngineHooks {
  getMocks(): readonly MockRule[];
  getHeaderRules(): readonly HeaderRule[];
  getStreamRules(): readonly StreamRule[];
  getActiveNetworkProfile(): NetworkProfile | null;
  getUpstreamProxies(): readonly UpstreamProxyRule[];
  getFailoverRelay?(): FailoverRelayConfig | undefined;
  onMockHit(ruleId: string): void;
  onHeaderRuleHit(ruleId: string): void;
  onStreamRuleHit(ruleId: string): void;
  onRecordCreated(record: TrafficRecord): void;
  onRecordUpdated(record: TrafficRecord): void;
  resolveClientAlias?(ip: string): string | undefined;
}

export interface ProxyEngineOptions {
  readonly bindHost: string;
  readonly port: number;
  readonly dataDir: string;
  readonly blockRemoteLocalhost: boolean;
  readonly maxBodyBytes?: number;
}

interface ActiveStreamHandle {
  readonly recordId: string;
  readonly kind: 'ws' | 'sse';
  send(direction: 'in' | 'out', payload: string): boolean;
  close(req: StreamCloseRequest): void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function collectStream(stream: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

async function writeThrottled(
  res: ServerResponse,
  body: Buffer,
  bandwidthBps?: number
): Promise<void> {
  if (!bandwidthBps || bandwidthBps <= 0 || body.length === 0) {
    res.end(body);
    return;
  }
  const chunkSize = Math.max(1024, Math.min(16384, Math.floor(bandwidthBps / 10)));
  let offset = 0;
  while (offset < body.length && !res.destroyed) {
    const end = Math.min(body.length, offset + chunkSize);
    const slice = body.subarray(offset, end);
    res.write(slice);
    offset = end;
    if (offset < body.length) {
      const waitMs = Math.max(5, Math.round((slice.length / bandwidthBps) * 1000));
      await sleep(waitMs);
    }
  }
  if (!res.destroyed) res.end();
}

export class ProxyEngine {
  readonly options: ProxyEngineOptions;
  readonly ca: CertificateAuthority;
  private readonly hooks: ProxyEngineHooks;
  private readonly activeStreams = new Map<string, ActiveStreamHandle>();

  constructor(options: ProxyEngineOptions, hooks: ProxyEngineHooks) {
    this.options = options;
    this.ca = new CertificateAuthority(options.dataDir);
    this.hooks = hooks;
  }

  identifyClient(remoteAddress: string | undefined, userAgent?: string, overrideClient?: ClientRef): ClientRef {
    if (overrideClient) return overrideClient;
    const ip = normalizeIp(remoteAddress);
    if (isLoopbackIp(ip)) {
      const ua = (userAgent ?? '').toLowerCase();
      let app = 'local';
      if (ua.includes('curl/')) app = 'curl';
      else if (ua.includes('chrome/')) app = 'Chrome';
      else if (ua.includes('safari/') && !ua.includes('chrome/')) app = 'Safari';
      else if (ua.includes('firefox/')) app = 'Firefox';
      else if (ua.includes('node') || ua.includes('undici')) app = 'node';
      else if (ua.includes('okhttp')) app = 'Android';
      return { id: `local:${app}`, kind: 'local', label: `local:${app}` };
    }
    const alias = this.hooks.resolveClientAlias?.(ip);
    const id = `lan:${ip || 'unknown'}`;
    return {
      id,
      kind: 'lan',
      label: alias ? `${alias} (${ip})` : id
    };
  }

  private applyHeaderRules(
    url: string,
    clientId: string,
    headers: Record<string, string | string[]>,
    mutations: RecordMutation[]
  ): Record<string, string | string[]> {
    const next: Record<string, string | string[]> = { ...headers };
    const rules = [...this.hooks.getHeaderRules()]
      .filter((r) => r.enabled)
      .sort((a, b) => a.order - b.order);

    for (const rule of rules) {
      if (!clientMatchesScope(clientId, rule.clientScope)) continue;
      if (!matchUrlPattern(rule.urlPattern, url)) continue;

      const lowerKey = rule.headerName.toLowerCase();
      // Remove any existing casing variant
      for (const existingKey of Object.keys(next)) {
        if (existingKey.toLowerCase() === lowerKey) {
          delete next[existingKey];
        }
      }

      if (rule.operation === 'put' && rule.headerValue !== undefined) {
        next[lowerKey] = rule.headerValue;
        this.hooks.onHeaderRuleHit(rule.id);
        mutations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          kind: 'header',
          summary: `put ${rule.headerName}: ${rule.headerValue}`
        });
      } else if (rule.operation === 'remove') {
        this.hooks.onHeaderRuleHit(rule.id);
        mutations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          kind: 'header',
          summary: `remove ${rule.headerName}`
        });
      }
    }
    return next;
  }

  private findMatchingMock(method: string, url: string, clientId: string): MockRule | null {
    for (const rule of this.hooks.getMocks()) {
      if (!rule.enabled) continue;
      if (!clientMatchesScope(clientId, rule.clientScope)) continue;
      if (!matchMethod(rule.method, method)) continue;
      if (!matchUrlPattern(rule.urlPattern, url)) continue;
      return rule;
    }
    return null;
  }

  private findUpstreamProxy(host: string): UpstreamProxyRule | null {
    for (const rule of this.hooks.getUpstreamProxies()) {
      if (!rule.enabled) continue;
      if (matchHostPattern(rule.hostPattern, host)) return rule;
    }
    return null;
  }

  /**
   * Handles proxied HTTP/1.1 requests (both plain HTTP proxy requests and decrypted MITM HTTPS requests).
   */
  async handleProxyRequest(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: { readonly scheme: 'http' | 'https'; readonly defaultHost?: string; readonly clientIp?: string }
  ): Promise<void> {
    const startedAt = Date.now();
    const rawUrl = req.url ?? '/';
    const hostHeader = req.headers.host ?? ctx.defaultHost ?? '';
    const fullUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `${ctx.scheme}://${hostHeader}${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(fullUrl);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end('proxybro: invalid request URL');
      return;
    }

    const clientIp = ctx.clientIp ?? req.socket.remoteAddress;
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
    const client = this.identifyClient(clientIp, ua);

    if (this.options.blockRemoteLocalhost && (await isBlockedRemoteTarget(clientIp, parsedUrl.hostname))) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      res.end('proxybro: remote clients cannot access host-local services through the proxy');
      return;
    }

    const maxBytes = this.options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    const reqBodyBuf = await collectStream(req);
    const method = (req.method ?? 'GET').toUpperCase();
    const mutations: RecordMutation[] = [];

    const cleanReqHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined && !k.toLowerCase().startsWith('proxy-')) {
        cleanReqHeaders[k] = v;
      }
    }

    const effectiveHeaders = this.applyHeaderRules(fullUrl, client.id, cleanReqHeaders, mutations);
    const reqContentType = typeof effectiveHeaders['content-type'] === 'string' ? effectiveHeaders['content-type'] : undefined;
    const reqContentEnc = typeof effectiveHeaders['content-encoding'] === 'string' ? effectiveHeaders['content-encoding'] : undefined;

    const recordId = randomUUID();
    const baseRecord: TrafficRecord = {
      id: recordId,
      kind: ctx.scheme,
      method,
      url: fullUrl,
      scheme: parsedUrl.protocol.replace(/:$/, ''),
      host: parsedUrl.host,
      path: parsedUrl.pathname || '/',
      query: parsedUrl.search.startsWith('?') ? parsedUrl.search.slice(1) : '',
      requestHeaders: effectiveHeaders,
      responseHeaders: {},
      ...(reqBodyBuf.length > 0
        ? {
            requestBody: createBodySnapshot(reqBodyBuf, {
              ...(reqContentType ? { contentType: reqContentType } : {}),
              ...(reqContentEnc ? { contentEncoding: reqContentEnc } : {}),
              maxBytes
            })
          }
        : {}),
      client,
      timing: { startedAt, waitingMs: 0, downloadingMs: 0, totalMs: 0 },
      archived: false,
      mutations
    };
    this.hooks.onRecordCreated(baseRecord);

    const networkProfile = this.hooks.getActiveNetworkProfile();
    if (networkProfile) {
      if (networkProfile.offline) {
        mutations.push({
          ruleId: networkProfile.id,
          ruleName: networkProfile.name,
          kind: 'throttle',
          summary: `${networkProfile.name} (offline)`
        });
        const totalMs = Date.now() - startedAt;
        this.hooks.onRecordUpdated({
          ...baseRecord,
          error: `Offline (${networkProfile.name})`,
          timing: { startedAt, waitingMs: totalMs, downloadingMs: 0, totalMs },
          mutations: [...mutations]
        });
        req.socket.destroy();
        return;
      }
      const speedLabel = networkProfile.downloadBps
        ? `, ${Math.round(networkProfile.downloadBps / 1000)} KB/s`
        : '';
      mutations.push({
        ruleId: networkProfile.id,
        ruleName: networkProfile.name,
        kind: 'throttle',
        summary: `${networkProfile.name} (+${networkProfile.latencyMs}ms${speedLabel})`
      });
      if (networkProfile.latencyMs > 0) {
        await sleep(networkProfile.latencyMs);
      }
      if (networkProfile.uploadBps && networkProfile.uploadBps > 0 && reqBodyBuf.length > 0) {
        const uploadDelayMs = Math.min(30_000, Math.round((reqBodyBuf.length / networkProfile.uploadBps) * 1000));
        if (uploadDelayMs > 0) await sleep(uploadDelayMs);
      }
    }

    const mock = this.findMatchingMock(method, fullUrl, client.id);
    if (mock && mock.action === 'block') {
      this.hooks.onMockHit(mock.id);
      mutations.push({
        ruleId: mock.id,
        ruleName: mock.name,
        kind: 'mock',
        summary: 'blocked (network error)'
      });
      if (mock.delayMs) await sleep(mock.delayMs);
      const totalMs = Date.now() - startedAt;
      this.hooks.onRecordUpdated({
        ...baseRecord,
        error: 'Blocked by mock rule',
        timing: { startedAt, waitingMs: totalMs, downloadingMs: 0, totalMs },
        mutations: [...mutations]
      });
      req.socket.destroy();
      return;
    }

    if (mock && mock.action === 'respond') {
      this.hooks.onMockHit(mock.id);
      const status = mock.status ?? 200;
      const respHeaders: Record<string, string> = {
        'content-type': 'application/json; charset=utf-8',
        ...(mock.headers ?? {})
      };
      const bodyBuf = Buffer.from(mock.body ?? '', 'utf8');
      respHeaders['content-length'] = String(bodyBuf.length);

      mutations.push({
        ruleId: mock.id,
        ruleName: mock.name,
        kind: 'mock',
        summary: `mock ${status}${mock.delayMs ? ` (+${mock.delayMs}ms)` : ''}`
      });

      if (mock.delayMs && mock.delayMs > 0) {
        await sleep(mock.delayMs);
      }
      const waitEnd = Date.now();
      res.writeHead(status, respHeaders);
      const effectiveBps = mock.bandwidthBps ?? networkProfile?.downloadBps;
      await writeThrottled(res, bodyBuf, effectiveBps);
      const doneAt = Date.now();

      const mockContentType = respHeaders['content-type'];
      this.hooks.onRecordUpdated({
        ...baseRecord,
        status,
        ...(mockContentType ? { contentType: mockContentType } : {}),
        responseHeaders: respHeaders,
        responseBody: createBodySnapshot(bodyBuf, {
          ...(mockContentType ? { contentType: mockContentType } : {}),
          maxBytes
        }),
        timing: {
          startedAt,
          waitingMs: waitEnd - startedAt,
          downloadingMs: doneAt - waitEnd,
          totalMs: doneAt - startedAt
        },
        mutations: [...mutations]
      });
      return;
    }

    let upstreamUrl = parsedUrl;
    if (mock && mock.action === 'forward' && mock.forwardTo) {
      this.hooks.onMockHit(mock.id);
      const resolved = resolveForwardUrl(fullUrl, mock.forwardTo, mock.urlPattern);
      upstreamUrl = new URL(resolved);
      if (this.options.blockRemoteLocalhost && (await isBlockedRemoteTarget(clientIp, upstreamUrl.hostname))) {
        res.writeHead(403, { 'content-type': 'text/plain' });
        res.end('proxybro: forwardTo target blocked by localhost guard');
        return;
      }
      effectiveHeaders.host = upstreamUrl.host;
      mutations.push({
        ruleId: mock.id,
        ruleName: mock.name,
        kind: 'forward',
        summary: `forwardTo ${resolved}`
      });
    }

    await this.dispatchUpstream({
      baseRecord,
      upstreamUrl,
      method,
      headers: effectiveHeaders,
      body: reqBodyBuf,
      res,
      startedAt,
      mutations,
      networkProfile,
      maxBytes
    });
  }

  private async dispatchUpstream(params: {
    baseRecord: TrafficRecord;
    upstreamUrl: URL;
    method: string;
    headers: Record<string, string | string[]>;
    body: Buffer;
    res?: ServerResponse;
    startedAt: number;
    mutations: RecordMutation[];
    networkProfile: NetworkProfile | null;
    maxBytes: number;
  }): Promise<TrafficRecord> {
    const { baseRecord, upstreamUrl, method, headers, body, res, startedAt, mutations, networkProfile, maxBytes } =
      params;
    const upstreamProxy = this.findUpstreamProxy(upstreamUrl.hostname);
    const failoverRelay = this.hooks.getFailoverRelay?.();
    const rawHopHeader = Object.entries(headers).find(([k]) => k.toLowerCase() === 'x-proxybro-relay-hop')?.[1];
    const currentHop = Number(Array.isArray(rawHopHeader) ? rawHopHeader[0] : rawHopHeader) || 0;

    const isSelfRelayTarget = (targetUrl: string): boolean => {
      try {
        const u = new URL(targetUrl);
        const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
        const samePort = port === this.options.port;
        const host = u.hostname.toLowerCase();
        const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === this.options.bindHost.toLowerCase();
        return samePort && isLocal;
      } catch {
        return true;
      }
    };

    const relayTargets: readonly RelayServerTarget[] =
      failoverRelay?.enabled && currentHop < 3
        ? failoverRelay.targets.filter((t) => t.enabled && !isSelfRelayTarget(t.url))
        : [];

    const doRequest = (useProxyUrl?: string, relayIndex = -1): Promise<TrafficRecord> =>
      new Promise((resolve) => {
        const isHttps = upstreamUrl.protocol === 'https:';
        const outboundHeaders: Record<string, string | string[]> = {
          ...headers,
          host: upstreamUrl.host,
          ...(relayIndex >= 0 ? { 'x-proxybro-relay-hop': String(currentHop + 1) } : {})
        };

        const handleAttemptError = async (err: Error) => {
          if (relayIndex < 0 && upstreamProxy && upstreamProxy.mode === 'fallback' && !useProxyUrl) {
            resolve(await doRequest(upstreamProxy.proxyUrl, -1));
            return;
          }
          if (failoverRelay?.enabled && failoverRelay.onNetworkError && relayIndex + 1 < relayTargets.length) {
            const nextTarget = relayTargets[relayIndex + 1]!;
            mutations.push({
              ruleId: nextTarget.id,
              ruleName: nextTarget.name,
              kind: 'forward',
              summary: `failover relay (${err.message}) → ${nextTarget.name} (${nextTarget.url})`
            });
            resolve(await doRequest(nextTarget.url, relayIndex + 1));
            return;
          }
          const doneAt = Date.now();
          if (res && !res.destroyed && !res.headersSent) {
            res.writeHead(502, { 'content-type': 'text/plain' });
            res.end(`proxybro upstream error: ${err.message}`);
          }
          const failed: TrafficRecord = {
            ...baseRecord,
            error: err.message,
            timing: {
              startedAt,
              waitingMs: doneAt - startedAt,
              downloadingMs: 0,
              totalMs: doneAt - startedAt
            },
            mutations: [...mutations]
          };
          this.hooks.onRecordUpdated(failed);
          resolve(failed);
        };

        const attachResponseHandler = (upRes: IncomingMessage) => {
          const waitEnd = Date.now();
          const status = upRes.statusCode ?? 200;
          const respHeaders: Record<string, string | string[]> = {};
          for (const [k, v] of Object.entries(upRes.headers)) {
            if (v !== undefined) respHeaders[k] = v;
          }
          const ct = typeof upRes.headers['content-type'] === 'string' ? upRes.headers['content-type'] : undefined;
          const ce =
            typeof upRes.headers['content-encoding'] === 'string' ? upRes.headers['content-encoding'] : undefined;

          // Failover relay on 5xx if enabled and a peer proxy server is available
          if (
            !ct?.toLowerCase().includes('text/event-stream') &&
            status >= 500 &&
            failoverRelay?.enabled &&
            failoverRelay.on5xx &&
            relayIndex + 1 < relayTargets.length
          ) {
            upRes.resume();
            const nextTarget = relayTargets[relayIndex + 1]!;
            mutations.push({
              ruleId: nextTarget.id,
              ruleName: nextTarget.name,
              kind: 'forward',
              summary: `failover relay (HTTP ${status}) → ${nextTarget.name} (${nextTarget.url})`
            });
            void doRequest(nextTarget.url, relayIndex + 1).then(resolve);
            return;
          }

          // Handle Server-Sent Events (SSE) as live stream
          if (ct?.toLowerCase().includes('text/event-stream')) {
            if (res && !res.headersSent) {
              res.writeHead(status, respHeaders);
            }
            const frames: StreamFrame[] = [];
            let sseRecord: TrafficRecord = {
              ...baseRecord,
              kind: 'sse',
              status,
              ...(ct ? { contentType: ct } : {}),
              responseHeaders: respHeaders,
              frames,
              streamState: 'open',
              timing: {
                startedAt,
                waitingMs: waitEnd - startedAt,
                downloadingMs: 0,
                totalMs: waitEnd - startedAt
              },
              mutations: [...mutations]
            };
            this.hooks.onRecordUpdated(sseRecord);

            const handle: ActiveStreamHandle = {
              recordId: baseRecord.id,
              kind: 'sse',
              send: (_direction, payload) => {
                if (!res || res.destroyed) return false;
                const wire = payload.endsWith('\n\n') ? payload : `data: ${payload}\n\n`;
                res.write(wire);
                frames.push({
                  id: randomUUID(),
                  timestamp: Date.now(),
                  direction: 'in',
                  opcode: 'sse',
                  data: payload
                });
                sseRecord = { ...sseRecord, frames: [...frames] };
                this.hooks.onRecordUpdated(sseRecord);
                return true;
              },
              close: (closeReq) => {
                mutations.push({
                  ruleId: 'manual',
                  kind: 'stream_close',
                  summary: `closed (${closeReq.mode})`
                });
                upRes.destroy();
                if (res) {
                  if (closeReq.mode === 'tcp_reset') {
                    res.socket?.resetAndDestroy();
                  } else {
                    res.end();
                  }
                }
                sseRecord = { ...sseRecord, streamState: 'closed', mutations: [...mutations] };
                this.hooks.onRecordUpdated(sseRecord);
                this.activeStreams.delete(baseRecord.id);
              }
            };
            this.activeStreams.set(baseRecord.id, handle);

            let sseBuf = '';
            upRes.on('data', async (chunk: Buffer) => {
              sseBuf += chunk.toString('utf8');
              const parts = sseBuf.split('\n\n');
              sseBuf = parts.pop() ?? '';
              for (const rawEvent of parts) {
                const { text, dropped, frameMutations } = await this.applyStreamRules(
                  baseRecord.url,
                  baseRecord.client.id,
                  'in',
                  rawEvent
                );
                if (frameMutations.length > 0) mutations.push(...frameMutations);
                frames.push({
                  id: randomUUID(),
                  timestamp: Date.now(),
                  direction: 'in',
                  opcode: 'sse',
                  data: text,
                  ...(frameMutations.length > 0 ? { mutations: frameMutations } : {})
                });
                if (!dropped && res && !res.destroyed) {
                  res.write(`${text}\n\n`);
                }
                sseRecord = {
                  ...sseRecord,
                  frames: [...frames],
                  mutations: [...mutations],
                  timing: {
                    startedAt,
                    waitingMs: waitEnd - startedAt,
                    downloadingMs: Date.now() - waitEnd,
                    totalMs: Date.now() - startedAt
                  }
                };
                this.hooks.onRecordUpdated(sseRecord);
              }
            });

            upRes.on('end', () => {
              if (res && !res.destroyed) res.end();
              this.activeStreams.delete(baseRecord.id);
              sseRecord = {
                ...sseRecord,
                streamState: 'closed',
                timing: {
                  startedAt,
                  waitingMs: waitEnd - startedAt,
                  downloadingMs: Date.now() - waitEnd,
                  totalMs: Date.now() - startedAt
                }
              };
              this.hooks.onRecordUpdated(sseRecord);
              resolve(sseRecord);
            });
            return;
          }

          const chunks: Buffer[] = [];
          upRes.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
          });
          upRes.on('end', async () => {
            const rawResp = Buffer.concat(chunks);
            if (res && !res.destroyed) {
              res.writeHead(status, respHeaders);
              await writeThrottled(res, rawResp, networkProfile?.downloadBps);
            }
            const doneAt = Date.now();
            const updated: TrafficRecord = {
              ...baseRecord,
              status,
              ...(upRes.statusMessage ? { statusMessage: upRes.statusMessage } : {}),
              ...(ct ? { contentType: ct } : {}),
              responseHeaders: respHeaders,
              ...(rawResp.length > 0
                ? {
                    responseBody: createBodySnapshot(rawResp, {
                      ...(ct ? { contentType: ct } : {}),
                      ...(ce ? { contentEncoding: ce } : {}),
                      maxBytes
                    })
                  }
                : {}),
              timing: {
                startedAt,
                waitingMs: waitEnd - startedAt,
                downloadingMs: doneAt - waitEnd,
                totalMs: doneAt - startedAt
              },
              mutations: [...mutations]
            };
            this.hooks.onRecordUpdated(updated);
            resolve(updated);
          });
        };

        // HTTPS via peer HTTP proxy tunnel (CONNECT)
        if (useProxyUrl && isHttps) {
          const proxyParsed = new URL(useProxyUrl);
          const connectReq = http.request({
            hostname: proxyParsed.hostname,
            port: Number(proxyParsed.port || (proxyParsed.protocol === 'https:' ? 443 : 80)),
            method: 'CONNECT',
            path: `${upstreamUrl.hostname}:${upstreamUrl.port || 443}`
          });
          connectReq.on('connect', (connectRes, tunnelSocket) => {
            if (connectRes.statusCode !== 200) {
              tunnelSocket.destroy();
              void handleAttemptError(new Error(`Peer proxy CONNECT failed: ${connectRes.statusCode ?? 502}`));
              return;
            }
            const tlsSocket = tls.connect({
              socket: tunnelSocket,
              servername: upstreamUrl.hostname,
              rejectUnauthorized: false
            });
            const upReq = https.request(
              {
                hostname: upstreamUrl.hostname,
                port: Number(upstreamUrl.port || 443),
                path: `${upstreamUrl.pathname}${upstreamUrl.search}`,
                method,
                headers: outboundHeaders,
                createConnection: () => tlsSocket
              },
              attachResponseHandler
            );
            upReq.on('error', (err) => {
              void handleAttemptError(err);
            });
            if (body.length > 0) upReq.write(body);
            upReq.end();
          });
          connectReq.on('error', (err) => {
            void handleAttemptError(err);
          });
          connectReq.end();
          return;
        }

        let reqModule: typeof http | typeof https = isHttps ? https : http;
        let reqOptions: http.RequestOptions;
        if (useProxyUrl && !isHttps) {
          const proxyParsed = new URL(useProxyUrl);
          reqModule = http;
          reqOptions = {
            hostname: proxyParsed.hostname,
            port: Number(proxyParsed.port || 80),
            path: upstreamUrl.toString(),
            method,
            headers: outboundHeaders
          };
        } else {
          reqOptions = {
            hostname: upstreamUrl.hostname,
            port: Number(upstreamUrl.port || (isHttps ? 443 : 80)),
            path: `${upstreamUrl.pathname}${upstreamUrl.search}`,
            method,
            headers: outboundHeaders
          };
        }

        const upReq = reqModule.request(reqOptions, attachResponseHandler);
        upReq.on('error', (err) => {
          void handleAttemptError(err);
        });
        if (body.length > 0) upReq.write(body);
        upReq.end();
      });

    return doRequest(upstreamProxy?.mode === 'always' ? upstreamProxy.proxyUrl : undefined, -1);
  }

  /**
   * Resends a captured request (as-is or edited with URL, query params, headers, method, or body overrides),
   * preserving original client attribution.
   */
  async resendRequest(
    original: TrafficRecord,
    overrides: {
      readonly method?: string;
      readonly url?: string;
      readonly query?: Record<string, string>;
      readonly headers?: Record<string, string | string[]>;
      readonly body?: string;
      readonly callerClientIp?: string;
    } = {}
  ): Promise<TrafficRecord> {
    const startedAt = Date.now();
    const method = (overrides.method ?? original.method).toUpperCase();
    const parsed = new URL(overrides.url ?? original.url);
    if (overrides.query) {
      for (const [k, v] of Object.entries(overrides.query)) {
        if (k.trim()) parsed.searchParams.set(k, v);
      }
    }
    const url = parsed.toString();
    if (
      this.options.blockRemoteLocalhost &&
      overrides.callerClientIp &&
      (await isBlockedRemoteTarget(overrides.callerClientIp, parsed.hostname))
    ) {
      throw new Error('proxybro: remote resend target blocked by localhost SSRF guard');
    }
    const rawHeaders = overrides.headers ?? original.requestHeaders;
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(rawHeaders)) {
      const lk = k.toLowerCase();
      // Drop stale Host / Content-Length when URL or body is edited so upstream receives accurate values
      if (lk === 'host' || lk === 'content-length') continue;
      headers[k] = v;
    }
    headers['host'] = parsed.host;
    const bodyBuf =
      overrides.body !== undefined
        ? Buffer.from(overrides.body, 'utf8')
        : original.requestBody
          ? Buffer.from(original.requestBody.content, original.requestBody.encoding === 'base64' ? 'base64' : 'utf8')
          : Buffer.alloc(0);

    const mutations: RecordMutation[] = [];
    const effectiveHeaders = this.applyHeaderRules(url, original.client.id, headers, mutations);
    const maxBytes = this.options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

    const recordId = randomUUID();
    const baseRecord: TrafficRecord = {
      id: recordId,
      kind: (parsed.protocol.replace(/:$/, '') === 'https' ? 'https' : 'http') as TrafficKind,
      method,
      url,
      scheme: parsed.protocol.replace(/:$/, ''),
      host: parsed.host,
      path: parsed.pathname || '/',
      query: parsed.search.startsWith('?') ? parsed.search.slice(1) : '',
      requestHeaders: effectiveHeaders,
      responseHeaders: {},
      ...(bodyBuf.length > 0 ? { requestBody: createBodySnapshot(bodyBuf, { maxBytes }) } : {}),
      client: original.client,
      timing: { startedAt, waitingMs: 0, downloadingMs: 0, totalMs: 0 },
      archived: false,
      mutations
    };
    this.hooks.onRecordCreated(baseRecord);

    const mock = this.findMatchingMock(method, url, original.client.id);
    if (mock && mock.action === 'respond') {
      this.hooks.onMockHit(mock.id);
      const status = mock.status ?? 200;
      const bodyOut = Buffer.from(mock.body ?? '', 'utf8');
      const respHeaders = { 'content-type': 'application/json; charset=utf-8', ...(mock.headers ?? {}) };
      mutations.push({ ruleId: mock.id, ruleName: mock.name, kind: 'mock', summary: `mock ${status}` });
      const doneAt = Date.now();
      const mocked: TrafficRecord = {
        ...baseRecord,
        status,
        contentType: respHeaders['content-type'],
        responseHeaders: respHeaders,
        responseBody: createBodySnapshot(bodyOut, { contentType: respHeaders['content-type'], maxBytes }),
        timing: { startedAt, waitingMs: doneAt - startedAt, downloadingMs: 0, totalMs: doneAt - startedAt },
        mutations: [...mutations]
      };
      this.hooks.onRecordUpdated(mocked);
      return mocked;
    }

    let targetUrl = parsed;
    if (mock && mock.action === 'forward' && mock.forwardTo) {
      this.hooks.onMockHit(mock.id);
      const resolved = resolveForwardUrl(url, mock.forwardTo, mock.urlPattern);
      targetUrl = new URL(resolved);
      mutations.push({ ruleId: mock.id, ruleName: mock.name, kind: 'forward', summary: `forwardTo ${resolved}` });
    }

    return this.dispatchUpstream({
      baseRecord,
      upstreamUrl: targetUrl,
      method,
      headers: effectiveHeaders,
      body: bodyBuf,
      startedAt,
      mutations,
      networkProfile: this.hooks.getActiveNetworkProfile(),
      maxBytes
    });
  }

  private async applyStreamRules(
    url: string,
    clientId: string,
    direction: 'in' | 'out',
    payload: string
  ): Promise<{
    text: string;
    dropped: boolean;
    replyPayload?: string;
    frameMutations: RecordMutation[];
  }> {
    let text = payload;
    let dropped = false;
    let replyPayload: string | undefined;
    const frameMutations: RecordMutation[] = [];

    for (const rule of this.hooks.getStreamRules()) {
      if (!rule.enabled) continue;
      if (rule.direction !== 'both' && rule.direction !== direction) continue;
      if (!clientMatchesScope(clientId, rule.clientScope)) continue;
      if (!matchUrlPattern(rule.urlPattern, url)) continue;
      if (rule.match && !text.includes(rule.match)) continue;

      this.hooks.onStreamRuleHit(rule.id);
      if (rule.action === 'drop') {
        dropped = true;
        frameMutations.push({ ruleId: rule.id, ruleName: rule.name, kind: 'stream_rule', summary: 'drop frame' });
        break;
      } else if (rule.action === 'delay' && rule.delayMs) {
        await sleep(rule.delayMs);
        frameMutations.push({
          ruleId: rule.id,
          ruleName: rule.name,
          kind: 'stream_rule',
          summary: `delay ${rule.delayMs}ms`
        });
      } else if (rule.action === 'replace' && rule.replacement !== undefined) {
        text = rule.match ? text.replaceAll(rule.match, rule.replacement) : rule.replacement;
        frameMutations.push({ ruleId: rule.id, ruleName: rule.name, kind: 'stream_rule', summary: 'replace frame' });
      } else if (rule.action === 'reply' && rule.replyPayload !== undefined) {
        replyPayload = rule.replyPayload;
        frameMutations.push({ ruleId: rule.id, ruleName: rule.name, kind: 'stream_rule', summary: 'reply frame' });
      }
    }

    return { text, dropped, ...(replyPayload !== undefined ? { replyPayload } : {}), frameMutations };
  }

  /**
   * Handles HTTP/HTTPS WebSocket Upgrade requests with full bidirectional frame interception.
   */
  async handleWebSocketUpgrade(
    req: IncomingMessage,
    clientSocket: Socket,
    head: Buffer,
    ctx: { readonly scheme: 'ws' | 'wss'; readonly defaultHost?: string; readonly clientIp?: string }
  ): Promise<void> {
    const startedAt = Date.now();
    const hostHeader = req.headers.host ?? ctx.defaultHost ?? '';
    const rawPath = req.url ?? '/';
    let fullUrl: string;
    if (/^(https?|wss?):\/\//i.test(rawPath)) {
      const abs = new URL(rawPath);
      fullUrl = `${ctx.scheme}://${abs.host}${abs.pathname}${abs.search}`;
    } else {
      fullUrl = `${ctx.scheme}://${hostHeader}${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
    }
    const parsed = new URL(fullUrl);
    const clientIp = ctx.clientIp ?? clientSocket.remoteAddress;

    if (this.options.blockRemoteLocalhost && (await isBlockedRemoteTarget(clientIp, parsed.hostname))) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSocket.destroy();
      return;
    }

    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
    const client = this.identifyClient(clientIp, ua);
    const recordId = randomUUID();
    const frames: StreamFrame[] = [];
    const mutations: RecordMutation[] = [];

    let record: TrafficRecord = {
      id: recordId,
      kind: 'ws',
      method: 'GET',
      url: fullUrl,
      scheme: ctx.scheme,
      host: parsed.host,
      path: parsed.pathname || '/',
      query: parsed.search.startsWith('?') ? parsed.search.slice(1) : '',
      status: 101,
      requestHeaders: req.headers as Record<string, string | string[]>,
      responseHeaders: {},
      frames,
      streamState: 'open',
      client,
      timing: { startedAt, waitingMs: 0, downloadingMs: 0, totalMs: 0 },
      archived: false,
      mutations
    };
    this.hooks.onRecordCreated(record);

    const port = Number(parsed.port || (ctx.scheme === 'wss' ? 443 : 80));
    const upstreamSocket: Socket =
      ctx.scheme === 'wss'
        ? tls.connect({ host: parsed.hostname, port, servername: parsed.hostname })
        : net.connect({ host: parsed.hostname, port });

    const reqLines = [`GET ${parsed.pathname}${parsed.search} HTTP/1.1`];
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      reqLines.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
    }
    reqLines.push('', '');

    let handshakeDone = false;
    let handshakeBuf = Buffer.alloc(0);
    const clientDecoder = new WsFrameDecoder();
    const serverDecoder = new WsFrameDecoder();

    const handle: ActiveStreamHandle = {
      recordId,
      kind: 'ws',
      send: (direction, payload) => {
        const frameBuf = encodeWsFrame({
          opcode: 0x01,
          payload: Buffer.from(payload, 'utf8'),
          masked: direction === 'out'
        });
        const target = direction === 'out' ? upstreamSocket : clientSocket;
        if (target.destroyed) return false;
        target.write(frameBuf);
        frames.push({
          id: randomUUID(),
          timestamp: Date.now(),
          direction,
          opcode: 'text',
          data: payload
        });
        record = { ...record, frames: [...frames] };
        this.hooks.onRecordUpdated(record);
        return true;
      },
      close: (closeReq) => {
        mutations.push({
          ruleId: 'manual',
          kind: 'stream_close',
          summary:
            closeReq.mode === 'ws_close'
              ? `ws_close ${closeReq.code ?? 1000} ${closeReq.reason ?? ''}`.trim()
              : 'tcp_reset'
        });
        if (closeReq.mode === 'ws_close') {
          if (!clientSocket.destroyed) {
            clientSocket.write(encodeWsCloseFrame(closeReq.code ?? 1000, closeReq.reason ?? '', false));
            clientSocket.end();
          }
          if (!upstreamSocket.destroyed) {
            upstreamSocket.write(encodeWsCloseFrame(closeReq.code ?? 1000, closeReq.reason ?? '', true));
            upstreamSocket.end();
          }
        } else {
          clientSocket.resetAndDestroy();
          upstreamSocket.resetAndDestroy();
        }
        record = { ...record, streamState: 'closed', mutations: [...mutations] };
        this.hooks.onRecordUpdated(record);
        this.activeStreams.delete(recordId);
      }
    };
    this.activeStreams.set(recordId, handle);

    const onConnect = () => {
      upstreamSocket.write(reqLines.join('\r\n'));
      if (head.length > 0) upstreamSocket.write(head);
    };

    if (ctx.scheme === 'wss') {
      upstreamSocket.once('secureConnect', onConnect);
    } else {
      upstreamSocket.once('connect', onConnect);
    }

    upstreamSocket.on('data', async (chunk: Buffer) => {
      if (!handshakeDone) {
        handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
        const idx = handshakeBuf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        handshakeDone = true;
        const headerBlock = handshakeBuf.subarray(0, idx + 4);
        const rest = handshakeBuf.subarray(idx + 4);
        clientSocket.write(headerBlock);
        record = {
          ...record,
          timing: { ...record.timing, waitingMs: Date.now() - startedAt, totalMs: Date.now() - startedAt }
        };
        this.hooks.onRecordUpdated(record);
        if (rest.length > 0) upstreamSocket.emit('data', rest);
        return;
      }

      for (const frame of serverDecoder.push(chunk)) {
        const opcodeName = frame.opcode === 1 ? 'text' : frame.opcode === 2 ? 'binary' : frame.opcode === 8 ? 'close' : 'pong';
        const dataText = frame.opcode === 1 ? frame.payload.toString('utf8') : frame.payload.toString('base64');
        const { text, dropped, replyPayload, frameMutations } = await this.applyStreamRules(
          fullUrl,
          client.id,
          'in',
          dataText
        );
        if (frameMutations.length > 0) mutations.push(...frameMutations);
        frames.push({
          id: randomUUID(),
          timestamp: Date.now(),
          direction: 'in',
          opcode: opcodeName,
          data: text,
          ...(frameMutations.length > 0 ? { mutations: frameMutations } : {})
        });
        if (!dropped && !clientSocket.destroyed) {
          const outPayload = frame.opcode === 1 ? Buffer.from(text, 'utf8') : frame.payload;
          clientSocket.write(encodeWsFrame({ opcode: frame.opcode, payload: outPayload, masked: false, fin: frame.fin }));
        }
        if (replyPayload !== undefined && !upstreamSocket.destroyed) {
          upstreamSocket.write(
            encodeWsFrame({ opcode: 0x01, payload: Buffer.from(replyPayload, 'utf8'), masked: true })
          );
        }
        record = { ...record, frames: [...frames], mutations: [...mutations] };
        this.hooks.onRecordUpdated(record);
      }
    });

    clientSocket.on('data', async (chunk: Buffer) => {
      if (!handshakeDone) return;
      for (const frame of clientDecoder.push(chunk)) {
        const opcodeName = frame.opcode === 1 ? 'text' : frame.opcode === 2 ? 'binary' : frame.opcode === 8 ? 'close' : 'ping';
        const dataText = frame.opcode === 1 ? frame.payload.toString('utf8') : frame.payload.toString('base64');
        const { text, dropped, replyPayload, frameMutations } = await this.applyStreamRules(
          fullUrl,
          client.id,
          'out',
          dataText
        );
        if (frameMutations.length > 0) mutations.push(...frameMutations);
        frames.push({
          id: randomUUID(),
          timestamp: Date.now(),
          direction: 'out',
          opcode: opcodeName,
          data: text,
          ...(frameMutations.length > 0 ? { mutations: frameMutations } : {})
        });
        if (!dropped && !upstreamSocket.destroyed) {
          const outPayload = frame.opcode === 1 ? Buffer.from(text, 'utf8') : frame.payload;
          upstreamSocket.write(encodeWsFrame({ opcode: frame.opcode, payload: outPayload, masked: true, fin: frame.fin }));
        }
        if (replyPayload !== undefined && !clientSocket.destroyed) {
          clientSocket.write(
            encodeWsFrame({ opcode: 0x01, payload: Buffer.from(replyPayload, 'utf8'), masked: false })
          );
        }
        record = { ...record, frames: [...frames], mutations: [...mutations] };
        this.hooks.onRecordUpdated(record);
      }
    });

    const finalize = () => {
      this.activeStreams.delete(recordId);
      if (record.streamState !== 'closed') {
        record = {
          ...record,
          streamState: 'closed',
          timing: { ...record.timing, totalMs: Date.now() - startedAt }
        };
        this.hooks.onRecordUpdated(record);
      }
    };

    clientSocket.on('close', () => {
      upstreamSocket.destroy();
      finalize();
    });
    upstreamSocket.on('close', () => {
      clientSocket.destroy();
      finalize();
    });
    clientSocket.on('error', () => upstreamSocket.destroy());
    upstreamSocket.on('error', () => clientSocket.destroy());
  }

  /**
   * Handles HTTPS CONNECT tunnels by presenting a dynamically signed leaf certificate
   * for the target host and feeding decrypted HTTP/1.1 & WSS traffic back through the engine.
   */
  async handleConnect(req: IncomingMessage, clientSocket: Socket, head: Buffer): Promise<void> {
    const authority = (req.url ?? '').trim();
    let hostname = '';
    let targetPort = 443;
    try {
      const parsedAuthority = new URL(`https://${authority}`);
      hostname = parsedAuthority.hostname.replace(/^\[|\]$/g, '');
      targetPort = Number(parsedAuthority.port || 443);
    } catch {
      hostname = '';
    }
    const clientIp = req.socket.remoteAddress;

    if (!hostname) {
      clientSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      clientSocket.destroy();
      return;
    }

    if (this.options.blockRemoteLocalhost && (await isBlockedRemoteTarget(clientIp, hostname))) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSocket.destroy();
      return;
    }

    const pair = this.ca.getCertForHost(hostname);
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

    const tlsSocket = new tls.TLSSocket(clientSocket, {
      isServer: true,
      key: pair.keyPem,
      cert: pair.certPem,
      ALPNProtocols: ['http/1.1']
    });

    const defaultHost = targetPort === 443 ? hostname : `${hostname}:${targetPort}`;
    const mitmServer = http.createServer((innerReq, innerRes) => {
      void this.handleProxyRequest(innerReq, innerRes, {
        scheme: 'https',
        defaultHost,
        ...(clientIp ? { clientIp } : {})
      });
    });

    mitmServer.on('upgrade', (innerReq, innerSock, innerHead) => {
      void this.handleWebSocketUpgrade(innerReq, innerSock as Socket, innerHead, {
        scheme: 'wss',
        defaultHost,
        ...(clientIp ? { clientIp } : {})
      });
    });

    mitmServer.emit('connection', tlsSocket);
    if (head.length > 0) {
      tlsSocket.unshift(head);
    }

    tlsSocket.on('error', () => {
      tlsSocket.destroy();
    });
  }

  sendStreamMessage(recordId: string, direction: 'in' | 'out', payload: string): boolean {
    const handle = this.activeStreams.get(recordId);
    if (!handle) return false;
    return handle.send(direction, payload);
  }

  closeStream(recordId: string, req: StreamCloseRequest): boolean {
    const handle = this.activeStreams.get(recordId);
    if (!handle) return false;
    handle.close(req);
    return true;
  }

  listActiveStreamIds(): readonly string[] {
    return [...this.activeStreams.keys()];
  }
}
