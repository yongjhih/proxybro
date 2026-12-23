import {
  DEFAULT_BIND_HOST,
  DEFAULT_PORT,
  DEFAULT_PORT_FALLBACK_RANGE,
  buildViewLink,
  createEmptyViewState,
  decodeViewParams,
  parseHostedHash,
  type ViewState
} from '@proxybro/core';

export interface BootstrapSession {
  readonly isHosted: boolean;
  readonly proxyUrl: string;
  readonly apiKey?: string;
  readonly initialView: ViewState;
}

export function sanitizeProxyUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

/**
 * Bootstraps connection parameters & initial ViewState from URL.
 * Security invariant: on hosted static pages, `#key=` is moved into tab-scoped
 * `history.state` and scrubbed from `location.hash` — NEVER written to
 * localStorage, sessionStorage, IndexedDB, or document.cookie.
 * `#proxy=` is restricted strictly to http:/https: origins (prevents javascript: DOM XSS).
 */
export function bootstrapFromLocation(defaultPort?: number): BootstrapSession {
  const effectivePort =
    typeof defaultPort === 'number' && Number.isInteger(defaultPort) && defaultPort >= 1 && defaultPort <= 65535
      ? defaultPort
      : DEFAULT_PORT;

  if (typeof window === 'undefined') {
    return {
      isHosted: false,
      proxyUrl: `http://${DEFAULT_BIND_HOST}:${effectivePort}`,
      initialView: createEmptyViewState()
    };
  }

  const host = window.location.hostname;
  const isLocalHost = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  const isHosted = !isLocalHost;

  if (isHosted) {
    const extracted = parseHostedHash(window.location.hash);
    const prevState = (window.history.state ?? {}) as { proxybroKey?: string; proxybroUrl?: string };
    const apiKey = extracted.apiKey ?? prevState.proxybroKey;
    const proxyUrl =
      sanitizeProxyUrl(extracted.proxyUrl) ??
      sanitizeProxyUrl(prevState.proxybroUrl) ??
      `http://${DEFAULT_BIND_HOST}:${effectivePort}`;

    if (extracted.apiKey) {
      window.history.replaceState(
        { ...prevState, proxybroKey: apiKey, proxybroUrl: proxyUrl },
        '',
        `${window.location.pathname}${window.location.search}${extracted.cleanedHash}`
      );
    }

    return {
      isHosted: true,
      proxyUrl,
      ...(apiKey ? { apiKey } : {}),
      initialView: extracted.view ?? createEmptyViewState()
    };
  }

  const params = new URLSearchParams(window.location.search);
  const initialView = decodeViewParams(params);
  // Same-origin local proxy when served from :8888, or Vite dev proxy on :5173
  const proxyUrl = window.location.port === '5173' ? '' : window.location.origin;

  return {
    isHosted: false,
    proxyUrl,
    initialView
  };
}

export function isLoopbackProxyUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    const h = parsed.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1';
  } catch {
    return false;
  }
}

export function getLoopbackFallbackUrls(
  baseUrl: string,
  range = DEFAULT_PORT_FALLBACK_RANGE
): readonly string[] {
  if (!isLoopbackProxyUrl(baseUrl)) return [];
  try {
    const parsed = new URL(baseUrl.trim());
    const basePort = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
    if (!Number.isInteger(basePort) || basePort < 1 || basePort > 65535) return [];
    const urls: string[] = [];
    const maxOffset = Math.max(1, range);
    for (let offset = 1; offset < maxOffset; offset++) {
      const nextPort = basePort + offset;
      if (nextPort > 65535) break;
      urls.push(`${parsed.protocol}//${parsed.hostname}:${nextPort}`);
    }
    return urls;
  } catch {
    return [];
  }
}

export interface DiscoverLoopbackOptions {
  readonly range?: number | undefined;
  readonly defaultPort?: number | undefined;
  readonly apiKey?: string | undefined;
  readonly sessionToken?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

/**
 * When the configured localhost proxy port is occupied and the proxy server
 * auto-incremented (e.g. 8888 -> 8889), probe consecutive loopback ports for a
 * live proxybro `/api/health` endpoint. Strictly restricted to loopback origins.
 */
export async function discoverLoopbackProxyUrl(
  baseUrl: string,
  opts?: DiscoverLoopbackOptions
): Promise<string | null> {
  const range = opts?.range ?? DEFAULT_PORT_FALLBACK_RANGE;
  const candidateSet = new Set<string>(getLoopbackFallbackUrls(baseUrl, range));
  if (
    typeof opts?.defaultPort === 'number' &&
    Number.isInteger(opts.defaultPort) &&
    opts.defaultPort >= 1 &&
    opts.defaultPort <= 65535
  ) {
    const defaultOrigin = `http://${DEFAULT_BIND_HOST}:${opts.defaultPort}`;
    if (defaultOrigin !== baseUrl) {
      candidateSet.add(defaultOrigin);
      for (const u of getLoopbackFallbackUrls(defaultOrigin, range)) {
        if (u !== baseUrl) candidateSet.add(u);
      }
    }
  }
  const candidates = [...candidateSet];
  if (candidates.length === 0) return null;

  const headers: Record<string, string> = {};
  if (opts?.apiKey) headers['x-proxybro-key'] = opts.apiKey;
  if (opts?.sessionToken) headers['x-proxybro-session'] = opts.sessionToken;
  const timeoutMs = opts?.timeoutMs ?? 800;

  const probe = async (candidate: string): Promise<string | null> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const res = await fetch(`${candidate}/api/health`, {
        headers,
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: unknown;
        port?: unknown;
        recordCount?: unknown;
      };
      if (data.ok === true && typeof data.port === 'number' && typeof data.recordCount === 'number') {
        return candidate;
      }
      return null;
    } catch {
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  // Probe in small ordered batches so we always prefer the lowest auto-hopped port
  const batchSize = 5;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    const results = await Promise.all(slice.map(probe));
    const found = results.find((u): u is string => u !== null);
    if (found) return found;
  }
  return null;
}

export function syncViewToUrl(view: ViewState, isHosted: boolean): void {
  if (typeof window === 'undefined') return;
  const link = buildViewLink(view, isHosted);
  if (isHosted) {
    const nextHash = link === '#' ? '' : link;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${window.location.search}${nextHash}`
      );
    }
  } else {
    const nextSearch = link === '?' ? '' : link;
    if (window.location.search !== nextSearch) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${nextSearch}${window.location.hash}`
      );
    }
  }
}
