import type {
  ContentCategory,
  StatusClass,
  StreamFrame,
  TrafficRecord,
  ViewState
} from './types.js';

export interface ParsedFilterQuery {
  readonly terms: readonly string[];
  readonly exclusions: readonly string[];
  readonly bodyTerms: readonly string[];
}

export function parseFilterQuery(raw: string): ParsedFilterQuery {
  const terms: string[] = [];
  const exclusions: string[] = [];
  const bodyTerms: string[] = [];

  const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  for (const token of tokens) {
    const cleaned = token.replace(/^"|"$/g, '').trim();
    if (!cleaned) continue;
    if (cleaned.startsWith('-') && cleaned.length > 1) {
      exclusions.push(cleaned.slice(1).toLowerCase());
    } else if (cleaned.toLowerCase().startsWith('body:') && cleaned.length > 5) {
      bodyTerms.push(cleaned.slice(5).toLowerCase());
    } else {
      terms.push(cleaned.toLowerCase());
    }
  }

  return { terms, exclusions, bodyTerms };
}

function wildcardIncludes(haystack: string, needle: string): boolean {
  if (!needle.includes('*')) return haystack.includes(needle);
  const escaped = needle
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(escaped, 'i').test(haystack);
}

export function getStatusClass(record: TrafficRecord): StatusClass {
  if (record.error || record.status === undefined) return 'err';
  if (record.status >= 200 && record.status < 300) return '2xx';
  if (record.status >= 300 && record.status < 400) return '3xx';
  if (record.status >= 400 && record.status < 500) return '4xx';
  if (record.status >= 500) return '5xx';
  return 'err';
}

export function getContentCategory(record: TrafficRecord): ContentCategory {
  if (record.kind === 'ws' || record.kind === 'sse') return 'stream';
  const ct = (record.contentType ?? '').toLowerCase();
  if (ct.includes('json')) return 'json';
  if (ct.includes('html')) return 'html';
  if (ct.includes('javascript') || ct.includes('ecmascript')) return 'js';
  if (ct.includes('css')) return 'css';
  if (ct.includes('image/')) return 'image';
  if (ct.includes('protobuf') || ct.includes('grpc')) return 'protobuf';
  return 'other';
}

function getSearchableBodyText(record: TrafficRecord): string {
  const parts: string[] = [];
  if (record.requestBody?.encoding === 'utf8') parts.push(record.requestBody.content);
  if (record.responseBody?.encoding === 'utf8') parts.push(record.responseBody.content);
  if (record.frames) {
    for (const frame of record.frames) {
      parts.push(frame.data);
    }
  }
  return parts.join('\n').toLowerCase();
}

export function matchesViewFilter(record: TrafficRecord, view: Partial<ViewState>): boolean {
  if (!view.includeArchived && record.archived) return false;

  if (view.clients && view.clients.length > 0 && !view.clients.includes(record.client.id)) {
    return false;
  }

  if (view.timeRange) {
    const [fromTs, toTs] = view.timeRange;
    const startInRange = record.timing.startedAt >= fromTs && record.timing.startedAt <= toTs;
    const frameInRange =
      view.expandStreams !== false &&
      Boolean(record.frames?.some((f) => f.timestamp >= fromTs && f.timestamp <= toTs));
    if (!startInRange && !frameInRange) {
      return false;
    }
  }

  if (view.hosts && view.hosts.length > 0 && !view.hosts.includes(record.host)) {
    return false;
  }

  if (view.methods && view.methods.length > 0 && !view.methods.includes(record.method.toUpperCase())) {
    return false;
  }

  if (view.kinds && view.kinds.length > 0 && !view.kinds.includes(record.kind)) {
    return false;
  }

  if (view.statusClasses && view.statusClasses.length > 0) {
    if (!view.statusClasses.includes(getStatusClass(record))) return false;
  }

  if (view.types && view.types.length > 0) {
    if (!view.types.includes(getContentCategory(record))) return false;
  }

  if (view.query && view.query.trim()) {
    const parsed = parseFilterQuery(view.query);
    const haystack = [
      record.method,
      record.url,
      record.host,
      record.path,
      record.client.id,
      record.client.label,
      String(record.status ?? ''),
      record.contentType ?? '',
      record.error ?? ''
    ]
      .join(' ')
      .toLowerCase();

    for (const term of parsed.terms) {
      if (!wildcardIncludes(haystack, term)) return false;
    }
    for (const excl of parsed.exclusions) {
      if (wildcardIncludes(haystack, excl)) return false;
    }
    if (parsed.bodyTerms.length > 0) {
      const bodyText = getSearchableBodyText(record);
      for (const bTerm of parsed.bodyTerms) {
        if (!wildcardIncludes(bodyText, bTerm)) return false;
      }
    }
  }

  return true;
}

export interface SidebarCount {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

export interface SidebarStreamSummary {
  readonly id: string;
  readonly seq?: number;
  readonly kind: 'ws' | 'sse';
  readonly host: string;
  readonly path: string;
  readonly clientId: string;
  readonly clientLabel: string;
  readonly frameCount: number;
  readonly open: boolean;
  readonly startedAt: number;
}

export interface SidebarSummary {
  readonly clients: readonly SidebarCount[];
  readonly hosts: readonly SidebarCount[];
  readonly streams: readonly SidebarStreamSummary[];
  readonly streamCount: number;
  readonly totalInScope: number;
}

/**
 * Computes sidebar counts narrowed by the picked clients and timeline range,
 * while keeping the full client list visible so users can switch clients freely.
 */
export function summarizeSidebar(
  records: readonly TrafficRecord[],
  options: {
    readonly selectedClients?: readonly string[];
    readonly timeRange?: readonly [number, number];
    readonly includeArchived?: boolean;
  } = {}
): SidebarSummary {
  const clientMap = new Map<string, { label: string; count: number }>();
  const hostMap = new Map<string, number>();
  const streams: SidebarStreamSummary[] = [];
  let totalInScope = 0;

  for (const rec of records) {
    if (!options.includeArchived && rec.archived) continue;
    if (options.timeRange) {
      const [fromTs, toTs] = options.timeRange;
      if (rec.timing.startedAt < fromTs || rec.timing.startedAt > toTs) continue;
    }

    const existingClient = clientMap.get(rec.client.id);
    if (existingClient) {
      existingClient.count += 1;
    } else {
      clientMap.set(rec.client.id, { label: rec.client.label, count: 1 });
    }

    if (
      options.selectedClients &&
      options.selectedClients.length > 0 &&
      !options.selectedClients.includes(rec.client.id)
    ) {
      continue;
    }

    totalInScope += 1;
    hostMap.set(rec.host, (hostMap.get(rec.host) ?? 0) + 1);
    if (rec.kind === 'ws' || rec.kind === 'sse') {
      streams.push({
        id: rec.id,
        ...(rec.seq !== undefined ? { seq: rec.seq } : {}),
        kind: rec.kind,
        host: rec.host,
        path: rec.path || '/',
        clientId: rec.client.id,
        clientLabel: rec.client.label || rec.client.id,
        frameCount: rec.frames?.length ?? 0,
        open: rec.streamState !== 'closed',
        startedAt: rec.timing.startedAt
      });
    }
  }

  streams.sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    return b.startedAt - a.startedAt;
  });

  const clients: SidebarCount[] = [...clientMap.entries()]
    .map(([id, v]) => ({ id, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const hosts: SidebarCount[] = [...hostMap.entries()]
    .map(([host, count]) => ({ id: host, label: host, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return { clients, hosts, streams, streamCount: streams.length, totalInScope };
}

export type TrafficListEntry =
  | {
      readonly entryType: 'record';
      readonly key: string;
      readonly timestamp: number;
      readonly record: TrafficRecord;
    }
  | {
      readonly entryType: 'stream_frame';
      readonly key: string;
      readonly timestamp: number;
      readonly record: TrafficRecord;
      readonly frame: StreamFrame;
      readonly frameIndex: number;
    };

/**
 * Builds a unified, chronologically sorted (newest-first) traffic list.
 * When `expandStreams` is enabled (the default), WebSocket and SSE frames are
 * interleaved directly alongside HTTP/HTTPS records by their exact timestamps.
 */
export function buildTrafficListEntries(
  records: readonly TrafficRecord[],
  options: {
    readonly expandStreams?: boolean;
    readonly timeRange?: readonly [number, number];
    readonly query?: string;
  } = {}
): readonly TrafficListEntry[] {
  const expandStreams = options.expandStreams !== false;
  const parsedBodyTerms = options.query?.trim() ? parseFilterQuery(options.query).bodyTerms : [];
  const entries: TrafficListEntry[] = [];

  for (const record of records) {
    const inRange =
      !options.timeRange ||
      (record.timing.startedAt >= options.timeRange[0] &&
        record.timing.startedAt <= options.timeRange[1]);

    if (inRange) {
      entries.push({
        entryType: 'record',
        key: record.id,
        timestamp: record.timing.startedAt,
        record
      });
    }

    if (expandStreams && (record.kind === 'ws' || record.kind === 'sse') && record.frames?.length) {
      for (let idx = 0; idx < record.frames.length; idx += 1) {
        const frame = record.frames[idx]!;
        if (options.timeRange) {
          if (frame.timestamp < options.timeRange[0] || frame.timestamp > options.timeRange[1]) {
            continue;
          }
        }
        if (parsedBodyTerms.length > 0) {
          const frameText = `${frame.event ?? ''} ${frame.data}`.toLowerCase();
          if (!parsedBodyTerms.every((term) => wildcardIncludes(frameText, term))) {
            continue;
          }
        }
        entries.push({
          entryType: 'stream_frame',
          key: `${record.id}::frame::${frame.id}`,
          timestamp: frame.timestamp,
          record,
          frame,
          frameIndex: idx + 1
        });
      }
    }
  }

  entries.sort((a, b) => {
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
    if (a.record.id !== b.record.id) {
      return (b.record.seq ?? 0) - (a.record.seq ?? 0);
    }
    if (a.entryType !== b.entryType) {
      return a.entryType === 'stream_frame' ? -1 : 1;
    }
    if (a.entryType === 'stream_frame' && b.entryType === 'stream_frame') {
      return b.frameIndex - a.frameIndex;
    }
    return 0;
  });

  return entries;
}

const PAYLOAD_DISCRIMINATOR_KEYS = [
  'type',
  'event',
  'op',
  'action',
  'kind',
  'channel',
  'topic',
  'symbol',
  'method',
  'operationName'
] as const;

/**
 * Extracts a compact structural key from a request or stream payload so
 * consecutive messages with the same schema/discriminator (e.g. price ticks for
 * the same symbol or repeated GraphQL operations) collapse into one group.
 */
export function extractPayloadStructureKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const keys = Object.keys(obj).sort().slice(0, 12).join(',');
        const discriminators: string[] = [];
        for (const k of PAYLOAD_DISCRIMINATOR_KEYS) {
          const val = obj[k];
          if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
            discriminators.push(`${k}=${String(val).slice(0, 32)}`);
          }
        }
        return discriminators.length > 0
          ? `json:{${keys}}|${discriminators.join('&')}`
          : `json:{${keys}}`;
      }
      if (Array.isArray(parsed)) {
        const first = parsed[0];
        if (first && typeof first === 'object' && !Array.isArray(first)) {
          return `json:arr:{${Object.keys(first as Record<string, unknown>).sort().slice(0, 8).join(',')}}`;
        }
        return `json:arr:${typeof first}`;
      }
    } catch {
      // fall through to text normalization
    }
  }
  return `text:${trimmed.replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 64)}`;
}

export type RestGroupKeyMode = 'default' | 'endpoint_status' | 'endpoint' | 'host';

export type StreamGroupKeyMode = 'auto' | 'event_only' | 'json_fields' | 'exact_payload';

export interface GroupingKeyConfig {
  readonly restMode?: RestGroupKeyMode;
  readonly streamMode?: StreamGroupKeyMode;
  readonly streamJsonFields?: readonly string[];
}

function tryParseJsonPayload(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  // Support SSE frames like `event: order\ndata: {"orderId":"ord_881","step":"packed"}`
  const dataLines: string[] = [];
  for (const line of trimmed.split('\n')) {
    const m = /^\s*data\s*:\s*(.*)$/.exec(line);
    if (m) dataLines.push(m[1]!);
  }
  if (dataLines.length > 0) {
    const joined = dataLines.join('\n').trim();
    if (joined.startsWith('{') || joined.startsWith('[')) {
      try {
        return JSON.parse(joined) as unknown;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function getNestedFieldValue(obj: unknown, dotPath: string): unknown {
  let cur: unknown = obj;
  for (const part of dotPath.split('.').map((s) => s.trim()).filter(Boolean)) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function extractCustomJsonFieldsKey(raw: string, fields: readonly string[]): string | null {
  const cleaned = fields.map((f) => f.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  const parsed = tryParseJsonPayload(raw);
  if (parsed === null || typeof parsed !== 'object') return null;
  const pairs: string[] = [];
  for (const field of cleaned) {
    const val = getNestedFieldValue(parsed, field);
    if (val !== undefined) {
      const rendered = typeof val === 'object' ? JSON.stringify(val) : String(val);
      pairs.push(`${field}=${rendered.slice(0, 64)}`);
    } else {
      pairs.push(`${field}=<missing>`);
    }
  }
  return `fields:${pairs.join('&')}`;
}

/**
 * Computes a deterministic grouping key for consecutive identical traffic items:
 * - HTTP/HTTPS/WS/SSE records: configurable REST key mode (default: client, method,
 *   scheme, host, path, query, request body structure key + status).
 * - Stream frames: configurable stream event key mode (`auto`, `event_only`,
 *   `json_fields` by dot-path list, or `exact_payload`).
 */
export function getTrafficEntryGroupKey(
  entry: TrafficListEntry,
  grouping?: GroupingKeyConfig
): string {
  if (entry.entryType === 'stream_frame') {
    const { record, frame } = entry;
    const mode: StreamGroupKeyMode = grouping?.streamMode ?? 'auto';
    if (mode === 'event_only') {
      return `stream_frame|${record.id}|${frame.direction}|${frame.opcode}|event:${frame.event ?? ''}`;
    }
    if (mode === 'exact_payload') {
      return `stream_frame|${record.id}|${frame.direction}|${frame.opcode}|${frame.event ?? ''}|exact:${frame.data}`;
    }
    if (mode === 'json_fields') {
      const customKey = extractCustomJsonFieldsKey(frame.data, grouping?.streamJsonFields ?? []);
      if (customKey) {
        return `stream_frame|${record.id}|${frame.direction}|${frame.opcode}|${frame.event ?? ''}|${customKey}`;
      }
    }
    const payloadKey = extractPayloadStructureKey(frame.data);
    return `stream_frame|${record.id}|${frame.direction}|${frame.opcode}|${frame.event ?? ''}|${payloadKey}`;
  }

  const { record } = entry;
  const restMode: RestGroupKeyMode = grouping?.restMode ?? 'default';
  const statusSig = record.error ? `err:${record.error}` : String(record.status ?? 'pending');
  if (restMode === 'host') {
    return `record|host|${record.host}`;
  }
  if (restMode === 'endpoint') {
    return `record|endpoint|${record.method.toUpperCase()}|${record.scheme}://${record.host}${record.path}`;
  }
  if (restMode === 'endpoint_status') {
    return `record|endpoint_status|${record.method.toUpperCase()}|${record.scheme}://${record.host}${record.path}|${statusSig}`;
  }
  let reqBodySig = '';
  if (record.requestBody) {
    reqBodySig =
      record.requestBody.encoding === 'utf8'
        ? extractPayloadStructureKey(record.requestBody.content)
        : `bin:${record.requestBody.byteLength}`;
  }
  return `record|${record.client.id}|${record.kind}|${record.method.toUpperCase()}|${record.scheme}://${record.host}${record.path}${record.query ? `?${record.query}` : ''}|${reqBodySig}|${statusSig}`;
}

export type TrafficDisplayRow =
  | {
      readonly rowType: 'entry';
      readonly key: string;
      readonly entry: TrafficListEntry;
      readonly groupMember?: boolean;
      readonly parentGroupKey?: string;
    }
  | {
      readonly rowType: 'group';
      readonly key: string;
      readonly groupSignature: string;
      readonly entries: readonly TrafficListEntry[];
      readonly latest: TrafficListEntry;
      readonly oldest: TrafficListEntry;
      readonly count: number;
      readonly expanded: boolean;
    };

/**
 * Collapses consecutive runs of >= 2 entries that share the same group key
 * (same request key for records, or same stream + response/payload key for stream frames).
 * Expanded group keys are materialized inline directly beneath their group header row.
 */
export function groupConsecutiveTrafficEntries(
  entries: readonly TrafficListEntry[],
  options: {
    readonly groupConsecutive?: boolean;
    readonly expandedGroupKeys?: ReadonlySet<string>;
    readonly grouping?: GroupingKeyConfig;
  } = {}
): readonly TrafficDisplayRow[] {
  if (options.groupConsecutive === false) {
    return entries.map((entry) => ({ rowType: 'entry', key: entry.key, entry }));
  }

  const rows: TrafficDisplayRow[] = [];
  let i = 0;
  while (i < entries.length) {
    const first = entries[i]!;
    const sig = getTrafficEntryGroupKey(first, options.grouping);
    let j = i + 1;
    while (j < entries.length && getTrafficEntryGroupKey(entries[j]!, options.grouping) === sig) {
      j += 1;
    }

    const runLength = j - i;
    if (runLength === 1) {
      rows.push({ rowType: 'entry', key: first.key, entry: first });
    } else {
      const runEntries = entries.slice(i, j);
      const groupRowKey = `group::${first.key}`;
      const expanded = Boolean(options.expandedGroupKeys?.has(groupRowKey));
      rows.push({
        rowType: 'group',
        key: groupRowKey,
        groupSignature: sig,
        entries: runEntries,
        latest: runEntries[0]!,
        oldest: runEntries[runEntries.length - 1]!,
        count: runLength,
        expanded
      });
      if (expanded) {
        for (const member of runEntries) {
          rows.push({
            rowType: 'entry',
            key: member.key,
            entry: member,
            groupMember: true,
            parentGroupKey: groupRowKey
          });
        }
      }
    }
    i = j;
  }

  return rows;
}
