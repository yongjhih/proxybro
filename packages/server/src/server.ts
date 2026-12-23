import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import {
  DEFAULT_BIND_HOST,
  DEFAULT_MAX_RECORDS,
  DEFAULT_PORT,
  DEFAULT_PORT_FALLBACK_RANGE,
  decodeViewParams,
  matchesViewFilter,
  rejectUnknownFields,
  runRecipe,
  summarizeSidebar,
  validateFailoverRelayInput,
  validateHeaderRuleInput,
  validateMockRuleInput,
  validateStreamRuleInput,
  type ApiEnvironment,
  type ApiRequestItem,
  type ApiResponseSnapshot,
  type Locale,
  type PasskeyProof,
  type ProxySettings,
  type RecipeName,
  type SecurityPolicy,
  type StreamCloseMode,
  type ViewState,
  type WorkbenchAiSkillName
} from '@proxybro/core';
import { DeviceRegistry, type ConnectedDevice } from '@proxybro/devices';
import { ProxyEngine, isLoopbackIp, normalizeIp, type ProxyEngineOptions } from '@proxybro/proxy';
import {
  WorkbenchStore,
  importWorkbenchSource,
  runApiCollection,
  runApiRequest,
  runWorkbenchAiSkill
} from '@proxybro/workbench';
import { PasskeyAuthManager, safeStringEqual } from './auth.js';
import { handleMcpRequest, isMcpWriteTool, type JsonRpcRequest } from './mcp.js';
import { runTrafficSimulation } from './sim.js';
import { ProxybroStore, type ServerEvent } from './store.js';

export interface ServerConfig {
  readonly bindHost: string;
  readonly port: number;
  readonly dataDir: string;
  readonly maxRecords: number;
  readonly requirePasskeyApproval: boolean;
  readonly defaultLocale: Locale;
  readonly autoIncrementPort?: boolean;
  readonly maxPortAttempts?: number;
  readonly disableUi?: boolean;
  readonly webDistDir?: string;
  readonly onHostAttentionNeeded?: (url: string) => void;
}

export function createDefaultServerConfig(dataDir: string): ServerConfig {
  return {
    bindHost: DEFAULT_BIND_HOST,
    port: DEFAULT_PORT,
    dataDir,
    maxRecords: DEFAULT_MAX_RECORDS,
    requirePasskeyApproval: true,
    defaultLocale: 'en'
  };
}

export function toProxyEngineOptions(config: ServerConfig): ProxyEngineOptions {
  return {
    bindHost: config.bindHost,
    port: config.port,
    dataDir: config.dataDir,
    blockRemoteLocalhost: true
  };
}

export interface ServerRuntimeState {
  readonly config: ServerConfig;
  readonly devices: readonly ConnectedDevice[];
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap on management API JSON bodies

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error('Request JSON payload exceeds 2 MB limit.');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body))
  });
  res.end(body);
}

function getHeaderStr(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

export class ProxybroServer {
  readonly config: ServerConfig;
  readonly store: ProxybroStore;
  readonly workbench: WorkbenchStore;
  readonly auth: PasskeyAuthManager;
  readonly devices: DeviceRegistry;
  readonly engine: ProxyEngine;
  private readonly httpServer: http.Server;
  private readonly sseClients = new Set<{ res: ServerResponse; loopback: boolean }>();
  private actualPort: number;

  constructor(config: ServerConfig) {
    this.config = config;
    this.actualPort = config.port;
    this.store = new ProxybroStore(config.dataDir, config.maxRecords);
    this.workbench = new WorkbenchStore(config.dataDir);
    this.auth = new PasskeyAuthManager(config.dataDir);
    this.devices = new DeviceRegistry();

    this.engine = new ProxyEngine(toProxyEngineOptions(config), {
      getMocks: () => (this.store.getSettings().mocksEnabled === false ? [] : this.store.listMocks()),
      getHeaderRules: () => this.store.listHeaderRules(),
      getStreamRules: () => this.store.listStreamRules(),
      getActiveNetworkProfile: () => this.store.getActiveNetworkProfile(),
      getUpstreamProxies: () => this.store.getSettings().upstreamProxies,
      getFailoverRelay: () => this.store.getSettings().failoverRelay,
      onMockHit: (id) => this.store.incrementMockHit(id),
      onHeaderRuleHit: (id) => this.store.incrementHeaderHit(id),
      onStreamRuleHit: (id) => this.store.incrementStreamHit(id),
      onRecordCreated: (rec) => {
        if (rec.client.kind === 'lan') {
          const ip = rec.client.id.replace(/^lan:/, '');
          this.devices.recordLanClient(ip, this.store.getSettings().security.requireRemoteAuth);
          this.store.emit({ type: 'devices_updated' });
        }
        if (this.store.getSettings().recordingEnabled !== false) {
          this.store.upsertRecord(rec);
        }
      },
      onRecordUpdated: (rec) => {
        if (this.store.getSettings().recordingEnabled !== false) {
          this.store.upsertRecord(rec);
        }
      },
      resolveClientAlias: (ip) => this.devices.getByIp(ip)?.alias
    });

    this.store.subscribe((ev) => this.broadcastSse(ev));

    this.httpServer = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.httpServer.on('connect', (req, sock, head) => {
      void this.engine.handleConnect(req, sock as Socket, head);
    });

    this.httpServer.on('upgrade', (req, sock, head) => {
      void this.engine.handleWebSocketUpgrade(req, sock as Socket, head, { scheme: 'ws' });
    });
  }

  get port(): number {
    return this.actualPort;
  }

  get apiKey(): string {
    return this.store.apiKey;
  }

  async start(): Promise<{ host: string; port: number; requestedPort: number }> {
    const requestedPort = this.config.port;
    const autoIncrement = this.config.autoIncrementPort !== false && requestedPort > 0;
    const maxAttempts = autoIncrement
      ? Math.max(1, this.config.maxPortAttempts ?? DEFAULT_PORT_FALLBACK_RANGE)
      : 1;

    let lastErr: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidatePort = requestedPort === 0 ? 0 : requestedPort + attempt;
      if (candidatePort > 65535) break;
      try {
        await new Promise<void>((resolveStart, rejectStart) => {
          const onError = (err: NodeJS.ErrnoException) => {
            this.httpServer.off('listening', onListening);
            rejectStart(err);
          };
          const onListening = () => {
            this.httpServer.off('error', onError);
            const addr = this.httpServer.address() as AddressInfo;
            this.actualPort = addr.port;
            resolveStart();
          };
          this.httpServer.once('error', onError);
          this.httpServer.once('listening', onListening);
          this.httpServer.listen(candidatePort, this.config.bindHost);
        });
        this.writeRuntimeState();
        return { host: this.config.bindHost, port: this.actualPort, requestedPort };
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'EADDRINUSE' && autoIncrement && attempt + 1 < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr ?? new Error(`Failed to bind proxybro starting at port ${requestedPort}`);
  }

  private get runtimeFilePath(): string {
    return join(this.config.dataDir, 'runtime.json');
  }

  private writeRuntimeState(): void {
    try {
      writeFileSync(
        this.runtimeFilePath,
        `${JSON.stringify({
          host: this.config.bindHost,
          port: this.actualPort,
          requestedPort: this.config.port,
          pid: process.pid,
          startedAt: Date.now()
        }, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // non-fatal
    }
  }

  private clearRuntimeState(): void {
    try {
      if (!existsSync(this.runtimeFilePath)) return;
      const parsed = JSON.parse(readFileSync(this.runtimeFilePath, 'utf8')) as {
        pid?: number;
        port?: number;
      };
      if (parsed.pid === process.pid && parsed.port === this.actualPort) {
        rmSync(this.runtimeFilePath, { force: true });
      }
    } catch {
      // ignore
    }
  }

  async stop(): Promise<void> {
    this.store.flush();
    this.clearRuntimeState();
    for (const client of this.sseClients) {
      client.res.end();
    }
    this.sseClients.clear();
    this.httpServer.closeAllConnections?.();
    await new Promise<void>((resolveStop) => this.httpServer.close(() => resolveStop()));
  }

  private notifyHostAttention(): void {
    const hasLoopbackViewer = [...this.sseClients].some((c) => c.loopback && !c.res.destroyed);
    if (!hasLoopbackViewer && this.config.onHostAttentionNeeded) {
      const displayHost =
        this.config.bindHost === '0.0.0.0' ||
        this.config.bindHost === '::' ||
        this.config.bindHost === '127.0.0.1' ||
        this.config.bindHost === '::1'
          ? 'localhost'
          : this.config.bindHost;
      this.config.onHostAttentionNeeded(`http://${displayHost}:${this.actualPort}/`);
    }
  }

  private broadcastSse(event: ServerEvent): void {
    if (event.type === 'pair_request' || event.type === 'security_change_request') {
      this.notifyHostAttention();
    }
    if (this.sseClients.size === 0) return;
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of this.sseClients) {
      // Only send host pairing & security-change prompts to loopback host clients
      if ((event.type === 'pair_request' || event.type === 'security_change_request') && !client.loopback) continue;
      if (!client.res.destroyed) {
        client.res.write(payload);
      } else {
        this.sseClients.delete(client);
      }
    }
  }

  private setCors(req: IncomingMessage, res: ServerResponse): void {
    const origin = req.headers.origin;
    if (!origin) return;
    const isAllowed =
      /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin) ||
      origin === 'https://yongjhih.github.io';
    if (isAllowed) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader(
        'access-control-allow-headers',
        'content-type, accept, mcp-session-id, mcp-protocol-version, x-proxybro-key, x-proxybro-session, x-proxybro-write-token, x-proxybro-host-write-token, x-proxybro-pair-secret, authorization'
      );
      res.setHeader('access-control-expose-headers', 'mcp-session-id');
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.setHeader('access-control-allow-private-network', 'true');
      }
    }
  }

  /**
   * Determines whether the request originates from this local machine:
   * loopback TCP socket (`127.0.0.1` / `::1`) AND valid loopback Host header
   * (blocking DNS rebinding) AND either no Origin header, a localhost Origin,
   * or the official hosted proxybro App origin (`https://yongjhih.github.io`).
   * Untrusted cross-site origins (e.g. `https://evil.example`) and any non-loopback
   * network devices always return false and require remote authentication.
   */
  private isLoopbackHostRequest(req: IncomingMessage): boolean {
    if (!isLoopbackIp(req.socket.remoteAddress)) return false;
    const hostHeader = (req.headers.host ?? '').trim().toLowerCase();
    if (hostHeader && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(hostHeader)) {
      return false;
    }
    const origin = req.headers.origin;
    if (!origin) return true;
    return (
      /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin) ||
      origin === 'https://yongjhih.github.io'
    );
  }

  private extractSessionToken(req: IncomingMessage): string | undefined {
    return getHeaderStr(req, 'x-proxybro-session');
  }

  private extractApiKey(req: IncomingMessage): string | undefined {
    const direct = getHeaderStr(req, 'x-proxybro-key');
    if (direct) return direct;
    const auth = getHeaderStr(req, 'authorization');
    if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return undefined;
  }

  private checkReadAuth(req: IncomingMessage): {
    readonly authorized: boolean;
    readonly isLoopback: boolean;
    readonly sessionToken?: string;
    readonly authMode: 'loopback' | 'passkey-session' | 'api-key' | 'open' | 'none';
  } {
    const isLoopback = this.isLoopbackHostRequest(req);
    if (isLoopback) {
      return { authorized: true, isLoopback: true, authMode: 'loopback' };
    }

    const policy = this.store.getSettings().security;
    const sessionToken = this.extractSessionToken(req);
    if (sessionToken && this.auth.validateSession(sessionToken)) {
      return { authorized: true, isLoopback: false, sessionToken, authMode: 'passkey-session' };
    }

    const providedKey = this.extractApiKey(req);
    if (safeStringEqual(providedKey, this.store.apiKey)) {
      return { authorized: true, isLoopback: false, authMode: 'api-key' };
    }

    if (!policy.requireRemoteAuth) {
      return { authorized: true, isLoopback: false, authMode: 'open' };
    }

    return { authorized: false, isLoopback: false, authMode: 'none' };
  }

  /**
   * Enforces write authorization:
   * - Localhost browser writes require ONE Host Passkey verification (cached via
   *   `x-proxybro-host-write-token` for `hostWriteGraceSeconds`), while localhost
   *   reads never require authentication.
   * - Localhost non-browser CLI/automation scripts (no browser Origin header) work directly.
   * - Non-loopback clients require fresh Client Passkey verification when
   *   `security.requireWritePasskey` is active.
   */
  private checkWriteAuth(req: IncomingMessage, res: ServerResponse): boolean {
    const authState = this.checkReadAuth(req);
    if (!authState.authorized) {
      sendJson(res, 401, {
        error: 'REMOTE_AUTH_REQUIRED',
        reason: 'Remote clients must complete mutual passkey pairing or present a valid API key.'
      });
      return false;
    }

    const policy = this.store.getSettings().security;

    if (authState.isLoopback) {
      const isBrowserRequest = Boolean(req.headers.origin);
      if (isBrowserRequest && policy.requireLoopbackWritePasskey) {
        const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
        if (!this.auth.consumeHostWriteToken(hostToken, policy, { isSecurityWrite: false })) {
          sendJson(res, 403, {
            error: 'HOST_PASSKEY_REQUIRED',
            challengeRequired: true,
            reason: 'Localhost writes require one-time Host Passkey verification.'
          });
          return false;
        }
      }
      return true;
    }

    if (!policy.requireWritePasskey) return true;

    const writeToken = getHeaderStr(req, 'x-proxybro-write-token');
    const ok = this.auth.consumeWriteAuthorization({
      ...(authState.sessionToken ? { sessionToken: authState.sessionToken } : {}),
      ...(writeToken ? { writeToken } : {}),
      policy
    });
    if (!ok) {
      sendJson(res, 403, {
        error: 'WRITE_PASSKEY_REQUIRED',
        challengeRequired: true,
        reason: 'Write operations from non-loopback clients require a fresh passkey verification.'
      });
      return false;
    }
    return true;
  }

  private isProxyRequest(req: IncomingMessage): boolean {
    const rawUrl = req.url ?? '/';
    return /^https?:\/\//i.test(rawUrl);
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.isProxyRequest(req)) {
      await this.engine.handleProxyRequest(req, res, { scheme: 'http' });
      return;
    }

    this.setCors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', `http://127.0.0.1:${this.actualPort}`);
    const pathname = parsedUrl.pathname;

    // Public CA certificate download (short URLs /ca, /ca.pem, /ca.crt + /api/ca.pem)
    if (
      req.method === 'GET' &&
      (pathname === '/api/ca.pem' || pathname === '/ca' || pathname === '/ca.pem' || pathname === '/ca.crt')
    ) {
      const pem = this.engine.ca.getRootCertPem();
      const filename = pathname === '/ca.crt' ? 'proxybro-ca.crt' : 'proxybro-ca.pem';
      res.writeHead(200, {
        'content-type': 'application/x-x509-ca-cert',
        'content-disposition': `attachment; filename="${filename}"`
      });
      res.end(pem);
      return;
    }

    // Streamable HTTP MCP Endpoints (works directly with `claude mcp add`, `codex mcp add`, `gemini mcp add`, etc. — no CLI/skill install required)
    if (pathname === '/mcp' || pathname === '/app/mcp') {
      const authState = this.checkReadAuth(req);
      if (!authState.authorized) {
        sendJson(res, 401, { error: 'Unauthorized: remote authentication required' });
        return;
      }
      if (req.method === 'DELETE') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST, DELETE, OPTIONS');
        sendJson(res, 405, { error: 'MCP Streamable HTTP endpoint accepts POST (JSON-RPC) and DELETE' });
        return;
      }
      try {
        const rawBody = await readJsonBody(req);
        const rpcReq = rawBody as unknown as JsonRpcRequest;
        const toolName =
          rpcReq.method === 'tools/call' && rpcReq.params && typeof rpcReq.params.name === 'string'
            ? rpcReq.params.name
            : '';

        if (isMcpWriteTool(toolName) && !this.checkWriteAuth(req, res)) {
          return;
        }

        const rpcRes = await handleMcpRequest(rpcReq, {
          store: this.store,
          workbench: this.workbench,
          engine: this.engine,
          proxyPort: this.actualPort,
          readOnly: pathname === '/app/mcp',
          ...(!authState.isLoopback ? { callerClientIp: normalizeIp(req.socket.remoteAddress) || 'remote' } : {})
        });
        if (rpcRes === null) {
          res.writeHead(202);
          res.end();
          return;
        }
        sendJson(res, 200, rpcRes);
      } catch (err) {
        sendJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' }
        });
      }
      return;
    }

    // Management HTTP API
    if (pathname.startsWith('/api/')) {
      await this.handleApiRoute(req, res, parsedUrl);
      return;
    }

    // Headless mode (`--no-ui`): disable static Web App endpoints while keeping proxy, /ca, /api/*, and /mcp active
    if (this.config.disableUi) {
      sendJson(res, 404, {
        error: 'Web App UI is disabled (--no-ui). Proxy, /ca, /api/*, and /mcp remain active.'
      });
      return;
    }

    // Redirect browser HTML navigation from raw loopback IP (127.0.0.1 / [::1]) to localhost
    // because WebAuthn Passkey strictly forbids IP literals as RP ID ("This is an invalid domain.").
    const hostHeader = (req.headers.host ?? '').trim().toLowerCase();
    const isLoopbackIpHost = /^(127\.0\.0\.1|\[::1\])(:\d+)?$/.test(hostHeader);
    const acceptsHtml = (req.headers.accept ?? '').includes('text/html');
    if (req.method === 'GET' && isLoopbackIpHost && acceptsHtml && (pathname === '/' || pathname.endsWith('.html'))) {
      const target = `http://localhost:${this.actualPort}${req.url ?? '/'}`;
      res.writeHead(302, { location: target });
      res.end();
      return;
    }

    // Static Web App hosting
    this.serveStaticApp(pathname, res);
  }

  private async handleApiRoute(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const pathname = url.pathname;
    const method = (req.method ?? 'GET').toUpperCase();
    const isLoopback = this.isLoopbackHostRequest(req);
    const clientIp = normalizeIp(req.socket.remoteAddress) || 'unknown';

    try {
      // Public health & auth status probe
      if (method === 'GET' && pathname === '/api/health') {
        const authState = this.checkReadAuth(req);
        const policy = this.store.getSettings().security;
        const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
        sendJson(res, 200, {
          ok: true,
          version: '0.1.1',
          host: this.config.bindHost,
          port: this.actualPort,
          isLoopback,
          authorized: authState.authorized,
          hostWriteAuthorized: isLoopback && this.auth.hasValidHostWriteToken(hostToken),
          hasRegisteredDevices: this.auth.listRegisteredDevices().length > 0,
          authMode: authState.authMode,
          security: policy,
          recordCount: this.store.listRecords().length,
          activeStreams: this.engine.listActiveStreamIds().length,
          ...(isLoopback ? { apiKey: this.store.apiKey } : {})
        });
        return;
      }

      // === 1-Step Client Passkey Reconnect for Already-Registered Remote Devices ===
      if (method === 'POST' && pathname === '/api/auth/reconnect/start') {
        return sendJson(res, 200, { ok: true, ...this.auth.createReconnectChallenge() });
      }

      if (method === 'POST' && pathname === '/api/auth/reconnect/verify') {
        const body = await readJsonBody(req);
        const result = this.auth.verifyReconnectChallenge({
          challengeId: String(body.challengeId ?? ''),
          proof: body.proof as PasskeyProof,
          clientIp,
          policy: this.store.getSettings().security
        });
        if (!result.ok) return sendJson(res, 403, result);
        return sendJson(res, 200, result);
      }

      // === Mutual Passkey Pairing Endpoints ===
      if (method === 'POST' && pathname === '/api/auth/pair/start') {
        const body = await readJsonBody(req);
        const label = typeof body.clientLabel === 'string' ? body.clientLabel : `Device (${clientIp})`;
        const started = this.auth.startPairing(label, clientIp);
        this.store.emit({ type: 'pair_request', pairing: started.pairing });
        return sendJson(res, 201, { pairing: started.pairing, pollSecret: started.pollSecret });
      }

      if (method === 'GET' && pathname === '/api/auth/pair/pending') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Pending pairing requests are strictly accessible from the loopback host App.'
          });
        }
        return sendJson(res, 200, { pairings: this.auth.listPendingPairings() });
      }

      const pairMatch = /^\/api\/auth\/pair\/([^/]+)\/(status|host-approve|client-verify)$/.exec(pathname);
      if (pairMatch) {
        const pairId = decodeURIComponent(pairMatch[1]!);
        const action = pairMatch[2]!;
        const pollSecret = getHeaderStr(req, 'x-proxybro-pair-secret');

        if (method === 'GET' && action === 'status') {
          const st = this.auth.getPairingStatus(pairId, pollSecret);
          if (!st.ok) return sendJson(res, st.status, { error: st.reason });
          return sendJson(res, 200, {
            pairing: st.pairing,
            ...(st.sessionToken ? { sessionToken: st.sessionToken } : {}),
            ...(st.session ? { session: st.session } : {})
          });
        }

        if (method === 'POST' && action === 'host-approve') {
          if (!isLoopback) {
            return sendJson(res, 403, {
              error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
              reason: 'Host passkey approval is strictly allowed only on the loopback proxy server.'
            });
          }
          const body = await readJsonBody(req);
          const result = this.auth.hostDecidePairing({
            pairId,
            approve: body.approve !== false,
            ...(body.proof ? { proof: body.proof as PasskeyProof } : {}),
            policy: this.store.getSettings().security
          });
          if (!result.ok) return sendJson(res, 400, result);
          this.store.emit({ type: 'pair_updated', pairing: result.pairing });
          return sendJson(res, 200, { pairing: result.pairing });
        }

        if (method === 'POST' && action === 'client-verify') {
          const body = await readJsonBody(req);
          const result = this.auth.clientVerifyPairing({
            pairId,
            ...(pollSecret ? { pollSecret } : {}),
            proof: body.proof as PasskeyProof,
            policy: this.store.getSettings().security
          });
          if (!result.ok) return sendJson(res, 400, result);
          this.store.emit({ type: 'pair_updated', pairing: result.pairing });
          return sendJson(res, 200, {
            pairing: result.pairing,
            ...(result.sessionToken ? { sessionToken: result.sessionToken } : {})
          });
        }
      }

      // === All remaining /api/* routes require authentication ===
      const authState = this.checkReadAuth(req);
      if (!authState.authorized) {
        return sendJson(res, 401, {
          error: 'REMOTE_AUTH_REQUIRED',
          reason: 'Remote client must complete mutual passkey pairing or present a valid API key.'
        });
      }

      // === Remote Write Passkey Challenge & Verification ===
      if (method === 'POST' && pathname === '/api/auth/write-challenge') {
        if (!authState.sessionToken) {
          return sendJson(res, 400, { error: 'Paired passkey session required for write challenge.' });
        }
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action : 'write';
        const resCh = this.auth.createWriteChallenge(authState.sessionToken, action);
        if (!resCh.ok) return sendJson(res, 401, resCh);
        return sendJson(res, 200, resCh);
      }

      if (method === 'POST' && pathname === '/api/auth/write-verify') {
        if (!authState.sessionToken) {
          return sendJson(res, 401, { error: 'Paired passkey session required.' });
        }
        const body = await readJsonBody(req);
        const resVer = this.auth.verifyWriteChallenge({
          sessionToken: authState.sessionToken,
          challengeId: String(body.challengeId ?? ''),
          proof: body.proof as PasskeyProof,
          policy: this.store.getSettings().security
        });
        if (!resVer.ok) return sendJson(res, 403, resVer);
        return sendJson(res, 200, resVer);
      }

      // === Loopback Host Passkey Challenge & Verification (for Security Writes) ===
      if (method === 'POST' && pathname === '/api/auth/host-challenge') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_HOST_APPROVAL',
            reason: 'Host passkey challenges are strictly issued on loopback.'
          });
        }
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action : 'security_write';
        return sendJson(res, 200, { ok: true, ...this.auth.createHostChallenge(action) });
      }

      if (method === 'POST' && pathname === '/api/auth/host-verify') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_HOST_APPROVAL',
            reason: 'Host passkey verification is strictly allowed on loopback.'
          });
        }
        const body = await readJsonBody(req);
        const resVer = this.auth.verifyHostChallenge({
          challengeId: String(body.challengeId ?? ''),
          proof: body.proof as PasskeyProof,
          policy: this.store.getSettings().security
        });
        if (!resVer.ok) return sendJson(res, 403, resVer);
        return sendJson(res, 200, resVer);
      }

      // === Remote Mutual Passkey Security Change Requests ===
      if (method === 'POST' && pathname === '/api/auth/security-change/start') {
        const policy = this.store.getSettings().security;
        if (!policy.allowRemoteSecurityViaMutualPasskey) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Remote security changes are disabled by host policy.'
          });
        }
        if (!authState.sessionToken) {
          return sendJson(res, 401, { error: 'Paired remote passkey session required.' });
        }
        const body = await readJsonBody(req);
        const patch = (body.patch && typeof body.patch === 'object' ? body.patch : {}) as Partial<SecurityPolicy>;
        const action = typeof body.action === 'string' ? body.action : 'update_security_policy';
        const started = this.auth.startSecurityChange({
          sessionToken: authState.sessionToken,
          action,
          patch
        });
        if (!started.ok) return sendJson(res, 400, started);
        this.store.emit({ type: 'security_change_request', change: started.change });
        return sendJson(res, 201, { change: started.change });
      }

      if (method === 'GET' && pathname === '/api/auth/security-change/pending') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_HOST_APPROVAL',
            reason: 'Pending security change requests are strictly accessible from loopback.'
          });
        }
        return sendJson(res, 200, { changes: this.auth.listPendingSecurityChanges() });
      }

      const secChangeMatch = /^\/api\/auth\/security-change\/([^/]+)\/(status|client-verify|host-approve)$/.exec(pathname);
      if (secChangeMatch) {
        const changeId = decodeURIComponent(secChangeMatch[1]!);
        const sub = secChangeMatch[2]!;
        if (method === 'GET' && sub === 'status') {
          const ch = this.auth.getSecurityChange(changeId);
          if (!ch) return sendJson(res, 404, { error: 'Security change request not found' });
          return sendJson(res, 200, { change: ch });
        }
        if (method === 'POST' && sub === 'client-verify') {
          if (!authState.sessionToken) {
            return sendJson(res, 401, { error: 'Paired remote passkey session required.' });
          }
          const body = await readJsonBody(req);
          const result = this.auth.clientVerifySecurityChange({
            changeId,
            sessionToken: authState.sessionToken,
            proof: body.proof as PasskeyProof
          });
          if (!result.ok) return sendJson(res, 400, result);
          if (result.readyToApply) {
            const cur = this.store.getSettings();
            this.store.updateSettings({
              security: { ...cur.security, ...result.change.patch }
            });
          }
          this.store.emit({ type: 'security_change_updated', change: result.change });
          return sendJson(res, 200, { change: result.change, applied: result.readyToApply });
        }
        if (method === 'POST' && sub === 'host-approve') {
          if (!isLoopback) {
            return sendJson(res, 403, {
              error: 'LOOPBACK_ONLY_HOST_APPROVAL',
              reason: 'Host passkey approval for security changes is strictly allowed only on loopback.'
            });
          }
          const body = await readJsonBody(req);
          const result = this.auth.hostDecideSecurityChange({
            changeId,
            approve: body.approve !== false,
            ...(body.proof ? { proof: body.proof as PasskeyProof } : {})
          });
          if (!result.ok) return sendJson(res, 400, result);
          if (result.readyToApply) {
            const cur = this.store.getSettings();
            this.store.updateSettings({
              security: { ...cur.security, ...result.change.patch }
            });
          }
          this.store.emit({ type: 'security_change_updated', change: result.change });
          return sendJson(res, 200, { change: result.change, applied: result.readyToApply });
        }
      }

      // === Registered Remote Devices Management (strictly loopback; revocation requires Host Passkey) ===
      if (pathname === '/api/auth/registered-devices' && method === 'GET') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Listing registered remote devices is strictly allowed only from loopback.'
          });
        }
        return sendJson(res, 200, { devices: this.auth.listRegisteredDevices() });
      }
      const regDevMatch = /^\/api\/auth\/registered-devices\/([^/]+)$/.exec(pathname);
      if (regDevMatch && method === 'DELETE') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Revoking registered devices is strictly allowed only from loopback.'
          });
        }
        const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
        if (!this.auth.consumeHostWriteToken(hostToken, this.store.getSettings().security)) {
          return sendJson(res, 403, {
            error: 'HOST_PASSKEY_REQUIRED',
            challengeRequired: true,
            reason: 'Revoking registered devices requires Host Passkey verification.'
          });
        }
        const ok = this.auth.revokeRegisteredDevice(decodeURIComponent(regDevMatch[1]!));
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      // === Session Management (strictly loopback; revocation requires Host Passkey) ===
      if (pathname === '/api/auth/sessions' && method === 'GET') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Listing paired sessions is strictly allowed only from loopback.'
          });
        }
        return sendJson(res, 200, { sessions: this.auth.listSessions() });
      }
      const sessMatch = /^\/api\/auth\/sessions\/([^/]+)$/.exec(pathname);
      if (sessMatch && method === 'DELETE') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Revoking paired sessions is strictly allowed only from loopback.'
          });
        }
        const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
        if (!this.auth.consumeHostWriteToken(hostToken, this.store.getSettings().security)) {
          return sendJson(res, 403, {
            error: 'HOST_PASSKEY_REQUIRED',
            challengeRequired: true,
            reason: 'Loopback security management writes require Host Passkey verification.'
          });
        }
        const ok = this.auth.revokeSession(decodeURIComponent(sessMatch[1]!));
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      // === SSE Live Events ===
      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive'
        });
        res.write(': connected\n\n');
        const entry = { res, loopback: isLoopback };
        this.sseClients.add(entry);
        req.on('close', () => this.sseClients.delete(entry));
        return;
      }

      // === Traffic Records ===
      if (method === 'GET' && pathname === '/api/records') {
        const view = decodeViewParams(url.searchParams);
        const all = this.store.listRecords();
        const filtered = all.filter((r) => matchesViewFilter(r, view));
        const limit = Number(url.searchParams.get('limit') ?? 500);
        const sliced = filtered.slice(-Math.min(5000, Math.max(1, limit))).reverse();
        const sidebar = summarizeSidebar(all, {
          selectedClients: view.clients,
          ...(view.timeRange ? { timeRange: view.timeRange } : {}),
          includeArchived: view.includeArchived
        });
        sendJson(res, 200, { total: filtered.length, records: sliced, sidebar });
        return;
      }

      // Bulk archive current list & purge archived records (space management)
      if (method === 'POST' && pathname === '/api/records/archive') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
        const archived = body.archived !== false;
        const count = this.store.archiveRecords(ids, archived);
        return sendJson(res, 200, { ok: true, count, archived });
      }

      if (method === 'DELETE' && pathname === '/api/records/archived') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
        const deleted = this.store.deleteArchivedRecords(ids);
        return sendJson(res, 200, { ok: true, deleted });
      }

      const recMatch = /^\/api\/records\/([^/]+)(?:\/(archive|resend))?$/.exec(pathname);
      if (recMatch) {
        const id = decodeURIComponent(recMatch[1]!);
        const sub = recMatch[2];
        if (method === 'GET' && !sub) {
          const rec = this.store.getRecord(id);
          if (!rec) return sendJson(res, 404, { error: 'Record not found' });
          return sendJson(res, 200, { record: rec });
        }
        if (method === 'DELETE' && !sub) {
          if (!this.checkWriteAuth(req, res)) return;
          const rec = this.store.getRecord(id);
          if (!rec) return sendJson(res, 404, { error: 'Record not found' });
          if (!rec.archived) {
            return sendJson(res, 400, {
              error: 'RECORD_NOT_ARCHIVED',
              reason: 'Archive traffic records before deleting them to free space.'
            });
          }
          const ok = this.store.deleteRecord(id);
          return sendJson(res, ok ? 200 : 404, { ok });
        }
        if (method === 'POST' && sub === 'archive') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const updated = this.store.setRecordArchived(id, body.archived !== false);
          if (!updated) return sendJson(res, 404, { error: 'Record not found' });
          return sendJson(res, 200, { record: updated });
        }
        if (method === 'POST' && sub === 'resend') {
          if (!this.checkWriteAuth(req, res)) return;
          const orig = this.store.getRecord(id);
          if (!orig) return sendJson(res, 404, { error: 'Record not found' });
          const body = await readJsonBody(req);
          const resent = await this.engine.resendRequest(orig, {
            ...(typeof body.method === 'string' ? { method: body.method } : {}),
            ...(typeof body.url === 'string' ? { url: body.url } : {}),
            ...(body.query && typeof body.query === 'object'
              ? { query: body.query as Record<string, string> }
              : {}),
            ...(typeof body.body === 'string' ? { body: body.body } : {}),
            ...(body.headers && typeof body.headers === 'object'
              ? { headers: body.headers as Record<string, string | string[]> }
              : {}),
            ...(!isLoopback ? { callerClientIp: clientIp } : {})
          });
          return sendJson(res, 200, { record: resent });
        }
      }

      // === Mocks ===
      if (pathname === '/api/mocks') {
        if (method === 'GET') return sendJson(res, 200, { mocks: this.store.listMocks() });
        if (method === 'POST') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const validated = validateMockRuleInput(body);
          if (!validated.ok) return sendJson(res, 400, validated);
          return sendJson(res, 201, { mock: this.store.addMock(validated.value) });
        }
      }
      const mockMatch = /^\/api\/mocks\/([^/]+)$/.exec(pathname);
      if (mockMatch) {
        const id = decodeURIComponent(mockMatch[1]!);
        if (method === 'PATCH') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const existing = this.store.listMocks().find((m) => m.id === id);
          if (!existing) return sendJson(res, 404, { error: 'Mock not found' });
          const merged = { ...existing, ...body };
          const validated = validateMockRuleInput(merged);
          if (!validated.ok) return sendJson(res, 400, validated);
          const updated = this.store.updateMock(id, validated.value);
          return sendJson(res, 200, { mock: updated });
        }
        if (method === 'DELETE') {
          if (!this.checkWriteAuth(req, res)) return;
          const ok = this.store.deleteMock(id);
          return sendJson(res, ok ? 200 : 404, { ok });
        }
      }

      // === Header rules ===
      if (pathname === '/api/headers') {
        if (method === 'GET') return sendJson(res, 200, { headers: this.store.listHeaderRules() });
        if (method === 'POST') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const validated = validateHeaderRuleInput(body);
          if (!validated.ok) return sendJson(res, 400, validated);
          return sendJson(res, 201, { header: this.store.addHeaderRule(validated.value) });
        }
      }
      const hdrMatch = /^\/api\/headers\/([^/]+)$/.exec(pathname);
      if (hdrMatch) {
        const id = decodeURIComponent(hdrMatch[1]!);
        if (method === 'PATCH') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const existing = this.store.listHeaderRules().find((h) => h.id === id);
          if (!existing) return sendJson(res, 404, { error: 'Header rule not found' });
          const validated = validateHeaderRuleInput({ ...existing, ...body });
          if (!validated.ok) return sendJson(res, 400, validated);
          return sendJson(res, 200, { header: this.store.updateHeaderRule(id, validated.value) });
        }
        if (method === 'DELETE') {
          if (!this.checkWriteAuth(req, res)) return;
          const ok = this.store.deleteHeaderRule(id);
          return sendJson(res, ok ? 200 : 404, { ok });
        }
      }

      // === Stream rules, inject, close ===
      if (pathname === '/api/streams/rules') {
        if (method === 'GET') return sendJson(res, 200, { rules: this.store.listStreamRules() });
        if (method === 'POST') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const validated = validateStreamRuleInput(body);
          if (!validated.ok) return sendJson(res, 400, validated);
          return sendJson(res, 201, { rule: this.store.addStreamRule(validated.value) });
        }
      }
      const streamRuleMatch = /^\/api\/streams\/rules\/([^/]+)$/.exec(pathname);
      if (streamRuleMatch && method === 'DELETE') {
        if (!this.checkWriteAuth(req, res)) return;
        const ok = this.store.deleteStreamRule(decodeURIComponent(streamRuleMatch[1]!));
        return sendJson(res, ok ? 200 : 404, { ok });
      }
      const streamSendMatch = /^\/api\/streams\/([^/]+)\/send$/.exec(pathname);
      if (streamSendMatch && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const id = decodeURIComponent(streamSendMatch[1]!);
        const body = await readJsonBody(req);
        if (body.direction !== 'in' && body.direction !== 'out') {
          return sendJson(res, 400, { error: 'direction must be "in" or "out".' });
        }
        const data = typeof body.data === 'string' ? body.data : '';
        const ok = this.engine.sendStreamMessage(id, body.direction, data);
        return sendJson(res, ok ? 200 : 404, { ok });
      }
      if (pathname === '/api/streams/close' && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        if (body.mode !== 'ws_close' && body.mode !== 'tcp_reset') {
          return sendJson(res, 400, { error: 'mode must be "tcp_reset" or "ws_close".' });
        }
        const mode = body.mode as StreamCloseMode;
        const closeReq = {
          mode,
          ...(typeof body.code === 'number' ? { code: body.code } : {}),
          ...(typeof body.reason === 'string' ? { reason: body.reason } : {})
        };
        const closedIds: string[] = [];
        if (typeof body.id === 'string') {
          if (this.engine.closeStream(body.id, closeReq)) closedIds.push(body.id);
        } else {
          const query = typeof body.query === 'string' ? body.query : '';
          for (const sid of this.engine.listActiveStreamIds()) {
            const rec = this.store.getRecord(sid);
            if (rec && (!query || matchesViewFilter(rec, { query }))) {
              if (this.engine.closeStream(sid, closeReq)) closedIds.push(sid);
            }
          }
        }
        return sendJson(res, 200, { closedIds });
      }

      // === Devices & Loopback-Only Approval ===
      if (pathname === '/api/devices' && method === 'GET') {
        return sendJson(res, 200, { devices: this.devices.list() });
      }
      if (pathname === '/api/devices/usb-reverse' && method === 'POST') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'USB setup is strictly allowed only from loopback.'
          });
        }
        const body = await readJsonBody(req);
        const devicePort = typeof body.port === 'number' ? body.port : this.actualPort;
        const result = await this.devices.setupAdbReverse({ devicePort, hostPort: this.actualPort });
        this.store.emit({ type: 'devices_updated' });
        return sendJson(res, result.ok ? 200 : 500, result);
      }
      const devApproveMatch = /^\/api\/devices\/([^/]+)\/approve$/.exec(pathname);
      if (devApproveMatch && method === 'POST') {
        if (!isLoopback) {
          return sendJson(res, 403, {
            error: 'LOOPBACK_ONLY_SECURITY_CHANGE',
            reason: 'Device approval is strictly allowed only from the loopback host App.'
          });
        }
        const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
        if (!this.auth.consumeHostWriteToken(hostToken, this.store.getSettings().security)) {
          return sendJson(res, 403, {
            error: 'HOST_PASSKEY_REQUIRED',
            challengeRequired: true,
            reason: 'Device approval requires Host Passkey verification.'
          });
        }
        const id = decodeURIComponent(devApproveMatch[1]!);
        const body = await readJsonBody(req);
        if (body.approval !== 'approved' && body.approval !== 'pending' && body.approval !== 'revoked') {
          return sendJson(res, 400, { error: 'approval must be "approved", "pending", or "revoked".' });
        }
        const alias = typeof body.alias === 'string' ? body.alias.trim() : undefined;
        const updated = this.devices.setApproval(id, body.approval, alias);
        if (!updated) return sendJson(res, 404, { error: 'Device not found' });
        this.store.emit({ type: 'devices_updated' });
        return sendJson(res, 200, { device: updated });
      }

      // === Settings & Security Policy (Loopback requires Host Passkey; Remote requires Mutual Passkey flow) ===
      if (pathname === '/api/settings') {
        if (method === 'GET') return sendJson(res, 200, { settings: this.store.getSettings() });
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const extraErr = rejectUnknownFields(
            body,
            new Set([
              'mocksEnabled',
              'recordingEnabled',
              'activeNetworkProfileId',
              'networkProfiles',
              'upstreamProxies',
              'failoverRelay',
              'requirePasskeyApproval',
              'security',
              'defaultLocale'
            ])
          );
          if (extraErr) return sendJson(res, 400, extraErr);

          if ('mocksEnabled' in body && typeof body.mocksEnabled !== 'boolean') {
            return sendJson(res, 400, { error: 'mocksEnabled must be a boolean.' });
          }
          if ('recordingEnabled' in body && typeof body.recordingEnabled !== 'boolean') {
            return sendJson(res, 400, { error: 'recordingEnabled must be a boolean.' });
          }

          if ('failoverRelay' in body && body.failoverRelay !== undefined) {
            const relayVal = validateFailoverRelayInput(body.failoverRelay);
            if (!relayVal.ok) return sendJson(res, 400, relayVal);
            body.failoverRelay = relayVal.value;
          }

          const touchesSecurity =
            'security' in body || 'requirePasskeyApproval' in body || 'upstreamProxies' in body;
          const current = this.store.getSettings();

          if (touchesSecurity) {
            if (!isLoopback) {
              return sendJson(res, 403, {
                error: current.security.allowRemoteSecurityViaMutualPasskey
                  ? 'MUTUAL_PASSKEY_SECURITY_CHANGE_REQUIRED'
                  : 'LOOPBACK_ONLY_SECURITY_CHANGE',
                mutualPasskeyEndpoint: '/api/auth/security-change/start',
                reason: current.security.allowRemoteSecurityViaMutualPasskey
                  ? 'Remote security writes must go through Mutual Passkey approval (/api/auth/security-change/start).'
                  : 'Security and passkey policies can only be modified from the loopback host App.'
              });
            }
            const hostToken = getHeaderStr(req, 'x-proxybro-host-write-token');
            if (!this.auth.consumeHostWriteToken(hostToken, current.security)) {
              return sendJson(res, 403, {
                error: 'HOST_PASSKEY_REQUIRED',
                challengeRequired: true,
                reason: 'Loopback security settings writes require fresh Host Passkey verification.'
              });
            }
          } else if (!this.checkWriteAuth(req, res)) {
            return;
          }

          const typedBody = body as Partial<ProxySettings>;
          const nextSecurity: SecurityPolicy | undefined = typedBody.security
            ? {
                ...current.security,
                ...typedBody.security
              }
            : undefined;
          const updated = this.store.updateSettings({
            ...typedBody,
            ...(nextSecurity ? { security: nextSecurity } : {})
          });
          return sendJson(res, 200, { settings: updated });
        }
      }

      // === Recipes ===
      const recipeMatch = /^\/api\/recipes\/(failures|slowest|endpoints|mocks|changes)$/.exec(pathname);
      if (recipeMatch && method === 'GET') {
        const name = recipeMatch[1] as RecipeName;
        const limit = Number(url.searchParams.get('limit') ?? 20);
        const result = runRecipe(name, this.store.listRecords(), this.store.listMocks(), limit);
        return sendJson(res, 200, result);
      }

      // === Built-in Simulated Traffic Generator (for live waterfall, decoding & rule verification) ===
      if (pathname === '/api/sim/traffic' && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const rounds = typeof body.rounds === 'number' ? body.rounds : 1;
        const result = await runTrafficSimulation({
          proxyHost: '127.0.0.1',
          proxyPort: this.actualPort,
          rounds
        });
        return sendJson(res, 200, { ok: true, ...result });
      }

      // === API Workbench (Postman-style Collections, Environments, Runner, Importers & AI Skills) ===
      if (pathname === '/api/workbench' && method === 'GET') {
        return sendJson(res, 200, this.workbench.snapshot());
      }

      if (pathname === '/api/workbench/collections') {
        if (method === 'GET') {
          return sendJson(res, 200, { collections: this.workbench.listCollections() });
        }
        if (method === 'POST') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const col = this.workbench.upsertCollection({
            ...(typeof body.id === 'string' ? { id: body.id } : {}),
            name: typeof body.name === 'string' ? body.name : 'Untitled Collection',
            ...(typeof body.description === 'string' ? { description: body.description } : {}),
            ...(Array.isArray(body.requests) ? { requests: body.requests as ApiRequestItem[] } : {})
          });
          return sendJson(res, 201, { collection: col });
        }
      }

      const wbColDelMatch = /^\/api\/workbench\/collections\/([^/]+)$/.exec(pathname);
      if (wbColDelMatch && method === 'DELETE') {
        if (!this.checkWriteAuth(req, res)) return;
        const ok = this.workbench.deleteCollection(decodeURIComponent(wbColDelMatch[1]!));
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      const wbColReqMatch = /^\/api\/workbench\/collections\/([^/]+)\/requests$/.exec(pathname);
      if (wbColReqMatch && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const colId = decodeURIComponent(wbColReqMatch[1]!);
        const body = await readJsonBody(req);
        const reqItem = (body.request ?? body) as ApiRequestItem;
        if (!reqItem || typeof reqItem.url !== 'string' || !reqItem.url.trim()) {
          return sendJson(res, 400, { error: 'request.url is required.' });
        }
        const col = this.workbench.saveRequestToCollection(colId, {
          ...reqItem,
          method: reqItem.method || 'GET',
          headers: reqItem.headers ?? {},
          assertions: Array.isArray(reqItem.assertions) ? reqItem.assertions : [],
          extractors: Array.isArray(reqItem.extractors) ? reqItem.extractors : []
        });
        return sendJson(res, 200, { collection: col });
      }

      const wbColReqDelMatch = /^\/api\/workbench\/collections\/([^/]+)\/requests\/([^/]+)$/.exec(pathname);
      if (wbColReqDelMatch && method === 'DELETE') {
        if (!this.checkWriteAuth(req, res)) return;
        const col = this.workbench.deleteRequestFromCollection(
          decodeURIComponent(wbColReqDelMatch[1]!),
          decodeURIComponent(wbColReqDelMatch[2]!)
        );
        return sendJson(res, col ? 200 : 404, col ? { collection: col } : { error: 'Collection not found' });
      }

      const wbColRunMatch = /^\/api\/workbench\/collections\/([^/]+)\/run$/.exec(pathname);
      if (wbColRunMatch && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const col = this.workbench.getCollection(decodeURIComponent(wbColRunMatch[1]!));
        if (!col) return sendJson(res, 404, { error: 'Collection not found' });
        const body = await readJsonBody(req);
        const env =
          typeof body.environmentId === 'string'
            ? this.workbench.getEnvironment(body.environmentId)
            : this.workbench.getActiveEnvironment();
        const result = await runApiCollection(col, {
          ...(env ? { environment: env } : {}),
          blockLoopbackTargets: !isLoopback,
          ...(body.viaProxy !== false ? { proxyUrl: `http://127.0.0.1:${this.actualPort}` } : {})
        });
        return sendJson(res, 200, { result });
      }

      if (pathname === '/api/workbench/environments') {
        if (method === 'GET') {
          return sendJson(res, 200, {
            environments: this.workbench.listEnvironments(),
            activeEnvironmentId: this.workbench.snapshot().activeEnvironmentId
          });
        }
        if (method === 'POST') {
          if (!this.checkWriteAuth(req, res)) return;
          const body = await readJsonBody(req);
          const env = this.workbench.upsertEnvironment({
            ...(typeof body.id === 'string' ? { id: body.id } : {}),
            name: typeof body.name === 'string' ? body.name : 'Default Environment',
            variables: Array.isArray(body.variables) ? (body.variables as ApiEnvironment['variables']) : []
          });
          return sendJson(res, 201, { environment: env });
        }
      }

      const wbEnvDelMatch = /^\/api\/workbench\/environments\/([^/]+)$/.exec(pathname);
      if (wbEnvDelMatch && method === 'DELETE') {
        if (!this.checkWriteAuth(req, res)) return;
        const ok = this.workbench.deleteEnvironment(decodeURIComponent(wbEnvDelMatch[1]!));
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      if (pathname === '/api/workbench/active-environment' && method === 'PATCH') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const activeEnvironmentId = this.workbench.setActiveEnvironment(
          typeof body.environmentId === 'string' ? body.environmentId : null
        );
        return sendJson(res, 200, { activeEnvironmentId });
      }

      if (pathname === '/api/workbench/send' && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const reqItem = (body.request ?? body) as ApiRequestItem;
        if (!reqItem || typeof reqItem.url !== 'string' || !reqItem.url.trim()) {
          return sendJson(res, 400, { error: 'request.url is required.' });
        }
        const env =
          typeof body.environmentId === 'string'
            ? this.workbench.getEnvironment(body.environmentId)
            : this.workbench.getActiveEnvironment();
        const result = await runApiRequest(
          {
            id: reqItem.id || `adhoc-${Date.now().toString(36)}`,
            name: reqItem.name || `${reqItem.method || 'GET'} ${reqItem.url}`,
            method: reqItem.method || 'GET',
            url: reqItem.url,
            headers: reqItem.headers ?? {},
            ...(reqItem.body !== undefined ? { body: reqItem.body } : {}),
            assertions: Array.isArray(reqItem.assertions) ? reqItem.assertions : [],
            extractors: Array.isArray(reqItem.extractors) ? reqItem.extractors : [],
            createdAt: reqItem.createdAt || Date.now(),
            updatedAt: Date.now()
          },
          {
            ...(env ? { environment: env } : {}),
            blockLoopbackTargets: !isLoopback,
            ...(body.viaProxy !== false ? { proxyUrl: `http://127.0.0.1:${this.actualPort}` } : {})
          }
        );
        return sendJson(res, 200, { result });
      }

      if (pathname === '/api/workbench/import' && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const body = await readJsonBody(req);
        const raw = typeof body.source === 'string' ? body.source : '';
        const imported = importWorkbenchSource(raw);
        const savedCollection = this.workbench.upsertCollection(imported.collection);
        let savedEnv: ApiEnvironment | undefined;
        if (imported.suggestedEnvVars.length > 0) {
          savedEnv = this.workbench.upsertEnvironment({
            name: `${savedCollection.name} Env`,
            variables: imported.suggestedEnvVars
          });
        }
        return sendJson(res, 201, {
          format: imported.format,
          collection: savedCollection,
          ...(savedEnv ? { environment: savedEnv } : {})
        });
      }

      if (pathname === '/api/workbench/ai/skill' && method === 'POST') {
        const body = await readJsonBody(req);
        const skill = body.skill as WorkbenchAiSkillName;
        if (skill !== 'gen-tests' && skill !== 'parameterize' && skill !== 'diagnose' && skill !== 'to-mock') {
          return sendJson(res, 400, {
            error: 'skill must be one of "gen-tests", "parameterize", "diagnose", or "to-mock".'
          });
        }
        const request = body.request as ApiRequestItem | undefined;
        if (!request || typeof request.url !== 'string') {
          return sendJson(res, 400, { error: 'request object with url is required.' });
        }
        const response = body.response as ApiResponseSnapshot | undefined;
        const missingVars = Array.isArray(body.missingVars)
          ? body.missingVars.filter((v): v is string => typeof v === 'string')
          : undefined;
        const result = runWorkbenchAiSkill({
          skill,
          request,
          ...(response ? { response } : {}),
          ...(missingVars ? { missingVars } : {})
        });
        return sendJson(res, 200, { result });
      }

      // === Focus App View ===
      if (pathname === '/api/app/focus' && method === 'POST') {
        if (!this.checkWriteAuth(req, res)) return;
        const view = (await readJsonBody(req)) as Partial<ViewState>;
        this.store.emit({ type: 'app_focus_view', view });
        return sendJson(res, 200, { ok: true, focused: view });
      }

      sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
    }
  }

  private serveStaticApp(pathname: string, res: ServerResponse): void {
    const distDir = this.config.webDistDir;
    if (!distDir || !existsSync(distDir)) {
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>proxybro</title></head><body><h1>proxybro server running on :${this.actualPort}</h1><p>API: <code>/api/health</code> · MCP: <code>/mcp</code> &amp; <code>/app/mcp</code> · CA: <a href="/api/ca.pem">/api/ca.pem</a></p></body></html>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    const resolvedDist = resolve(distDir);
    const safePath = pathname === '/' ? '/index.html' : pathname;
    const candidate = resolve(resolvedDist, `.${safePath}`);
    let filePath = candidate;
    const insideDist = candidate === resolvedDist || candidate.startsWith(`${resolvedDist}${sep}`);
    if (!insideDist || !existsSync(candidate) || statSync(candidate).isDirectory()) {
      filePath = join(resolvedDist, 'index.html');
    }

    const ext = extname(filePath);
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': mime });
    res.end(readFileSync(filePath));
  }
}

export function getClientIp(req: IncomingMessage): string {
  return normalizeIp(req.socket.remoteAddress);
}
