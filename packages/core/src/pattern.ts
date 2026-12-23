export interface ParsedUrlPattern {
  readonly scheme?: string;
  readonly host?: string;
  readonly path: string;
  readonly query?: string;
}

function escapeRegex(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegex(pattern: string, singleSegmentStar: boolean): RegExp {
  let out = '^';
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '*' && pattern[i + 1] === '*') {
      // Collapse /**/ into optional segment group when surrounded by slashes
      if (pattern[i - 1] === '/' && pattern[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 3;
      } else {
        out += '.*';
        i += 2;
      }
    } else if (pattern[i] === '*') {
      out += singleSegmentStar ? '[^/]+' : '[^.]*';
      i += 1;
    } else {
      out += escapeRegex(pattern[i] ?? '');
      i += 1;
    }
  }
  out += '$';
  return new RegExp(out);
}

/**
 * Parses a proxybro URL pattern:
 * - Full URL with scheme: `https://api.example.com/v1/*?a=1` (scheme is strictly enforced)
 * - Host + path (any scheme): `api.example.com/v1/**` or `*.example.com/v1/*`
 * - Path only (any host, any scheme): `/v1/users/*`
 */
export function parseUrlPattern(rawPattern: string): ParsedUrlPattern {
  const trimmed = rawPattern.trim();
  const qIndex = trimmed.indexOf('?');
  const withoutQuery = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed;
  const query = qIndex >= 0 ? trimmed.slice(qIndex + 1) : undefined;

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/.exec(withoutQuery);
  if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase();
    const rest = schemeMatch[2] ?? '';
    const slashIndex = rest.indexOf('/');
    const host = (slashIndex >= 0 ? rest.slice(0, slashIndex) : rest).toLowerCase();
    const path = slashIndex >= 0 ? rest.slice(slashIndex) : '/';
    return {
      scheme,
      ...(host ? { host } : {}),
      path,
      ...(query !== undefined ? { query } : {})
    };
  }

  if (withoutQuery.startsWith('/')) {
    return {
      path: withoutQuery,
      ...(query !== undefined ? { query } : {})
    };
  }

  const slashIndex = withoutQuery.indexOf('/');
  const host = (slashIndex >= 0 ? withoutQuery.slice(0, slashIndex) : withoutQuery).toLowerCase();
  const path = slashIndex >= 0 ? withoutQuery.slice(slashIndex) : '/**';
  return {
    ...(host && host !== '*' ? { host } : {}),
    path,
    ...(query !== undefined ? { query } : {})
  };
}

export function matchHostPattern(hostPattern: string, actualHost: string): boolean {
  const p = hostPattern.trim().toLowerCase();
  const h = actualHost.trim().toLowerCase();
  if (!p || p === '*' || p === '**') return true;
  if (!p.includes('*')) return p === h;
  return globToRegex(p, false).test(h);
}

export function matchMethod(ruleMethod: string, actualMethod: string): boolean {
  const normalized = ruleMethod.trim().toUpperCase();
  if (!normalized || normalized === 'ALL' || normalized === '*') return true;
  return normalized === actualMethod.trim().toUpperCase();
}

/**
 * Matches a concrete request URL against a proxybro URL pattern:
 * - `*` matches one path segment (`[^/]+`)
 * - `**` matches any path segments (`.*`)
 * - Full URL scheme is strictly enforced (`https://` never matches `http://`)
 * - Query string in pattern requires exact query match
 */
export function matchUrlPattern(rawPattern: string, rawUrl: string): boolean {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return false;
  }

  const pattern = parseUrlPattern(rawPattern);
  const actualScheme = parsedUrl.protocol.replace(/:$/, '').toLowerCase();
  const actualHost = parsedUrl.host.toLowerCase();
  const actualHostname = parsedUrl.hostname.toLowerCase();
  const actualPath = parsedUrl.pathname || '/';
  const actualQuery = parsedUrl.search.startsWith('?') ? parsedUrl.search.slice(1) : '';

  if (pattern.scheme && pattern.scheme !== actualScheme) {
    return false;
  }

  if (pattern.host) {
    const hostMatches =
      matchHostPattern(pattern.host, actualHost) ||
      (!pattern.host.includes(':') && matchHostPattern(pattern.host, actualHostname));
    if (!hostMatches) return false;
  }

  if (pattern.query !== undefined && pattern.query !== actualQuery) {
    return false;
  }

  const pathRegex = globToRegex(pattern.path, true);
  return pathRegex.test(actualPath);
}

/**
 * Computes destination URL for a `forwardTo` rule while preserving
 * incoming query string and any suffix after a wildcard prefix.
 */
export function resolveForwardUrl(rawUrl: string, forwardTo: string, urlPattern?: string): string {
  const incoming = new URL(rawUrl);
  const trimmedForward = forwardTo.trim();

  // Path-only forward on the same origin (e.g. "/v2/items")
  if (trimmedForward.startsWith('/')) {
    const target = new URL(incoming.toString());
    target.pathname = trimmedForward;
    return target.toString();
  }

  const target = new URL(trimmedForward);
  if (urlPattern) {
    const parsedPattern = parseUrlPattern(urlPattern);
    const wildcardIdx = parsedPattern.path.indexOf('**');
    if (wildcardIdx >= 0) {
      const prefix = parsedPattern.path.slice(0, wildcardIdx);
      if (incoming.pathname.startsWith(prefix)) {
        const suffix = incoming.pathname.slice(prefix.length).replace(/^\/+/, '');
        if (suffix) {
          const basePath = target.pathname.endsWith('/') ? target.pathname : `${target.pathname}/`;
          target.pathname = `${basePath}${suffix}`;
        }
      }
    }
  }
  if (!target.search && incoming.search) {
    target.search = incoming.search;
  }
  return target.toString();
}
