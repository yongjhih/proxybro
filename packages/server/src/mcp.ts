import {
  matchesViewFilter,
  runRecipe,
  validateFailoverRelayInput,
  validateHeaderRuleInput,
  validateMockRuleInput,
  validateStreamRuleInput,
  type ApiEnvironment,
  type ApiRequestItem,
  type ApiResponseSnapshot,
  type RecipeName,
  type StreamCloseMode,
  type ViewState,
  type WorkbenchAiSkillName
} from '@proxybro/core';
import type { ProxyEngine } from '@proxybro/proxy';
import {
  importWorkbenchSource,
  runApiCollection,
  runApiRequest,
  runWorkbenchAiSkill,
  type WorkbenchStore
} from '@proxybro/workbench';
import { runTrafficSimulation } from './sim.js';
import type { ProxybroStore } from './store.js';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface McpToolDef {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly inputSchema: Record<string, unknown>;
}

const ALL_TOOLS: readonly McpToolDef[] = [
  {
    name: 'recipe',
    description: 'Run a low-token recipe (failures, slowest, endpoints, mocks, changes) returning a compact markdown table.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', enum: ['failures', 'slowest', 'endpoints', 'mocks', 'changes'] },
        limit: { type: 'number' }
      },
      required: ['name']
    }
  },
  {
    name: 'list_records',
    description: 'Search captured traffic records using proxybro query syntax (terms, *, -exclusion, body:) and filters.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        client: { type: 'string' },
        includeArchived: { type: 'boolean' },
        limit: { type: 'number' }
      }
    }
  },
  {
    name: 'get_record',
    description: 'Get full headers, decoded bodies, timing, stream frames, and mutations for a single traffic record.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'list_rules',
    description: 'List configured mocks, forwardTo rules, header rules, and stream rules with hit counts.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'focus_app_view',
    description: 'Show a specific filtered view or select a record inside the open proxybro App.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        selectedRecordId: { type: 'string' },
        clients: { type: 'array', items: { type: 'string' } },
        expandStreams: { type: 'boolean' }
      }
    }
  },
  {
    name: 'list_network_profiles',
    description: 'List built-in and custom slow network throttling profiles and show the active profile.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'set_network_profile',
    description: 'Enable, switch, create a custom slow network profile (e.g. slow-3g, fast-3g, slow-4g, edge-2g, offline), or disable throttling (profileId: null).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        profileId: { type: ['string', 'null'] },
        customProfile: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            latencyMs: { type: 'number' },
            downloadBps: { type: 'number' },
            uploadBps: { type: 'number' },
            offline: { type: 'boolean' }
          }
        }
      }
    }
  },
  {
    name: 'create_mock',
    description: 'Create a mock, block, or forwardTo rule scoped to all or specific clients.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        method: { type: 'string' },
        urlPattern: { type: 'string' },
        action: { type: 'string', enum: ['respond', 'block', 'forward'] },
        status: { type: 'number' },
        headers: { type: 'object' },
        body: { type: 'string' },
        delayMs: { type: 'number' },
        bandwidthBps: { type: 'number' },
        forwardTo: { type: 'string' },
        clientScope: { type: 'object' }
      },
      required: ['urlPattern']
    }
  },
  {
    name: 'delete_mock',
    description: 'Delete a mock or forwardTo rule by ID.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'update_mock',
    description: 'Update or toggle an existing mock or forwardTo rule.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        enabled: { type: 'boolean' },
        status: { type: 'number' },
        body: { type: 'string' },
        delayMs: { type: 'number' },
        forwardTo: { type: 'string' }
      },
      required: ['id']
    }
  },
  {
    name: 'create_header_rule',
    description: 'Create a scheme-aware request header put/remove rule.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        urlPattern: { type: 'string' },
        operation: { type: 'string', enum: ['put', 'remove'] },
        headerName: { type: 'string' },
        headerValue: { type: 'string' },
        order: { type: 'number' },
        clientScope: { type: 'object' }
      },
      required: ['urlPattern', 'operation', 'headerName']
    }
  },
  {
    name: 'delete_header_rule',
    description: 'Delete a request header rule by ID.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'create_stream_rule',
    description: 'Create a WebSocket/SSE stream rule (replace, drop, delay, reply).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        urlPattern: { type: 'string' },
        action: { type: 'string', enum: ['replace', 'drop', 'delay', 'reply'] },
        direction: { type: 'string', enum: ['in', 'out', 'both'] },
        match: { type: 'string' },
        replacement: { type: 'string' },
        replyPayload: { type: 'string' },
        delayMs: { type: 'number' },
        clientScope: { type: 'object' }
      },
      required: ['urlPattern', 'action']
    }
  },
  {
    name: 'delete_stream_rule',
    description: 'Delete a stream rule by ID.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'send_stream_message',
    description: 'Inject a message into an active WebSocket or SSE stream.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        direction: { type: 'string', enum: ['in', 'out'] },
        data: { type: 'string' }
      },
      required: ['id', 'direction', 'data']
    }
  },
  {
    name: 'close_stream',
    description: 'Close an active stream by ID or query via tcp_reset or ws_close (code + reason).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        query: { type: 'string' },
        mode: { type: 'string', enum: ['tcp_reset', 'ws_close'] },
        code: { type: 'number' },
        reason: { type: 'string' }
      },
      required: ['mode']
    }
  },
  {
    name: 'archive_record',
    description: 'Archive or unarchive traffic records (pass id for one record, or omit id to archive the whole active list without deleting).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        ids: { type: 'array', items: { type: 'string' } },
        archived: { type: 'boolean' }
      }
    }
  },
  {
    name: 'delete_archived_records',
    description: 'Explicitly delete archived traffic records to free space (only deletes already-archived items).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' } }
      }
    }
  },
  {
    name: 'delete_record',
    description: 'Explicitly delete an already-archived traffic record by ID.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id']
    }
  },
  {
    name: 'resend_record',
    description: 'Resend a captured request (as-is or edited with URL, query params, headers, method, or body), keeping original client attribution.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        method: { type: 'string' },
        url: { type: 'string' },
        query: { type: 'object', additionalProperties: { type: 'string' } },
        headers: { type: 'object', additionalProperties: { type: 'string' } },
        body: { type: 'string' }
      },
      required: ['id']
    }
  },
  {
    name: 'set_mocks_enabled',
    description: 'Enable or disable the entire Mock / Forward list at once without losing individual mock on/off states.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' }
      },
      required: ['enabled']
    }
  },
  {
    name: 'set_recording_enabled',
    description: 'Pause or resume recording incoming traffic into the traffic list (proxy forwarding and mocks continue working while paused).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' }
      },
      required: ['enabled']
    }
  },
  {
    name: 'configure_failover_relay',
    description: 'Configure automatic failover relay to peer proxy servers when upstream requests fail (network error or 5xx).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        onNetworkError: { type: 'boolean' },
        on5xx: { type: 'boolean' },
        targets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              url: { type: 'string' },
              enabled: { type: 'boolean' }
            },
            required: ['url']
          }
        }
      },
      required: ['enabled', 'targets']
    }
  },
  {
    name: 'simulate_traffic',
    description: 'Generate a self-contained burst of simulated HTTP (200 gzip/brotli, 404, 503, slow), Protobuf, SSE, and WebSocket traffic through proxybro for live verification.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        rounds: { type: 'number' }
      }
    }
  },
  {
    name: 'list_workbench',
    description: 'List Postman-style API Collections, saved requests, and Environments (with active environment ID).',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'save_collection_request',
    description: 'Create or update a request inside an API Collection (creates the collection if needed).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        collectionId: { type: 'string' },
        collectionName: { type: 'string' },
        request: { type: 'object' }
      },
      required: ['request']
    }
  },
  {
    name: 'upsert_environment',
    description: 'Create or update a Workbench Environment with {{variable}} entries (supports secret: true).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        variables: { type: 'array', items: { type: 'object' } }
      },
      required: ['name', 'variables']
    }
  },
  {
    name: 'send_api_request',
    description: 'Execute an HTTP/HTTPS request through proxybro API Workbench with {{env}} interpolation and declarative assertions.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        request: { type: 'object' },
        environmentId: { type: 'string' },
        viaProxy: { type: 'boolean' }
      },
      required: ['request']
    }
  },
  {
    name: 'run_collection',
    description: 'Run all requests in a saved API Collection sequentially with variable chaining and assertion verification.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        collectionId: { type: 'string' },
        environmentId: { type: 'string' },
        viaProxy: { type: 'boolean' }
      },
      required: ['collectionId']
    }
  },
  {
    name: 'import_api_collection',
    description: 'Auto-import a Postman Collection v2.1 JSON, OpenAPI 3.x JSON, or cURL command into proxybro Workbench.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string' }
      },
      required: ['source']
    }
  },
  {
    name: 'run_workbench_ai_skill',
    description: 'Run a built-in Postman Agent Mode AI Skill (gen-tests, parameterize, diagnose, to-mock) on a request/response.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string', enum: ['gen-tests', 'parameterize', 'diagnose', 'to-mock'] },
        request: { type: 'object' },
        response: { type: 'object' }
      },
      required: ['skill', 'request']
    }
  }
];

export function isMcpWriteTool(toolName: string): boolean {
  const def = ALL_TOOLS.find((t) => t.name === toolName);
  return def ? !def.readOnly : false;
}

function toolResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) }],
    isError
  };
}

const MCP_FULL_INSTRUCTIONS = [
  'You are connected directly to a live proxybro HTTP/HTTPS/WebSocket/SSE debugging proxy via MCP (no CLI or external skill installation required).',
  'Operating rules:',
  '1. Prefer calling `recipe` first (`failures`, `slowest`, `endpoints`, `mocks`, `changes`) for compact Markdown tables instead of dumping raw JSON.',
  '2. When targeting one device/app, pass explicit `clientScope: { mode: "selected", clients: ["..."] }` — proxybro refuses empty client arrays rather than widening to all clients.',
  '3. Use `create_mock` / `update_mock` / `set_mocks_enabled` to mock, block, or forwardTo staging; use `set_recording_enabled` to pause/resume capture; use `focus_app_view` to show filtered views in the user’s open browser App.',
  '4. Verify every mutation by checking affected records or hit counts.'
].join('\n');

const MCP_READONLY_INSTRUCTIONS = [
  'You are connected to proxybro read-only /app/mcp endpoint.',
  'Use `recipe` (`failures`, `slowest`, `endpoints`, `mocks`, `changes`), `list_records`, `get_record`, `list_mocks`, and `focus_app_view` to inspect traffic and highlight records in the open browser App.'
].join('\n');

export async function handleMcpRequest(
  req: JsonRpcRequest,
  ctx: {
    readonly store: ProxybroStore;
    readonly workbench?: WorkbenchStore;
    readonly engine: ProxyEngine;
    readonly proxyPort?: number;
    readonly readOnly: boolean;
    readonly callerClientIp?: string;
  }
): Promise<JsonRpcResponse | null> {
  // Streamable HTTP MCP notifications (e.g. notifications/initialized, notifications/cancelled) have no response body (HTTP 202)
  if (typeof req.method === 'string' && req.method.startsWith('notifications/')) {
    return null;
  }

  const id = req.id ?? null;
  const availableTools = ctx.readOnly ? ALL_TOOLS.filter((t) => t.readOnly) : ALL_TOOLS;

  if (req.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: ctx.readOnly ? 'proxybro-app-mcp' : 'proxybro-mcp',
          version: '0.1.1'
        },
        capabilities: {
          tools: {}
        },
        instructions: ctx.readOnly ? MCP_READONLY_INSTRUCTIONS : MCP_FULL_INSTRUCTIONS
      }
    };
  }

  if (req.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (req.method === 'resources/list') {
    return { jsonrpc: '2.0', id, result: { resources: [] } };
  }

  if (req.method === 'prompts/list') {
    return { jsonrpc: '2.0', id, result: { prompts: [] } };
  }

  if (req.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: availableTools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.readOnly }
        }))
      }
    };
  }

  if (req.method === 'tools/call') {
    const params = req.params ?? {};
    const name = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<
      string,
      unknown
    >;

    const def = availableTools.find((t) => t.name === name);
    if (!def) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32601,
          message: ctx.readOnly
            ? `Tool "${name}" is not available on read-only /app/mcp endpoint.`
            : `Unknown MCP tool "${name}".`
        }
      };
    }

    if (name === 'recipe') {
      const recipeName = args.name as RecipeName;
      const limit = typeof args.limit === 'number' ? args.limit : 20;
      const res = runRecipe(recipeName, ctx.store.listRecords(), ctx.store.listMocks(), limit);
      return { jsonrpc: '2.0', id, result: toolResult(`${res.summary}\n\n${res.table}`) };
    }

    if (name === 'list_records') {
      const limit = typeof args.limit === 'number' ? Math.min(200, Math.max(1, args.limit)) : 50;
      const view: Partial<ViewState> = {
        ...(typeof args.query === 'string' ? { query: args.query } : {}),
        ...(typeof args.client === 'string' ? { clients: [args.client] } : {}),
        includeArchived: args.includeArchived === true
      };
      const matched = ctx.store
        .listRecords()
        .filter((r) => matchesViewFilter(r, view))
        .slice(-limit)
        .reverse()
        .map((r) => ({
          id: r.id,
          kind: r.kind,
          method: r.method,
          status: r.status ?? 'ERR',
          client: r.client.id,
          totalMs: r.timing.totalMs,
          url: r.url,
          mutations: r.mutations.map((m) => `${m.kind}:${m.ruleId}`)
        }));
      return { jsonrpc: '2.0', id, result: toolResult({ count: matched.length, records: matched }) };
    }

    if (name === 'get_record') {
      const rec = ctx.store.getRecord(String(args.id ?? ''));
      if (!rec) return { jsonrpc: '2.0', id, result: toolResult('Record not found', true) };
      return { jsonrpc: '2.0', id, result: toolResult(rec) };
    }

    if (name === 'list_rules') {
      return {
        jsonrpc: '2.0',
        id,
        result: toolResult({
          mocks: ctx.store.listMocks(),
          headers: ctx.store.listHeaderRules(),
          streams: ctx.store.listStreamRules()
        })
      };
    }

    if (name === 'focus_app_view') {
      const view: Partial<ViewState> = {
        ...(typeof args.query === 'string' ? { query: args.query } : {}),
        ...(typeof args.selectedRecordId === 'string' ? { selectedRecordId: args.selectedRecordId } : {}),
        ...(Array.isArray(args.clients) ? { clients: args.clients.map(String) } : {}),
        ...(typeof args.expandStreams === 'boolean' ? { expandStreams: args.expandStreams } : {})
      };
      ctx.store.emit({ type: 'app_focus_view', view });
      return { jsonrpc: '2.0', id, result: toolResult({ ok: true, focused: view }) };
    }

    if (name === 'list_network_profiles') {
      const settings = ctx.store.getSettings();
      return {
        jsonrpc: '2.0',
        id,
        result: toolResult({
          activeNetworkProfileId: settings.activeNetworkProfileId,
          networkProfiles: settings.networkProfiles
        })
      };
    }

    if (name === 'set_network_profile') {
      const current = ctx.store.getSettings();
      if (args.customProfile && typeof args.customProfile === 'object') {
        const cp = args.customProfile as Record<string, unknown>;
        const idVal = typeof cp.id === 'string' && cp.id.trim() ? cp.id.trim() : 'custom-slow';
        const profile = {
          id: idVal,
          name: typeof cp.name === 'string' && cp.name.trim() ? cp.name.trim() : 'Custom Slow',
          latencyMs: Math.max(0, Number(cp.latencyMs ?? 0)),
          ...(typeof cp.downloadBps === 'number' ? { downloadBps: Math.max(0, cp.downloadBps) } : {}),
          ...(typeof cp.uploadBps === 'number' ? { uploadBps: Math.max(0, cp.uploadBps) } : {}),
          ...(cp.offline === true ? { offline: true } : {})
        };
        const updated = ctx.store.updateSettings({
          networkProfiles: [...current.networkProfiles.filter((p) => p.id !== idVal), profile],
          activeNetworkProfileId: idVal
        });
        return {
          jsonrpc: '2.0',
          id,
          result: toolResult({ activeNetworkProfileId: updated.activeNetworkProfileId, profile })
        };
      }
      const nextId = typeof args.profileId === 'string' && args.profileId.trim() ? args.profileId.trim() : null;
      if (nextId && !current.networkProfiles.some((p) => p.id === nextId)) {
        return { jsonrpc: '2.0', id, result: toolResult(`Unknown network profile: ${nextId}`, true) };
      }
      const updated = ctx.store.updateSettings({ activeNetworkProfileId: nextId });
      return {
        jsonrpc: '2.0',
        id,
        result: toolResult({ activeNetworkProfileId: updated.activeNetworkProfileId })
      };
    }

    if (name === 'create_mock') {
      const validated = validateMockRuleInput(args);
      if (!validated.ok) return { jsonrpc: '2.0', id, result: toolResult(validated, true) };
      const created = ctx.store.addMock(validated.value);
      return { jsonrpc: '2.0', id, result: toolResult(created) };
    }

    if (name === 'delete_mock') {
      const ok = ctx.store.deleteMock(String(args.id ?? ''));
      return { jsonrpc: '2.0', id, result: toolResult({ ok }, !ok) };
    }

    if (name === 'update_mock') {
      const targetId = String(args.id ?? '');
      const existing = ctx.store.listMocks().find((m) => m.id === targetId);
      if (!existing) return { jsonrpc: '2.0', id, result: toolResult('Mock not found', true) };
      const validated = validateMockRuleInput({ ...existing, ...args });
      if (!validated.ok) return { jsonrpc: '2.0', id, result: toolResult(validated, true) };
      return { jsonrpc: '2.0', id, result: toolResult(ctx.store.updateMock(targetId, validated.value)) };
    }

    if (name === 'create_header_rule') {
      const validated = validateHeaderRuleInput(args);
      if (!validated.ok) return { jsonrpc: '2.0', id, result: toolResult(validated, true) };
      const created = ctx.store.addHeaderRule(validated.value);
      return { jsonrpc: '2.0', id, result: toolResult(created) };
    }

    if (name === 'delete_header_rule') {
      const ok = ctx.store.deleteHeaderRule(String(args.id ?? ''));
      return { jsonrpc: '2.0', id, result: toolResult({ ok }, !ok) };
    }

    if (name === 'create_stream_rule') {
      const validated = validateStreamRuleInput(args);
      if (!validated.ok) return { jsonrpc: '2.0', id, result: toolResult(validated, true) };
      const created = ctx.store.addStreamRule(validated.value);
      return { jsonrpc: '2.0', id, result: toolResult(created) };
    }

    if (name === 'delete_stream_rule') {
      const ok = ctx.store.deleteStreamRule(String(args.id ?? ''));
      return { jsonrpc: '2.0', id, result: toolResult({ ok }, !ok) };
    }

    if (name === 'send_stream_message') {
      if (args.direction !== 'in' && args.direction !== 'out') {
        return { jsonrpc: '2.0', id, result: toolResult('direction must be "in" or "out"', true) };
      }
      const ok = ctx.engine.sendStreamMessage(String(args.id ?? ''), args.direction, String(args.data ?? ''));
      return { jsonrpc: '2.0', id, result: toolResult({ ok }, !ok) };
    }

    if (name === 'close_stream') {
      if (args.mode !== 'ws_close' && args.mode !== 'tcp_reset') {
        return { jsonrpc: '2.0', id, result: toolResult('mode must be "tcp_reset" or "ws_close"', true) };
      }
      const mode = args.mode as StreamCloseMode;
      const closeReq = {
        mode,
        ...(typeof args.code === 'number' ? { code: args.code } : {}),
        ...(typeof args.reason === 'string' ? { reason: args.reason } : {})
      };
      const closedIds: string[] = [];
      if (typeof args.id === 'string') {
        if (ctx.engine.closeStream(args.id, closeReq)) closedIds.push(args.id);
      } else {
        const query = typeof args.query === 'string' ? args.query : '';
        for (const sid of ctx.engine.listActiveStreamIds()) {
          const rec = ctx.store.getRecord(sid);
          if (rec && (!query || matchesViewFilter(rec, { query }))) {
            if (ctx.engine.closeStream(sid, closeReq)) closedIds.push(sid);
          }
        }
      }
      return { jsonrpc: '2.0', id, result: toolResult({ closedIds }) };
    }

    if (name === 'archive_record') {
      const archived = args.archived !== false;
      if (typeof args.id === 'string' && args.id.trim()) {
        const updated = ctx.store.setRecordArchived(args.id, archived);
        if (!updated) return { jsonrpc: '2.0', id, result: toolResult('Record not found', true) };
        return { jsonrpc: '2.0', id, result: toolResult(updated) };
      }
      const ids = Array.isArray(args.ids) ? args.ids.map(String) : undefined;
      const count = ctx.store.archiveRecords(ids, archived);
      return { jsonrpc: '2.0', id, result: toolResult({ ok: true, count, archived }) };
    }

    if (name === 'delete_archived_records') {
      const ids = Array.isArray(args.ids) ? args.ids.map(String) : undefined;
      const deleted = ctx.store.deleteArchivedRecords(ids);
      return { jsonrpc: '2.0', id, result: toolResult({ ok: true, deleted }) };
    }

    if (name === 'delete_record') {
      const targetId = String(args.id ?? '');
      const rec = ctx.store.getRecord(targetId);
      if (!rec) return { jsonrpc: '2.0', id, result: toolResult('Record not found', true) };
      if (!rec.archived) {
        return { jsonrpc: '2.0', id, result: toolResult('Archive the record before deleting it.', true) };
      }
      const ok = ctx.store.deleteRecord(targetId);
      return { jsonrpc: '2.0', id, result: toolResult({ ok }, !ok) };
    }

    if (name === 'resend_record') {
      const orig = ctx.store.getRecord(String(args.id ?? ''));
      if (!orig) return { jsonrpc: '2.0', id, result: toolResult('Record not found', true) };
      const resent = await ctx.engine.resendRequest(orig, {
        ...(typeof args.method === 'string' ? { method: args.method } : {}),
        ...(typeof args.url === 'string' ? { url: args.url } : {}),
        ...(args.query && typeof args.query === 'object'
          ? { query: args.query as Record<string, string> }
          : {}),
        ...(args.headers && typeof args.headers === 'object'
          ? { headers: args.headers as Record<string, string | string[]> }
          : {}),
        ...(typeof args.body === 'string' ? { body: args.body } : {}),
        ...(ctx.callerClientIp ? { callerClientIp: ctx.callerClientIp } : {})
      });
      return { jsonrpc: '2.0', id, result: toolResult(resent) };
    }

    if (name === 'set_mocks_enabled') {
      const enabled = Boolean(args.enabled);
      const updated = ctx.store.updateSettings({ mocksEnabled: enabled });
      return { jsonrpc: '2.0', id, result: toolResult({ mocksEnabled: updated.mocksEnabled !== false }) };
    }

    if (name === 'set_recording_enabled') {
      const enabled = Boolean(args.enabled);
      const updated = ctx.store.updateSettings({ recordingEnabled: enabled });
      return { jsonrpc: '2.0', id, result: toolResult({ recordingEnabled: updated.recordingEnabled !== false }) };
    }

    if (name === 'configure_failover_relay') {
      const validated = validateFailoverRelayInput(args);
      if (!validated.ok) return { jsonrpc: '2.0', id, result: toolResult(validated, true) };
      const updated = ctx.store.updateSettings({ failoverRelay: validated.value });
      return { jsonrpc: '2.0', id, result: toolResult({ failoverRelay: updated.failoverRelay }) };
    }

    if (name === 'simulate_traffic') {
      if (!ctx.proxyPort) {
        return { jsonrpc: '2.0', id, result: toolResult('Proxy port unavailable for simulation', true) };
      }
      const rounds = typeof args.rounds === 'number' ? args.rounds : 1;
      const result = await runTrafficSimulation({ proxyHost: '127.0.0.1', proxyPort: ctx.proxyPort, rounds });
      return { jsonrpc: '2.0', id, result: toolResult(result) };
    }

    if (name === 'list_workbench') {
      if (!ctx.workbench) return { jsonrpc: '2.0', id, result: toolResult('Workbench unavailable', true) };
      return { jsonrpc: '2.0', id, result: toolResult(ctx.workbench.snapshot()) };
    }

    if (name === 'save_collection_request') {
      if (!ctx.workbench) return { jsonrpc: '2.0', id, result: toolResult('Workbench unavailable', true) };
      const reqItem = args.request as ApiRequestItem | undefined;
      if (!reqItem || typeof reqItem.url !== 'string') {
        return { jsonrpc: '2.0', id, result: toolResult('request.url is required', true) };
      }
      let colId = typeof args.collectionId === 'string' ? args.collectionId : '';
      if (!colId) {
        const col = ctx.workbench.upsertCollection({
          name: typeof args.collectionName === 'string' ? args.collectionName : 'AI Collection'
        });
        colId = col.id;
      }
      const updated = ctx.workbench.saveRequestToCollection(colId, {
        ...reqItem,
        method: reqItem.method || 'GET',
        headers: reqItem.headers ?? {},
        assertions: Array.isArray(reqItem.assertions) ? reqItem.assertions : [],
        extractors: Array.isArray(reqItem.extractors) ? reqItem.extractors : []
      });
      return { jsonrpc: '2.0', id, result: toolResult({ collection: updated }) };
    }

    if (name === 'upsert_environment') {
      if (!ctx.workbench) return { jsonrpc: '2.0', id, result: toolResult('Workbench unavailable', true) };
      const env = ctx.workbench.upsertEnvironment({
        ...(typeof args.id === 'string' ? { id: args.id } : {}),
        name: typeof args.name === 'string' ? args.name : 'Default Environment',
        variables: Array.isArray(args.variables) ? (args.variables as ApiEnvironment['variables']) : []
      });
      return { jsonrpc: '2.0', id, result: toolResult({ environment: env }) };
    }

    if (name === 'send_api_request') {
      const reqItem = args.request as ApiRequestItem | undefined;
      if (!reqItem || typeof reqItem.url !== 'string') {
        return { jsonrpc: '2.0', id, result: toolResult('request.url is required', true) };
      }
      const env =
        typeof args.environmentId === 'string'
          ? ctx.workbench?.getEnvironment(args.environmentId)
          : ctx.workbench?.getActiveEnvironment();
      const result = await runApiRequest(
        {
          id: reqItem.id || `mcp-${Date.now().toString(36)}`,
          name: reqItem.name || `${reqItem.method || 'GET'} ${reqItem.url}`,
          method: reqItem.method || 'GET',
          url: reqItem.url,
          headers: reqItem.headers ?? {},
          ...(reqItem.body !== undefined ? { body: reqItem.body } : {}),
          assertions: Array.isArray(reqItem.assertions) ? reqItem.assertions : [],
          extractors: Array.isArray(reqItem.extractors) ? reqItem.extractors : [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        },
        {
          ...(env ? { environment: env } : {}),
          blockLoopbackTargets: Boolean(ctx.callerClientIp),
          ...(ctx.proxyPort && args.viaProxy !== false ? { proxyUrl: `http://127.0.0.1:${ctx.proxyPort}` } : {})
        }
      );
      return { jsonrpc: '2.0', id, result: toolResult(result, !result.passed && Boolean(result.error)) };
    }

    if (name === 'run_collection') {
      if (!ctx.workbench) return { jsonrpc: '2.0', id, result: toolResult('Workbench unavailable', true) };
      const col = ctx.workbench.getCollection(String(args.collectionId ?? ''));
      if (!col) return { jsonrpc: '2.0', id, result: toolResult('Collection not found', true) };
      const env =
        typeof args.environmentId === 'string'
          ? ctx.workbench.getEnvironment(args.environmentId)
          : ctx.workbench.getActiveEnvironment();
      const result = await runApiCollection(col, {
        ...(env ? { environment: env } : {}),
        blockLoopbackTargets: Boolean(ctx.callerClientIp),
        ...(ctx.proxyPort && args.viaProxy !== false ? { proxyUrl: `http://127.0.0.1:${ctx.proxyPort}` } : {})
      });
      return { jsonrpc: '2.0', id, result: toolResult(result) };
    }

    if (name === 'import_api_collection') {
      if (!ctx.workbench) return { jsonrpc: '2.0', id, result: toolResult('Workbench unavailable', true) };
      const imported = importWorkbenchSource(String(args.source ?? ''));
      const collection = ctx.workbench.upsertCollection(imported.collection);
      const environment =
        imported.suggestedEnvVars.length > 0
          ? ctx.workbench.upsertEnvironment({ name: `${collection.name} Env`, variables: imported.suggestedEnvVars })
          : undefined;
      return { jsonrpc: '2.0', id, result: toolResult({ format: imported.format, collection, ...(environment ? { environment } : {}) }) };
    }

    if (name === 'run_workbench_ai_skill') {
      const skill = args.skill as WorkbenchAiSkillName;
      const request = args.request as ApiRequestItem | undefined;
      if (!request || typeof request.url !== 'string') {
        return { jsonrpc: '2.0', id, result: toolResult('request.url is required', true) };
      }
      const response = args.response as ApiResponseSnapshot | undefined;
      const result = runWorkbenchAiSkill({ skill, request, ...(response ? { response } : {}) });
      return { jsonrpc: '2.0', id, result: toolResult(result) };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` }
  };
}
