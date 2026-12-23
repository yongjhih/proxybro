#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BIND_HOST,
  DEFAULT_PORT,
  DEFAULT_PORT_FALLBACK_RANGE,
  type ClientScope,
  type RecipeName,
  type StreamCloseMode
} from '@proxybro/core';
import { ProxybroClient } from '@proxybro/client';
import { ProxybroServer, createDefaultServerConfig } from '@proxybro/server';

export interface CliInfo {
  readonly name: 'proxybro';
  readonly defaultHost: string;
  readonly defaultPort: number;
}

export function getCliInfo(): CliInfo {
  return {
    name: 'proxybro',
    defaultHost: DEFAULT_BIND_HOST,
    defaultPort: DEFAULT_PORT
  };
}

export function createClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  portOverride?: number
): ProxybroClient {
  let baseUrl = env.PROXYBRO_URL;
  if (!baseUrl) {
    const portNum = portOverride ?? (env.PROXYBRO_PORT ? Number(env.PROXYBRO_PORT) : undefined);
    if (portNum && Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535) {
      baseUrl = `http://${DEFAULT_BIND_HOST}:${portNum}`;
    }
  }
  return new ProxybroClient({
    ...(baseUrl ? { baseUrl } : {}),
    ...(env.PROXYBRO_KEY ? { apiKey: env.PROXYBRO_KEY } : {})
  });
}

async function isLiveProxybroAt(baseUrl: string, apiKey?: string): Promise<boolean> {
  try {
    const c = new ProxybroClient({ baseUrl, ...(apiKey ? { apiKey } : {}) });
    const h = await c.health();
    return Boolean(h.ok && typeof h.port === 'number' && typeof h.recordCount === 'number');
  } catch {
    return false;
  }
}

export async function resolveClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  portOverride?: number,
  dataDir = join(homedir(), '.proxybro')
): Promise<ProxybroClient> {
  // Explicit PROXYBRO_URL bypasses local port discovery
  if (env.PROXYBRO_URL) {
    return createClientFromEnv(env, portOverride);
  }
  const apiKey = env.PROXYBRO_KEY;
  const startPort =
    portOverride ?? (env.PROXYBRO_PORT ? Number(env.PROXYBRO_PORT) : DEFAULT_PORT);
  const validStartPort =
    Number.isInteger(startPort) && startPort >= 1 && startPort <= 65535 ? startPort : DEFAULT_PORT;

  // 1. Try the requested/default localhost port first
  const primaryUrl = `http://${DEFAULT_BIND_HOST}:${validStartPort}`;
  if (await isLiveProxybroAt(primaryUrl, apiKey)) {
    return new ProxybroClient({ baseUrl: primaryUrl, ...(apiKey ? { apiKey } : {}) });
  }

  // 2. If no explicit --port was forced, check ~/.proxybro/runtime.json written by auto-hopped server
  if (!portOverride) {
    try {
      const runtimePath = join(dataDir, 'runtime.json');
      if (existsSync(runtimePath)) {
        const parsed = JSON.parse(readFileSync(runtimePath, 'utf8')) as { port?: number };
        if (
          typeof parsed.port === 'number' &&
          Number.isInteger(parsed.port) &&
          parsed.port >= 1 &&
          parsed.port <= 65535 &&
          parsed.port !== validStartPort
        ) {
          const rtUrl = `http://${DEFAULT_BIND_HOST}:${parsed.port}`;
          if (await isLiveProxybroAt(rtUrl, apiKey)) {
            return new ProxybroClient({ baseUrl: rtUrl, ...(apiKey ? { apiKey } : {}) });
          }
        }
      }
    } catch {
      // ignore invalid runtime.json
    }
  }

  // 3. Probe consecutive fallback ports (startPort + 1 .. startPort + DEFAULT_PORT_FALLBACK_RANGE - 1)
  for (let offset = 1; offset < DEFAULT_PORT_FALLBACK_RANGE; offset++) {
    const candidatePort = validStartPort + offset;
    if (candidatePort > 65535) break;
    const candidateUrl = `http://${DEFAULT_BIND_HOST}:${candidatePort}`;
    if (await isLiveProxybroAt(candidateUrl, apiKey)) {
      return new ProxybroClient({ baseUrl: candidateUrl, ...(apiKey ? { apiKey } : {}) });
    }
  }

  return createClientFromEnv(env, portOverride);
}

export function openBrowserUrl(url: string): void {
  if (process.env.CI === 'true') return;
  try {
    let cmd: string;
    let args: string[];
    if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else if (process.platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {
      // Headless / missing opener: ignore gracefully
    });
    child.unref();
  } catch {
    // ignore
  }
}

export function formatHelp(dataDir = '~/.proxybro'): string {
  const cfg = createDefaultServerConfig(dataDir);
  return [
    'proxybro — HTTP/HTTPS, WebSocket, and SSE debugging proxy',
    '',
    `Default listener: http://${cfg.bindHost}:${cfg.port} (state in ${cfg.dataDir})`,
    '',
    'Commands:',
    '  proxybro serve [--host 127.0.0.1] [--port 8888] [--data-dir ~/.proxybro] [--no-open] [--no-ui]  (alias: start)',
    '  proxybro start [--host 127.0.0.1] [--port 8888] [--data-dir ~/.proxybro] [--no-open] [--no-ui]',
    '  proxybro status [--json]',
    '  proxybro list [query] [--client <id>] [--archived] [--limit 50] [--json]',
    '  proxybro get <record-id> [--json]',
    '  proxybro archive [record-id] [--undo]         # archive current list (or one record)',
    '  proxybro delete --archived | <archived-id>    # delete archived records to free space',
    '  proxybro pause | resume                       # pause or resume recording incoming traffic',
    '  proxybro resend <record-id> [--method M] [--url U] [--body B]',
    '  proxybro mock list|add|delete|enable|disable ...',
    '  proxybro header list|add|delete ...',
    '  proxybro stream rules|add-rule|send|close ...',
    '  proxybro device list|approve ...',
    '  proxybro slow <list|set <id>|custom|off>',
  '  proxybro sim [--rounds 1] [--interval <ms>]',
  '  proxybro recipe <failures|slowest|endpoints|mocks|changes> [--limit 20] [--json]',
    '  proxybro focus [query] [--id <record-id>]'
  ].join('\n');
}

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string[]>;
}

function parseArgv(argv: readonly string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        const list = flags.get(key) ?? [];
        list.push(next);
        flags.set(key, list);
        i += 1;
      } else {
        const list = flags.get(key) ?? [];
        list.push('true');
        flags.set(key, list);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function flagOne(flags: Map<string, string[]>, key: string): string | undefined {
  return flags.get(key)?.[0];
}

function parseClientScopeFlags(flags: Map<string, string[]>): ClientScope {
  const clients = flags.get('client');
  if (!clients) return { mode: 'all' };
  const flat = clients.flatMap((c) => c.split(','));
  return { mode: 'selected', clients: flat };
}

export async function runCli(
  argv: readonly string[],
  io: { stdout: (s: string) => void; stderr: (s: string) => void; env?: NodeJS.ProcessEnv } = {
    stdout: (s) => process.stdout.write(`${s}\n`),
    stderr: (s) => process.stderr.write(`${s}\n`)
  }
): Promise<number> {
  const { positional, flags } = parseArgv(argv);
  const cmd = positional[0];
  const asJson = flags.has('json');

  if (!cmd || cmd === 'help' || flags.has('help')) {
    io.stdout(formatHelp());
    return 0;
  }

  if (cmd === 'serve' || cmd === 'start') {
    const bindHost = flagOne(flags, 'host') ?? DEFAULT_BIND_HOST;
    const port = Number(flagOne(flags, 'port') ?? DEFAULT_PORT);
    const dataDir = flagOne(flags, 'data-dir') ?? join(homedir(), '.proxybro');
    const noUi = flags.has('no-ui');
    const here = dirname(fileURLToPath(import.meta.url));
    const webDistDir = resolve(here, '../../web/dist');
    const server = new ProxybroServer({
      ...createDefaultServerConfig(dataDir),
      bindHost,
      port,
      disableUi: noUi,
      webDistDir,
      onHostAttentionNeeded: (url) => {
        if (!noUi) openBrowserUrl(url);
      }
    });
    const started = await server.start();
    const displayHost =
      started.host === '0.0.0.0' || started.host === '::' || started.host === '127.0.0.1' || started.host === '::1'
        ? 'localhost'
        : started.host;
    const appUrl = `http://${displayHost}:${started.port}/`;
    const hopNotice =
      started.port !== port
        ? `Notice: port ${port} was already in use; automatically switched to port ${started.port}.\n`
        : '';
    const mcpHost =
      started.host === '0.0.0.0' || started.host === '::' ? '127.0.0.1' : started.host;
    const mcpUrl = `http://${mcpHost}:${started.port}/mcp`;
    const uiLine = noUi
      ? `  UI:       disabled (--no-ui) | CA: http://${displayHost}:${started.port}/ca`
      : `  App & CA: ${appUrl} (direct CA: /ca)`;
    io.stdout(
      `${hopNotice}proxybro listening on http://${started.host}:${started.port}\n` +
        `${uiLine}\n` +
        `  MCP:      ${mcpUrl} (full) & /app/mcp (read-only)\n` +
        `  MCP Add:  claude mcp add --transport http proxybro ${mcpUrl}\n` +
        `            codex mcp add proxybro --url ${mcpUrl}\n` +
        `            gemini mcp add --transport http proxybro ${mcpUrl}\n` +
        `  API Key:  ${server.apiKey}`
    );
    if (!noUi && !flags.has('no-open')) {
      openBrowserUrl(appUrl);
    }
    await new Promise<void>((resolveWait) => {
      process.once('SIGINT', () => void server.stop().then(resolveWait));
      process.once('SIGTERM', () => void server.stop().then(resolveWait));
    });
    return 0;
  }

  const portFlag = flagOne(flags, 'port');
  const parsedPortFlag = portFlag ? Number(portFlag) : undefined;
  const dataDirFlag = flagOne(flags, 'data-dir') ?? join(homedir(), '.proxybro');
  const client = await resolveClientFromEnv(io.env ?? process.env, parsedPortFlag, dataDirFlag);

  try {
    if (cmd === 'status') {
      const health = await client.health();
      io.stdout(asJson ? JSON.stringify(health, null, 2) : `proxybro v${health.version} (${health.host}:${health.port}) — ${health.recordCount} records, ${health.activeStreams} active streams`);
      return 0;
    }

    if (cmd === 'recipe') {
      const name = positional[1] as RecipeName | undefined;
      if (!name || !['failures', 'slowest', 'endpoints', 'mocks', 'changes'].includes(name)) {
        io.stderr('Usage: proxybro recipe <failures|slowest|endpoints|mocks|changes>');
        return 1;
      }
      const limit = Number(flagOne(flags, 'limit') ?? 20);
      const res = await client.recipe(name, limit);
      io.stdout(asJson ? JSON.stringify(res, null, 2) : `${res.summary}\n\n${res.table}`);
      return 0;
    }

    if (cmd === 'list') {
      const query = positional[1] ?? '';
      const clients = flags.get('client');
      const limit = Number(flagOne(flags, 'limit') ?? 50);
      const res = await client.listRecords(
        {
          query,
          ...(clients ? { clients } : {}),
          includeArchived: flags.has('archived')
        },
        limit
      );
      if (asJson) {
        io.stdout(JSON.stringify(res, null, 2));
      } else {
        const lines = res.records.map(
          (r) =>
            `${(r.seq !== undefined ? `#${r.seq}` : r.id.slice(0, 8)).padEnd(6)}  ${r.id.slice(0, 8)}  ${r.client.id}  ${r.method.padEnd(6)}  ${String(r.status ?? 'ERR').padEnd(4)}  ${r.timing.totalMs}ms  ${r.url}`
        );
        io.stdout(lines.length > 0 ? lines.join('\n') : 'No matching records.');
      }
      return 0;
    }

    if (cmd === 'get') {
      const id = positional[1];
      if (!id) {
        io.stderr('Usage: proxybro get <record-id>');
        return 1;
      }
      const rec = await client.getRecord(id);
      io.stdout(JSON.stringify(rec, null, 2));
      return 0;
    }

    if (cmd === 'archive') {
      const id = positional[1];
      const archived = !flags.has('undo');
      if (!id) {
        const res = await client.archiveRecords(undefined, archived);
        io.stdout(asJson ? JSON.stringify(res) : `Archived ${res.count} record(s) (archived=${archived})`);
        return 0;
      }
      const rec = await client.archiveRecord(id, archived);
      io.stdout(asJson ? JSON.stringify(rec) : `${rec.id} archived=${rec.archived}`);
      return 0;
    }

    if (cmd === 'delete') {
      if (flags.has('archived')) {
        const res = await client.deleteArchivedRecords();
        io.stdout(JSON.stringify(res));
        return 0;
      }
      const id = positional[1];
      if (!id) {
        io.stderr('Usage: proxybro delete --archived | proxybro delete <archived-record-id>');
        return 1;
      }
      const res = await client.deleteRecord(id);
      io.stdout(JSON.stringify(res));
      return 0;
    }

    if (cmd === 'resend') {
      const id = positional[1];
      if (!id) return 1;
      const method = flagOne(flags, 'method');
      const url = flagOne(flags, 'url');
      const body = flagOne(flags, 'body');
      const query: Record<string, string> = {};
      for (const q of flags.get('query') ?? []) {
        const idx = q.indexOf('=');
        if (idx > 0) query[q.slice(0, idx)] = q.slice(idx + 1);
      }
      const headers: Record<string, string> = {};
      for (const h of flags.get('header') ?? []) {
        const idx = h.indexOf(':');
        if (idx > 0) headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
      }
      const rec = await client.resendRecord(id, {
        ...(method ? { method } : {}),
        ...(url ? { url } : {}),
        ...(Object.keys(query).length > 0 ? { query } : {}),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(body !== undefined ? { body } : {})
      });
      io.stdout(asJson ? JSON.stringify(rec, null, 2) : `Resent -> ${rec.id} (${rec.status ?? 'ERR'})`);
      return 0;
    }

    if (cmd === 'pause' || cmd === 'resume') {
      const updated = await client.setRecordingEnabled(cmd === 'resume');
      io.stdout(JSON.stringify({ recordingEnabled: updated.recordingEnabled !== false }, null, 2));
      return 0;
    }

    if (cmd === 'mock') {
      const sub = positional[1];
      if (sub === 'list') {
        const mocks = await client.listMocks();
        io.stdout(JSON.stringify(mocks, null, 2));
        return 0;
      }
      if (sub === 'enable' || sub === 'disable') {
        const updated = await client.setMocksEnabled(sub === 'enable');
        io.stdout(JSON.stringify({ mocksEnabled: updated.mocksEnabled !== false }, null, 2));
        return 0;
      }
      if (sub === 'add') {
        const method = positional[2] ?? 'ALL';
        const urlPattern = positional[3] ?? '';
        const forwardTo = flagOne(flags, 'forward-to');
        const action = flags.has('block') ? 'block' : forwardTo ? 'forward' : 'respond';
        const statusStr = flagOne(flags, 'status');
        const bodyStr = flagOne(flags, 'body');
        const delayStr = flagOne(flags, 'delay');
        const bwStr = flagOne(flags, 'bandwidth');
        const created = await client.createMock({
          method,
          urlPattern,
          action,
          clientScope: parseClientScopeFlags(flags),
          ...(statusStr ? { status: Number(statusStr) } : {}),
          ...(bodyStr !== undefined ? { body: bodyStr } : {}),
          ...(delayStr ? { delayMs: Number(delayStr) } : {}),
          ...(bwStr ? { bandwidthBps: Number(bwStr) } : {}),
          ...(forwardTo ? { forwardTo } : {})
        });
        io.stdout(JSON.stringify(created, null, 2));
        return 0;
      }
      if (sub === 'delete' && positional[2]) {
        io.stdout(JSON.stringify(await client.deleteMock(positional[2])));
        return 0;
      }
    }

    if (cmd === 'header') {
      const sub = positional[1];
      if (sub === 'list') {
        io.stdout(JSON.stringify(await client.listHeaderRules(), null, 2));
        return 0;
      }
      if (sub === 'add') {
        const urlPattern = positional[2] ?? '';
        const putVal = flagOne(flags, 'put');
        const removeVal = flagOne(flags, 'remove');
        if (putVal) {
          const sep = putVal.indexOf(':');
          const headerName = sep >= 0 ? putVal.slice(0, sep).trim() : putVal.trim();
          const headerValue = sep >= 0 ? putVal.slice(sep + 1).trim() : '';
          const created = await client.createHeaderRule({
            urlPattern,
            operation: 'put',
            headerName,
            headerValue,
            clientScope: parseClientScopeFlags(flags)
          });
          io.stdout(JSON.stringify(created, null, 2));
          return 0;
        }
        if (removeVal) {
          const created = await client.createHeaderRule({
            urlPattern,
            operation: 'remove',
            headerName: removeVal.trim(),
            clientScope: parseClientScopeFlags(flags)
          });
          io.stdout(JSON.stringify(created, null, 2));
          return 0;
        }
      }
      if (sub === 'delete' && positional[2]) {
        io.stdout(JSON.stringify(await client.deleteHeaderRule(positional[2])));
        return 0;
      }
    }

    if (cmd === 'stream') {
      const sub = positional[1];
      if (sub === 'rules') {
        io.stdout(JSON.stringify(await client.listStreamRules(), null, 2));
        return 0;
      }
      if (sub === 'add-rule') {
        const urlPattern = positional[2] ?? '';
        const action = flagOne(flags, 'action') ?? 'drop';
        const match = flagOne(flags, 'match') ?? '';
        const replacement = flagOne(flags, 'replacement');
        const replyPayload = flagOne(flags, 'reply');
        const delayStr = flagOne(flags, 'delay');
        const direction = flagOne(flags, 'direction') ?? 'both';
        const created = await client.createStreamRule({
          urlPattern,
          action,
          direction,
          match,
          clientScope: parseClientScopeFlags(flags),
          ...(replacement !== undefined ? { replacement } : {}),
          ...(replyPayload !== undefined ? { replyPayload } : {}),
          ...(delayStr ? { delayMs: Number(delayStr) } : {})
        });
        io.stdout(JSON.stringify(created, null, 2));
        return 0;
      }
      if (sub === 'delete-rule' && positional[2]) {
        io.stdout(JSON.stringify(await client.deleteStreamRule(positional[2])));
        return 0;
      }
      if (sub === 'close') {
        const mode = (flagOne(flags, 'mode') === 'ws-close' ? 'ws_close' : 'tcp_reset') as StreamCloseMode;
        const id = positional[2];
        const query = flagOne(flags, 'query');
        const code = flagOne(flags, 'code');
        const reason = flagOne(flags, 'reason');
        const res = await client.closeStream({
          mode,
          ...(id ? { id } : {}),
          ...(query ? { query } : {}),
          ...(code ? { code: Number(code) } : {}),
          ...(reason ? { reason } : {})
        });
        io.stdout(JSON.stringify(res, null, 2));
        return 0;
      }
      if (sub === 'send' && positional[2]) {
        const dir = flagOne(flags, 'direction') === 'out' ? 'out' : 'in';
        const data = flagOne(flags, 'data') ?? '';
        io.stdout(JSON.stringify(await client.sendStreamMessage(positional[2], dir, data)));
        return 0;
      }
    }

    if (cmd === 'device') {
      const sub = positional[1];
      if (sub === 'list') {
        io.stdout(JSON.stringify(await client.listDevices(), null, 2));
        return 0;
      }
      if (sub === 'approve' && positional[2]) {
        const alias = flagOne(flags, 'alias');
        io.stdout(JSON.stringify(await client.approveDevice(positional[2], 'approved', alias), null, 2));
        return 0;
      }
    }

    if (cmd === 'slow' || cmd === 'throttle') {
      const sub = positional[1] ?? 'list';
      if (sub === 'list') {
        const cfg = await client.getSettings();
        io.stdout(
          JSON.stringify(
            { activeNetworkProfileId: cfg.activeNetworkProfileId, profiles: cfg.networkProfiles },
            null,
            2
          )
        );
        return 0;
      }
      if (sub === 'off' || sub === 'none') {
        const updated = await client.setNetworkProfile(null);
        io.stdout(JSON.stringify({ activeNetworkProfileId: updated.activeNetworkProfileId }, null, 2));
        return 0;
      }
      if (sub === 'set' && positional[2]) {
        const updated = await client.setNetworkProfile(positional[2]);
        io.stdout(JSON.stringify({ activeNetworkProfileId: updated.activeNetworkProfileId }, null, 2));
        return 0;
      }
      if (sub === 'custom') {
        const id = flagOne(flags, 'id') ?? 'custom-slow';
        const name = flagOne(flags, 'name') ?? 'Custom Slow';
        const latencyMs = Math.max(0, Number(flagOne(flags, 'latency') ?? 500));
        const downStr = flagOne(flags, 'down');
        const upStr = flagOne(flags, 'up');
        const offline = flags.has('offline');
        const updated = await client.setNetworkProfile(id, {
          id,
          name,
          latencyMs,
          ...(downStr ? { downloadBps: Number(downStr) } : {}),
          ...(upStr ? { uploadBps: Number(upStr) } : {}),
          ...(offline ? { offline: true } : {})
        });
        io.stdout(JSON.stringify({ activeNetworkProfileId: updated.activeNetworkProfileId }, null, 2));
        return 0;
      }
      io.stderr('Usage: proxybro slow <list|off|set <profile-id>|custom --latency <ms> --down <bps> --up <bps>>');
      return 1;
    }

    if (cmd === 'relay') {
      const sub = positional[1] ?? 'list';
      const cfg = await client.getSettings();
      const cur = cfg.failoverRelay ?? { enabled: false, onNetworkError: true, on5xx: false, targets: [] };
      if (sub === 'list') {
        io.stdout(JSON.stringify(cur, null, 2));
        return 0;
      }
      if (sub === 'enable' || sub === 'disable') {
        const next = {
          ...cur,
          enabled: sub === 'enable',
          ...(flags.has('on-5xx') ? { on5xx: true } : {}),
          ...(flags.has('no-5xx') ? { on5xx: false } : {}),
          ...(flags.has('on-error') ? { onNetworkError: true } : {}),
          ...(flags.has('no-error') ? { onNetworkError: false } : {})
        };
        const updated = await client.updateFailoverRelay(next);
        io.stdout(JSON.stringify(updated.failoverRelay, null, 2));
        return 0;
      }
      if (sub === 'add' && positional[2]) {
        const urlArg = positional[3] ?? positional[2];
        const nameArg = positional[3] ? positional[2] : new URL(urlArg).host;
        const id = `relay-${Date.now().toString(36)}`;
        const next = {
          ...cur,
          enabled: flags.has('disabled') ? cur.enabled : true,
          ...(flags.has('on-5xx') ? { on5xx: true } : {}),
          targets: [...cur.targets, { id, name: nameArg, url: urlArg, enabled: true }]
        };
        const updated = await client.updateFailoverRelay(next);
        io.stdout(JSON.stringify(updated.failoverRelay, null, 2));
        return 0;
      }
      if (sub === 'remove' && positional[2]) {
        const targetId = positional[2];
        const next = { ...cur, targets: cur.targets.filter((t) => t.id !== targetId && t.url !== targetId) };
        const updated = await client.updateFailoverRelay(next);
        io.stdout(JSON.stringify(updated.failoverRelay, null, 2));
        return 0;
      }
      io.stderr('Usage: proxybro relay <list|enable|disable|add [name] <url>|remove <id>> [--on-5xx] [--on-error]');
      return 1;
    }

    if (cmd === 'sim' || cmd === 'demo') {
      const rounds = Math.max(1, Number(flagOne(flags, 'rounds') ?? 1));
      const intervalMs = flagOne(flags, 'interval') ? Math.max(500, Number(flagOne(flags, 'interval'))) : 0;
      if (intervalMs > 0) {
        io.stdout(`Streaming simulated traffic every ${intervalMs}ms (Ctrl-C to stop)...`);
        while (true) {
          const res = await client.simulateTraffic(rounds);
          io.stdout(`Sent ${res.sent} simulated requests (${res.kinds.join(', ')})`);
          await new Promise((r) => setTimeout(r, intervalMs));
        }
      }
      const res = await client.simulateTraffic(rounds);
      io.stdout(JSON.stringify(res, null, 2));
      return 0;
    }

    if (cmd === 'focus') {
      const query = positional[1];
      const selectedRecordId = flagOne(flags, 'id');
      io.stdout(
        JSON.stringify(
          await client.focusAppView({
            ...(query ? { query } : {}),
            ...(selectedRecordId ? { selectedRecordId } : {})
          })
        )
      );
      return 0;
    }

    if (cmd === 'send') {
      const method = (positional[1] ?? 'GET').toUpperCase();
      const urlArg = positional[2] ?? '';
      if (!urlArg) {
        io.stderr('Usage: proxybro send <METHOD> <URL> [--header "K: V"] [--body "..."] [--env <envId>] [--direct]');
        return 1;
      }
      const headers: Record<string, string> = {};
      for (const h of flags.get('header') ?? []) {
        const idx = h.indexOf(':');
        if (idx > 0) headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
      }
      const bodyStr = flagOne(flags, 'body');
      const envId = flagOne(flags, 'env');
      const result = await client.sendApiRequest(
        {
          id: `cli-${Date.now().toString(36)}`,
          name: `${method} ${urlArg}`,
          method,
          url: urlArg,
          headers,
          ...(bodyStr !== undefined ? { body: bodyStr } : {}),
          assertions: [],
          extractors: [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        },
        { ...(envId ? { environmentId: envId } : {}), viaProxy: !flags.has('direct') }
      );
      io.stdout(JSON.stringify(result, null, 2));
      return result.passed && !result.error ? 0 : 1;
    }

    if (cmd === 'run') {
      const colId = positional[1];
      if (!colId) {
        io.stderr('Usage: proxybro run <collectionId> [--env <envId>] [--direct]');
        return 1;
      }
      const envId = flagOne(flags, 'env');
      const result = await client.runCollection(colId, {
        ...(envId ? { environmentId: envId } : {}),
        viaProxy: !flags.has('direct')
      });
      io.stdout(JSON.stringify(result, null, 2));
      return result.passed ? 0 : 1;
    }

    if (cmd === 'collection' || cmd === 'collections') {
      const sub = positional[1] ?? 'list';
      if (sub === 'list') {
        const wb = await client.getWorkbench();
        io.stdout(JSON.stringify(wb.collections, null, 2));
        return 0;
      }
      if (sub === 'import' && positional[2]) {
        const arg = positional[2];
        const source = existsSync(arg) ? readFileSync(arg, 'utf8') : arg;
        const imported = await client.importWorkbench(source);
        io.stdout(JSON.stringify(imported, null, 2));
        return 0;
      }
      if (sub === 'delete' && positional[2]) {
        io.stdout(JSON.stringify(await client.deleteCollection(positional[2])));
        return 0;
      }
      io.stderr('Usage: proxybro collection <list|import <file-or-source>|delete <id>>');
      return 1;
    }

    if (cmd === 'env' || cmd === 'envs') {
      const sub = positional[1] ?? 'list';
      if (sub === 'list') {
        const wb = await client.getWorkbench();
        io.stdout(JSON.stringify({ activeEnvironmentId: wb.activeEnvironmentId, environments: wb.environments }, null, 2));
        return 0;
      }
      if (sub === 'use' && positional[2]) {
        const activeEnvironmentId = await client.setActiveEnvironment(positional[2] === 'none' ? null : positional[2]);
        io.stdout(JSON.stringify({ activeEnvironmentId }));
        return 0;
      }
      io.stderr('Usage: proxybro env <list|use <envId|none>>');
      return 1;
    }

    io.stderr(`Unknown command: ${cmd}. Run "proxybro help".`);
    return 1;
  } catch (err) {
    io.stderr(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
