import * as zlib from 'node:zlib';
import { DEFAULT_MAX_BODY_BYTES, type BodySnapshot } from '@proxybro/core';

function isTextualContentType(ct?: string): boolean {
  if (!ct) return true;
  const lower = ct.toLowerCase();
  return (
    lower.startsWith('text/') ||
    lower.includes('json') ||
    lower.includes('xml') ||
    lower.includes('javascript') ||
    lower.includes('ecmascript') ||
    lower.includes('x-www-form-urlencoded') ||
    lower.includes('graphql') ||
    lower.includes('event-stream')
  );
}

export function decompressBody(raw: Buffer, contentEncoding?: string): Buffer {
  const enc = (contentEncoding ?? '').trim().toLowerCase();
  if (!enc || enc === 'identity') return raw;
  try {
    if (enc.includes('gzip')) return zlib.gunzipSync(raw);
    if (enc.includes('br')) return zlib.brotliDecompressSync(raw);
    if (enc.includes('deflate')) return zlib.inflateSync(raw);
    if (enc.includes('zstd') && 'zstdDecompressSync' in zlib) {
      const fn = (zlib as unknown as { zstdDecompressSync: (buf: Buffer) => Buffer }).zstdDecompressSync;
      return fn(raw);
    }
  } catch {
    return raw;
  }
  return raw;
}

export function createBodySnapshot(
  raw: Buffer,
  options: {
    readonly contentType?: string;
    readonly contentEncoding?: string;
    readonly maxBytes?: number;
  } = {}
): BodySnapshot {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const decoded = decompressBody(raw, options.contentEncoding);
  const truncated = decoded.length > maxBytes;
  const slice = truncated ? decoded.subarray(0, maxBytes) : decoded;

  const preferText = isTextualContentType(options.contentType);
  let encoding: 'utf8' | 'base64' = 'base64';
  let content: string;

  if (preferText) {
    const utf8 = slice.toString('utf8');
    // Check for null bytes indicating binary payload despite missing content-type
    if (!utf8.includes('\u0000')) {
      encoding = 'utf8';
      content = utf8;
    } else {
      content = slice.toString('base64');
    }
  } else {
    content = slice.toString('base64');
  }

  return {
    encoding,
    content,
    byteLength: decoded.length,
    truncated,
    ...(options.contentType ? { contentType: options.contentType } : {}),
    ...(options.contentEncoding ? { contentEncoding: options.contentEncoding } : {})
  };
}
