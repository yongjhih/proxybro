import {
  parseCurlCommand,
  type ApiCollection,
  type ApiEnvVariable,
  type ApiHttpMethod,
  type ApiRequestItem
} from '@proxybro/core';

export interface ImportedWorkbenchBundle {
  readonly format: 'postman-v2.1' | 'openapi-3' | 'curl';
  readonly collection: ApiCollection;
  readonly suggestedEnvVars: readonly ApiEnvVariable[];
}

interface PostmanHeader {
  readonly key?: string;
  readonly value?: string;
  readonly disabled?: boolean;
}

interface PostmanItem {
  readonly name?: string;
  readonly item?: readonly PostmanItem[];
  readonly request?: {
    readonly method?: string;
    readonly url?: string | { readonly raw?: string };
    readonly header?: readonly PostmanHeader[];
    readonly body?: { readonly raw?: string };
  };
}

function collectPostmanRequests(
  items: readonly PostmanItem[],
  folder: string | undefined,
  now: number,
  out: ApiRequestItem[]
): void {
  for (const item of items) {
    if (Array.isArray(item.item)) {
      const nextFolder = folder ? `${folder}/${item.name ?? 'Folder'}` : item.name;
      collectPostmanRequests(item.item, nextFolder, now, out);
      continue;
    }
    const req = item.request;
    if (!req) continue;
    const rawUrl = typeof req.url === 'string' ? req.url : req.url?.raw ?? '';
    if (!rawUrl) continue;

    const headers: Record<string, string> = {};
    for (const h of req.header ?? []) {
      if (h.disabled || !h.key) continue;
      headers[h.key] = h.value ?? '';
    }
    const method = (req.method?.toUpperCase() || 'GET') as ApiHttpMethod;
    out.push({
      id: `req-${now.toString(36)}-${out.length + 1}`,
      name: item.name?.trim() || `${method} ${rawUrl}`,
      ...(folder ? { folder } : {}),
      method,
      url: rawUrl,
      headers,
      ...(req.body?.raw !== undefined ? { body: req.body.raw } : {}),
      assertions: [
        {
          id: 'assert-status',
          name: 'Status is 2xx',
          source: 'status',
          operator: 'lte',
          expected: '299',
          enabled: true
        }
      ],
      extractors: [],
      createdAt: now,
      updatedAt: now
    });
  }
}

function importPostmanV2(doc: Record<string, unknown>, now: number): ImportedWorkbenchBundle {
  const info = (doc['info'] ?? {}) as { name?: string; description?: string };
  const items = Array.isArray(doc['item']) ? (doc['item'] as PostmanItem[]) : [];
  const requests: ApiRequestItem[] = [];
  collectPostmanRequests(items, undefined, now, requests);

  const vars: ApiEnvVariable[] = [];
  if (Array.isArray(doc['variable'])) {
    for (const v of doc['variable'] as Array<{ key?: string; value?: string }>) {
      if (v.key) vars.push({ key: v.key, value: String(v.value ?? ''), enabled: true });
    }
  }

  return {
    format: 'postman-v2.1',
    collection: {
      id: `col-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: info.name?.trim() || 'Imported Postman Collection',
      ...(typeof info.description === 'string' ? { description: info.description } : {}),
      requests,
      createdAt: now,
      updatedAt: now
    },
    suggestedEnvVars: vars
  };
}

const OPENAPI_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

function importOpenApi(doc: Record<string, unknown>, now: number): ImportedWorkbenchBundle {
  const info = (doc['info'] ?? {}) as { title?: string; description?: string };
  const servers = Array.isArray(doc['servers']) ? (doc['servers'] as Array<{ url?: string }>) : [];
  const baseUrl = servers[0]?.url?.replace(/\/$/, '') || 'https://api.example.com';
  const paths = (doc['paths'] ?? {}) as Record<string, Record<string, unknown>>;
  const requests: ApiRequestItem[] = [];

  for (const [pathKey, pathObj] of Object.entries(paths)) {
    if (!pathObj || typeof pathObj !== 'object') continue;
    for (const [rawMethod, opVal] of Object.entries(pathObj)) {
      if (!OPENAPI_METHODS.has(rawMethod.toLowerCase())) continue;
      const op = (opVal ?? {}) as {
        summary?: string;
        operationId?: string;
        tags?: readonly string[];
        requestBody?: { content?: Record<string, { example?: unknown }> };
      };
      const method = rawMethod.toUpperCase() as ApiHttpMethod;
      const templatedPath = pathKey.replace(/\{([^}]+)\}/g, '{{$1}}');
      const jsonContent = op.requestBody?.content?.['application/json'];
      const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
      const exampleBody =
        jsonContent?.example !== undefined
          ? JSON.stringify(jsonContent.example, null, 2)
          : hasBody
            ? '{}'
            : undefined;

      requests.push({
        id: `req-${now.toString(36)}-${requests.length + 1}`,
        name: op.summary || op.operationId || `${method} ${pathKey}`,
        ...(op.tags?.[0] ? { folder: op.tags[0] } : {}),
        method,
        url: `{{baseUrl}}${templatedPath}`,
        headers: exampleBody !== undefined ? { 'content-type': 'application/json' } : {},
        ...(exampleBody !== undefined ? { body: exampleBody } : {}),
        assertions: [
          {
            id: 'assert-status',
            name: 'Status is 2xx',
            source: 'status',
            operator: 'lte',
            expected: '299',
            enabled: true
          }
        ],
        extractors: [],
        createdAt: now,
        updatedAt: now
      });
    }
  }

  return {
    format: 'openapi-3',
    collection: {
      id: `col-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: info.title?.trim() || 'Imported OpenAPI Spec',
      ...(typeof info.description === 'string' ? { description: info.description } : {}),
      requests,
      createdAt: now,
      updatedAt: now
    },
    suggestedEnvVars: [{ key: 'baseUrl', value: baseUrl, enabled: true }]
  };
}

/**
 * Auto-detects and imports Postman Collection v2.1 JSON, OpenAPI 3.x JSON, or cURL commands.
 */
export function importWorkbenchSource(raw: string, now = Date.now()): ImportedWorkbenchBundle {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Import input is empty. Paste Postman Collection JSON, OpenAPI JSON, or a cURL command.');
  }

  if (trimmed.startsWith('{')) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid JSON input.');
    }

    if (typeof parsed['openapi'] === 'string' || typeof parsed['swagger'] === 'string' || parsed['paths']) {
      return importOpenApi(parsed, now);
    }
    if (parsed['item'] || (parsed['info'] && typeof parsed['info'] === 'object')) {
      return importPostmanV2(parsed, now);
    }
    throw new Error('Unrecognized JSON format. Expected Postman Collection v2.1 or OpenAPI 3.x JSON.');
  }

  const parsedCurl = parseCurlCommand(trimmed, now);
  if (!parsedCurl) {
    throw new Error('Could not parse cURL command. Expected `curl [options] https://...`.');
  }

  return {
    format: 'curl',
    collection: {
      id: `col-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Imported cURL (${parsedCurl.name})`,
      requests: [parsedCurl],
      createdAt: now,
      updatedAt: now
    },
    suggestedEnvVars: []
  };
}
