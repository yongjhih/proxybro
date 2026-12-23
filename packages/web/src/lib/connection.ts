import {
  DEFAULT_BIND_HOST,
  DEFAULT_PORT,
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

export function syncViewToUrl(view: ViewState, isHosted: boolean): void {
  if (typeof window === 'undefined') return;
  const link = buildViewLink(view, isHosted);
  if (isHosted) {
    const nextHash = link === '#' ? '' : link;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  } else {
    const nextSearch = link === '?' ? '' : link;
    if (window.location.search !== nextSearch) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextSearch}${window.location.hash}`);
    }
  }
}
