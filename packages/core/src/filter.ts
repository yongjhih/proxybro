import type {
  ContentCategory,
  StatusClass,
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
    if (record.timing.startedAt < fromTs || record.timing.startedAt > toTs) {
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

export interface SidebarSummary {
  readonly clients: readonly SidebarCount[];
  readonly hosts: readonly SidebarCount[];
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
  let streamCount = 0;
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
      streamCount += 1;
    }
  }

  const clients: SidebarCount[] = [...clientMap.entries()]
    .map(([id, v]) => ({ id, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const hosts: SidebarCount[] = [...hostMap.entries()]
    .map(([host, count]) => ({ id: host, label: host, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return { clients, hosts, streamCount, totalInScope };
}
