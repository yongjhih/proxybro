import { lookup } from 'node:dns/promises';
import http from 'node:http';
import { isIP } from 'node:net';
import {
  buildEnvVariableMap,
  evaluateApiAssertions,
  extractVariablesFromResponse,
  interpolateTemplate,
  type ApiCollection,
  type ApiCollectionRunResult,
  type ApiEnvironment,
  type ApiRequestItem,
  type ApiResponseSnapshot,
  type ApiRunItemResult
} from '@proxybro/core';

export interface RunRequestOptions {
  readonly environment?: ApiEnvironment | null;
  readonly extraVars?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  /** When true (non-loopback API caller), refuse targeting host loopback / link-local addresses. */
  readonly blockLoopbackTargets?: boolean;
  /** Optional local proxybro HTTP proxy origin (e.g. http://127.0.0.1:8888) so HTTP requests pass through proxy rules. */
  readonly proxyUrl?: string;
}

const MAX_RESPONSE_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap for composer responses

function isLoopbackOrLinkLocalIp(ip: string): boolean {
  const norm = ip.toLowerCase().replace(/^::ffff:/, '');
  if (norm === '::1' || norm === '::' || norm === '0.0.0.0') return true;
  if (norm.startsWith('127.') || norm.startsWith('169.254.')) return true;
  if (norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) return true;
  return false;
}

async function assertSafeWorkbenchTarget(targetUrl: URL, blockLoopback: boolean): Promise<void> {
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${targetUrl.protocol}". Only http: and https: are allowed.`);
  }
  if (!blockLoopback) return;

  const host = targetUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error('SSRF guard: remote callers cannot execute Workbench requests against localhost.');
  }
  if (isIP(host)) {
    if (isLoopbackOrLinkLocalIp(host)) {
      throw new Error(`SSRF guard: remote callers cannot target loopback/link-local IP "${host}".`);
    }
    return;
  }
  try {
    const records = await lookup(host, { all: true });
    for (const rec of records) {
      if (isLoopbackOrLinkLocalIp(rec.address)) {
        throw new Error(`SSRF guard: "${host}" resolved to restricted host-local address "${rec.address}".`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('SSRF guard:')) throw err;
  }
}

function sendViaHttpProxy(
  proxyOrigin: string,
  method: string,
  targetUrl: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number
): Promise<ApiResponseSnapshot> {
  return new Promise((resolve, reject) => {
    const proxy = new URL(proxyOrigin);
    const started = Date.now();
    const req = http.request(
      {
        host: proxy.hostname,
        port: Number(proxy.port) || 80,
        method,
        path: targetUrl,
        headers,
        timeout: timeoutMs
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          if (total < MAX_RESPONSE_BODY_BYTES) {
            chunks.push(chunk.subarray(0, MAX_RESPONSE_BODY_BYTES - total));
          }
          total += chunk.length;
        });
        res.on('end', () => {
          const respHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) respHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
          }
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: respHeaders,
            body: Buffer.concat(chunks).toString('utf8'),
            byteLength: total,
            durationMs: Math.max(1, Date.now() - started),
            url: targetUrl,
            method
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
      req.write(body);
    }
    req.end();
  });
}

export async function runApiRequest(
  request: ApiRequestItem,
  options: RunRequestOptions = {}
): Promise<ApiRunItemResult> {
  const vars = buildEnvVariableMap(options.environment, options.extraVars);
  const missingSet = new Set<string>();

  const urlInterp = interpolateTemplate(request.url, vars);
  urlInterp.missingVars.forEach((v) => missingSet.add(v));

  const resolvedHeaders: Record<string, string> = {};
  for (const [k, rawV] of Object.entries(request.headers)) {
    const hInterp = interpolateTemplate(rawV, vars);
    hInterp.missingVars.forEach((v) => missingSet.add(v));
    resolvedHeaders[k] = hInterp.rendered;
  }

  let resolvedBody: string | undefined;
  if (request.body !== undefined) {
    const bInterp = interpolateTemplate(request.body, vars);
    bInterp.missingVars.forEach((v) => missingSet.add(v));
    resolvedBody = bInterp.rendered;
  }

  const missingVars = [...missingSet];
  const started = Date.now();

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlInterp.rendered);
  } catch {
    return {
      requestId: request.id,
      requestName: request.name,
      method: request.method,
      resolvedUrl: urlInterp.rendered,
      missingVars,
      assertions: [],
      extractedVars: {},
      passed: false,
      durationMs: Math.max(1, Date.now() - started),
      error: `Invalid URL after variable interpolation: "${urlInterp.rendered}"`
    };
  }

  try {
    await assertSafeWorkbenchTarget(parsedUrl, options.blockLoopbackTargets === true);
  } catch (err) {
    return {
      requestId: request.id,
      requestName: request.name,
      method: request.method,
      resolvedUrl: urlInterp.rendered,
      missingVars,
      assertions: [],
      extractedVars: {},
      passed: false,
      durationMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : String(err)
    };
  }

  const timeoutMs = options.timeoutMs ?? 15_000;
  try {
    let response: ApiResponseSnapshot;
    if (options.proxyUrl && parsedUrl.protocol === 'http:') {
      response = await sendViaHttpProxy(
        options.proxyUrl,
        request.method,
        parsedUrl.toString(),
        resolvedHeaders,
        resolvedBody,
        timeoutMs
      );
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(parsedUrl.toString(), {
          method: request.method,
          headers: resolvedHeaders,
          ...(resolvedBody !== undefined && request.method !== 'GET' && request.method !== 'HEAD'
            ? { body: resolvedBody }
            : {}),
          signal: controller.signal
        });
        const buf = Buffer.from(await res.arrayBuffer());
        const sliced = buf.subarray(0, MAX_RESPONSE_BODY_BYTES);
        const respHeaders: Record<string, string> = {};
        res.headers.forEach((v, k) => {
          respHeaders[k] = v;
        });
        response = {
          status: res.status,
          statusText: res.statusText,
          headers: respHeaders,
          body: sliced.toString('utf8'),
          byteLength: buf.byteLength,
          durationMs: Math.max(1, Date.now() - started),
          url: parsedUrl.toString(),
          method: request.method
        };
      } finally {
        clearTimeout(timer);
      }
    }

    const assertions = evaluateApiAssertions(request.assertions, response);
    const extractedVars = extractVariablesFromResponse(request.extractors, response);
    const allAssertionsPass = assertions.every((a) => a.passed);

    return {
      requestId: request.id,
      requestName: request.name,
      method: request.method,
      resolvedUrl: parsedUrl.toString(),
      missingVars,
      response,
      assertions,
      extractedVars,
      passed: allAssertionsPass,
      durationMs: response.durationMs
    };
  } catch (err) {
    return {
      requestId: request.id,
      requestName: request.name,
      method: request.method,
      resolvedUrl: parsedUrl.toString(),
      missingVars,
      assertions: [],
      extractedVars: {},
      passed: false,
      durationMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function runApiCollection(
  collection: ApiCollection,
  options: RunRequestOptions = {}
): Promise<ApiCollectionRunResult> {
  const startedAt = Date.now();
  const chainedVars: Record<string, string> = { ...(options.extraVars ?? {}) };
  const items: ApiRunItemResult[] = [];

  for (const req of collection.requests) {
    const res = await runApiRequest(req, { ...options, extraVars: chainedVars });
    items.push(res);
    for (const [k, v] of Object.entries(res.extractedVars)) {
      chainedVars[k] = v;
    }
  }

  const finishedAt = Date.now();
  const passedRequests = items.filter((i) => i.passed).length;
  const totalAssertions = items.reduce((acc, i) => acc + i.assertions.length, 0);
  const passedAssertions = items.reduce(
    (acc, i) => acc + i.assertions.filter((a) => a.passed).length,
    0
  );

  return {
    collectionId: collection.id,
    collectionName: collection.name,
    ...(options.environment ? { environmentId: options.environment.id } : {}),
    startedAt,
    finishedAt,
    totalRequests: items.length,
    passedRequests,
    failedRequests: items.length - passedRequests,
    totalAssertions,
    passedAssertions,
    passed: items.every((i) => i.passed),
    items
  };
}
