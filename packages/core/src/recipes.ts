import type { MockRule, RecipeName, RecipeResult, TrafficRecord } from './types.js';

function formatMarkdownTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const escapeCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const headerLine = `| ${headers.map(escapeCell).join(' | ')} |`;
  const sepLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.map((r) => `| ${r.map(escapeCell).join(' | ')} |`);
  return [headerLine, sepLine, ...bodyLines].join('\n');
}

function normalizePathForGrouping(path: string): string {
  return path
    .split('/')
    .map((seg) => {
      if (!seg) return '';
      if (/^\d+$/.test(seg)) return ':id';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':uuid';
      return seg;
    })
    .join('/');
}

function recRef(r: TrafficRecord): string {
  return r.seq !== undefined ? `#${r.seq}` : r.id;
}

export function runRecipe(
  recipe: RecipeName,
  records: readonly TrafficRecord[],
  mocks: readonly MockRule[] = [],
  limit = 20
): RecipeResult {
  const active = records.filter((r) => !r.archived);

  if (recipe === 'failures') {
    const failed = active
      .filter((r) => Boolean(r.error) || (r.status !== undefined && r.status >= 400))
      .slice(-limit)
      .reverse();
    const rows = failed.map((r) => [
      recRef(r),
      r.client.id,
      r.method,
      r.error ? `ERR: ${r.error}` : String(r.status),
      `${r.timing.totalMs}ms`,
      r.url
    ]);
    return {
      recipe,
      summary: `${failed.length} failing request(s) found.`,
      table:
        rows.length > 0
          ? formatMarkdownTable(['#', 'Client', 'Method', 'Status', 'Time', 'URL'], rows)
          : '_No failing requests._',
      rowCount: rows.length
    };
  }

  if (recipe === 'slowest') {
    const slowest = [...active]
      .sort((a, b) => b.timing.totalMs - a.timing.totalMs)
      .slice(0, limit);
    const rows = slowest.map((r) => [
      recRef(r),
      `${r.timing.totalMs}ms`,
      `${r.timing.waitingMs}ms`,
      `${r.timing.downloadingMs}ms`,
      r.method,
      String(r.status ?? 'ERR'),
      r.url
    ]);
    return {
      recipe,
      summary: `Top ${rows.length} slowest request(s).`,
      table:
        rows.length > 0
          ? formatMarkdownTable(['#', 'Total', 'Wait', 'Download', 'Method', 'Status', 'URL'], rows)
          : '_No recorded requests._',
      rowCount: rows.length
    };
  }

  if (recipe === 'endpoints') {
    const groups = new Map<
      string,
      { method: string; endpoint: string; count: number; errors: number; totalMs: number }
    >();
    for (const r of active) {
      const endpoint = `${r.host}${normalizePathForGrouping(r.path)}`;
      const key = `${r.method} ${endpoint}`;
      const g = groups.get(key) ?? { method: r.method, endpoint, count: 0, errors: 0, totalMs: 0 };
      g.count += 1;
      if (r.error || (r.status !== undefined && r.status >= 400)) g.errors += 1;
      g.totalMs += r.timing.totalMs;
      groups.set(key, g);
    }
    const sorted = [...groups.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
    const rows = sorted.map((g) => [
      g.method,
      g.endpoint,
      String(g.count),
      String(g.errors),
      `${Math.round(g.totalMs / g.count)}ms`
    ]);
    return {
      recipe,
      summary: `${sorted.length} unique endpoint(s).`,
      table:
        rows.length > 0
          ? formatMarkdownTable(['Method', 'Endpoint', 'Count', 'Errors', 'Avg'], rows)
          : '_No recorded endpoints._',
      rowCount: rows.length
    };
  }

  if (recipe === 'mocks') {
    const rows = mocks.slice(0, limit).map((m) => [
      m.id,
      m.enabled ? 'on' : 'off',
      m.action === 'forward' ? `forward -> ${m.forwardTo ?? ''}` : m.action === 'block' ? 'block' : String(m.status ?? 200),
      m.method,
      m.urlPattern,
      m.clientScope.mode === 'all' ? 'all' : m.clientScope.clients.join(','),
      String(m.hitCount)
    ]);
    return {
      recipe,
      summary: `${mocks.length} mock/forward rule(s).`,
      table:
        rows.length > 0
          ? formatMarkdownTable(['ID', 'State', 'Action', 'Method', 'Pattern', 'Clients', 'Hits'], rows)
          : '_No mock rules configured._',
      rowCount: rows.length
    };
  }

  // changes
  const mutated = active.filter((r) => r.mutations.length > 0).slice(-limit).reverse();
  const rows = mutated.map((r) => [
    recRef(r),
    r.client.id,
    r.method,
    r.url,
    r.mutations.map((m) => `[${m.kind}:${m.ruleId}] ${m.summary}`).join('; ')
  ]);
  return {
    recipe: 'changes',
    summary: `${mutated.length} mutated traffic record(s).`,
    table:
      rows.length > 0
        ? formatMarkdownTable(['#', 'Client', 'Method', 'URL', 'Changes'], rows)
        : '_No traffic mutations recorded._',
    rowCount: rows.length
  };
}
