import type {
  ContentCategory,
  StatusClass,
  TrafficKind,
  ViewState
} from './types.js';

export function createEmptyViewState(): ViewState {
  return {
    query: '',
    statusClasses: [],
    methods: [],
    types: [],
    kinds: [],
    hosts: [],
    clients: [],
    includeArchived: false,
    expandStreams: true,
    groupConsecutive: true
  };
}

function splitCsv(val: string | null): string[] {
  if (!val) return [];
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function encodeViewParams(view: ViewState): URLSearchParams {
  const params = new URLSearchParams();
  if (view.query.trim()) params.set('q', view.query.trim());
  if (view.statusClasses.length > 0) params.set('status', view.statusClasses.join(','));
  if (view.methods.length > 0) params.set('method', view.methods.join(','));
  if (view.types.length > 0) params.set('type', view.types.join(','));
  if (view.kinds.length > 0) params.set('kind', view.kinds.join(','));
  if (view.hosts.length > 0) params.set('host', view.hosts.join(','));
  if (view.clients.length > 0) params.set('client', view.clients.join(','));
  if (view.timeRange) params.set('range', `${view.timeRange[0]}..${view.timeRange[1]}`);
  if (view.includeArchived) params.set('archived', '1');
  if (view.expandStreams === false) params.set('streams', '0');
  if (view.groupConsecutive === false) params.set('group', '0');
  if (view.selectedRecordId) params.set('id', view.selectedRecordId);
  return params;
}

export function decodeViewParams(params: URLSearchParams): ViewState {
  const rangeRaw = params.get('range');
  let timeRange: readonly [number, number] | undefined;
  if (rangeRaw) {
    const [a, b] = rangeRaw.split('..').map(Number);
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && a <= b) {
      timeRange = [a, b];
    }
  }
  const selectedRecordId = params.get('id') ?? undefined;
  return {
    query: params.get('q') ?? '',
    statusClasses: splitCsv(params.get('status')) as StatusClass[],
    methods: splitCsv(params.get('method')),
    types: splitCsv(params.get('type')) as ContentCategory[],
    kinds: splitCsv(params.get('kind')) as TrafficKind[],
    hosts: splitCsv(params.get('host')),
    clients: splitCsv(params.get('client')),
    ...(timeRange ? { timeRange } : {}),
    includeArchived: params.get('archived') === '1',
    expandStreams: params.get('streams') !== '0',
    groupConsecutive: params.get('group') !== '0',
    ...(selectedRecordId ? { selectedRecordId } : {})
  };
}

/**
 * Local proxybro App link: `?q=...&id=...`
 * Hosted static App link: `#view=...` (never transmitted in HTTP requests to static host)
 */
export function buildViewLink(view: ViewState, hosted: boolean): string {
  const encoded = encodeViewParams(view).toString();
  if (!encoded) return hosted ? '#' : '?';
  return hosted ? `#view=${encodeURIComponent(encoded)}` : `?${encoded}`;
}

export interface HostedHashExtraction {
  readonly view?: ViewState;
  readonly apiKey?: string;
  readonly proxyUrl?: string;
  readonly cleanedHash: string;
}

/**
 * Extracts `#view=`, `#key=`, and `#proxy=` from a URL hash fragment.
 * Returns `cleanedHash` with `#key=` stripped so callers can scrub the address bar
 * without ever writing keys to localStorage, sessionStorage, IndexedDB, or cookies.
 */
export function parseHostedHash(rawHash: string): HostedHashExtraction {
  const stripped = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const hashParams = new URLSearchParams(stripped);
  const viewEncoded = hashParams.get('view');
  const apiKey = hashParams.get('key') ?? undefined;
  const proxyUrl = hashParams.get('proxy') ?? undefined;

  const view = viewEncoded ? decodeViewParams(new URLSearchParams(viewEncoded)) : undefined;

  hashParams.delete('key');
  const remaining = hashParams.toString();

  return {
    ...(view ? { view } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(proxyUrl ? { proxyUrl } : {}),
    cleanedHash: remaining ? `#${remaining}` : ''
  };
}
