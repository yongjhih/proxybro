export interface ProtobufField {
  readonly fieldNumber: number;
  readonly wireType: 0 | 1 | 2 | 5;
  readonly value: string | number | readonly ProtobufField[];
}

function readVarint(bytes: Uint8Array, offset: number): { value: bigint; nextOffset: number } | null {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < bytes.length && shift <= 63n) {
    const byte = bytes[pos]!;
    result |= BigInt(byte & 0x7f) << shift;
    pos += 1;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    shift += 7n;
  }
  return null;
}

function isPrintableUtf8(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return '';
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
        return null;
      }
    }
    return text;
  } catch {
    return null;
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

/**
 * Decodes a raw Protobuf wire-format payload without needing a .proto schema.
 * Returns null if the byte stream is not valid protobuf wire data.
 */
export function decodeProtobufSchemaless(bytes: Uint8Array, depth = 0): readonly ProtobufField[] | null {
  if (bytes.length === 0 || depth > 8) return null;
  const fields: ProtobufField[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    if (!tag) return null;
    offset = tag.nextOffset;

    const fieldNumber = Number(tag.value >> 3n);
    const wireType = Number(tag.value & 7n);
    if (fieldNumber <= 0 || fieldNumber > 536_870_911) return null;

    if (wireType === 0) {
      const v = readVarint(bytes, offset);
      if (!v) return null;
      offset = v.nextOffset;
      fields.push({
        fieldNumber,
        wireType: 0,
        value: v.value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v.value) : v.value.toString()
      });
    } else if (wireType === 1) {
      if (offset + 8 > bytes.length) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
      fields.push({
        fieldNumber,
        wireType: 1,
        value: view.getBigUint64(0, true).toString()
      });
      offset += 8;
    } else if (wireType === 2) {
      const len = readVarint(bytes, offset);
      if (!len) return null;
      const byteLen = Number(len.value);
      offset = len.nextOffset;
      if (byteLen < 0 || offset + byteLen > bytes.length) return null;
      const slice = bytes.subarray(offset, offset + byteLen);
      offset += byteLen;

      const text = isPrintableUtf8(slice);
      if (text !== null) {
        fields.push({ fieldNumber, wireType: 2, value: text });
      } else {
        const nested = decodeProtobufSchemaless(slice, depth + 1);
        fields.push({
          fieldNumber,
          wireType: 2,
          value: nested && nested.length > 0 ? nested : `0x[${toHex(slice)}]`
        });
      }
    } else if (wireType === 5) {
      if (offset + 4 > bytes.length) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
      fields.push({
        fieldNumber,
        wireType: 5,
        value: view.getUint32(0, true)
      });
      offset += 4;
    } else {
      return null;
    }
  }

  return fields;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function decodeBase64ToBytes(input: string): Uint8Array | null {
  const cleaned = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned || cleaned.length % 4 === 1) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
  const padded = cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, '=');

  const output: number[] = [];
  for (let i = 0; i < padded.length; i += 4) {
    const a = BASE64_CHARS.indexOf(padded[i]!);
    const b = BASE64_CHARS.indexOf(padded[i + 1]!);
    const c = padded[i + 2] === '=' ? -1 : BASE64_CHARS.indexOf(padded[i + 2]!);
    const d = padded[i + 3] === '=' ? -1 : BASE64_CHARS.indexOf(padded[i + 3]!);
    if (a < 0 || b < 0) return null;
    output.push((a << 2) | (b >> 4));
    if (c >= 0) {
      output.push(((b & 0xf) << 4) | (c >> 2));
      if (d >= 0) {
        output.push(((c & 0x3) << 6) | d);
      }
    }
  }
  return new Uint8Array(output);
}

export function tryDecodeBase64Text(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length < 8) return null;
  const bytes = decodeBase64ToBytes(trimmed);
  if (!bytes || bytes.length === 0) return null;
  return isPrintableUtf8(bytes);
}

export function protobufFieldsToObject(fields: readonly ProtobufField[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const key = `#${f.fieldNumber}`;
    const val = Array.isArray(f.value)
      ? protobufFieldsToObject(f.value as readonly ProtobufField[])
      : f.value;
    if (key in out) {
      const existing = out[key];
      out[key] = Array.isArray(existing) ? [...existing, val] : [existing, val];
    } else {
      out[key] = val;
    }
  }
  return out;
}

export type RejsonKind = 'json-string' | 'jwt' | 'base64-json' | 'base64-protobuf' | 'url-json' | 'protobuf';

export type RejsonShortCodec = 'json' | 'jwt' | 'base64' | 'protobuf' | 'url';

export interface RejsonResult {
  readonly value: unknown;
  readonly decodedCount: number;
  readonly kinds: readonly RejsonKind[];
}

export interface RejsonInlineAnnotation {
  readonly path: string;
  readonly label: string;
  readonly codec: RejsonKind;
  readonly shortCodec: RejsonShortCodec;
  readonly state: 'decoded' | 'raw';
  readonly line: number;
  readonly endLine: number;
  readonly insertCol: number;
  readonly depth: number;
  readonly rawValue: string;
}

export interface RejsonAnnotatedDocument {
  readonly text: string;
  readonly annotations: readonly RejsonInlineAnnotation[];
  readonly decodedCount: number;
  readonly totalCount: number;
}

function tryDecodeJwt(input: string): { header: unknown; payload: unknown; signature: string } | null {
  const parts = input.split('.');
  if (parts.length !== 3) return null;
  if (!parts[0] || !parts[1] || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) {
    return null;
  }
  const hBytes = decodeBase64ToBytes(parts[0]);
  const pBytes = decodeBase64ToBytes(parts[1]);
  if (!hBytes || !pBytes) return null;
  const hText = isPrintableUtf8(hBytes);
  const pText = isPrintableUtf8(pBytes);
  if (!hText || !pText) return null;
  try {
    const header = JSON.parse(hText) as unknown;
    const payload = JSON.parse(pText) as unknown;
    if (typeof header !== 'object' || header === null || typeof payload !== 'object' || payload === null) {
      return null;
    }
    return { header, payload, signature: parts[2] ?? '' };
  } catch {
    return null;
  }
}

function isConfidentProtobuf(fields: readonly ProtobufField[] | null): fields is readonly ProtobufField[] {
  if (!fields || fields.length === 0) return false;
  return fields.every((f) => f.fieldNumber >= 1 && f.fieldNumber <= 10_000);
}

interface DetectedStringPayload {
  readonly codec: RejsonKind;
  readonly shortCodec: RejsonShortCodec;
  readonly decoded: unknown;
}

function detectEncodedStringPayload(val: string): DetectedStringPayload | null {
  const trimmed = val.trim();
  if (trimmed.length < 2) return null;

  // 1. Nested JSON string ("{...}" or "[...]")
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === 'object' && parsed !== null) {
        return { codec: 'json-string', shortCodec: 'json', decoded: parsed };
      }
    } catch {
      // not valid JSON
    }
  }

  // 2. JWT (header.payload.signature)
  if (trimmed.includes('.')) {
    const jwt = tryDecodeJwt(trimmed);
    if (jwt) {
      return {
        codec: 'jwt',
        shortCodec: 'jwt',
        decoded: {
          __rejson: 'jwt',
          header: jwt.header,
          payload: jwt.payload,
          signature: jwt.signature
        }
      };
    }
  }

  // 3. URL-encoded JSON (%7B...%7D or %5B...%5D)
  if (/^%(?:7[Bb]|5[Bb])/.test(trimmed)) {
    try {
      const unescaped = decodeURIComponent(trimmed);
      const parsed = JSON.parse(unescaped) as unknown;
      if (typeof parsed === 'object' && parsed !== null) {
        return { codec: 'url-json', shortCodec: 'url', decoded: parsed };
      }
    } catch {
      // ignore
    }
  }

  // 4. Base64 / Base64URL encoded JSON or Protobuf
  if (trimmed.length >= 12 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) {
    const bytes = decodeBase64ToBytes(trimmed);
    if (bytes && bytes.length >= 2) {
      const utf8 = isPrintableUtf8(bytes);
      if (utf8) {
        const uTrim = utf8.trim();
        if (
          (uTrim.startsWith('{') && uTrim.endsWith('}')) ||
          (uTrim.startsWith('[') && uTrim.endsWith(']'))
        ) {
          try {
            const parsed = JSON.parse(uTrim) as unknown;
            if (typeof parsed === 'object' && parsed !== null) {
              return { codec: 'base64-json', shortCodec: 'base64', decoded: parsed };
            }
          } catch {
            // ignore
          }
        }
      } else if (trimmed.endsWith('=') || trimmed.length >= 16) {
        const proto = decodeProtobufSchemaless(bytes);
        if (isConfidentProtobuf(proto)) {
          return {
            codec: 'base64-protobuf',
            shortCodec: 'protobuf',
            decoded: {
              __rejson: 'protobuf',
              ...protobufFieldsToObject(proto)
            }
          };
        }
      }
    }
  }

  return null;
}

/**
 * ReJSON recursive decoder: walks JSON objects/arrays/strings and automatically
 * expands nested JSON strings, JWTs, URL-encoded JSON, Base64-encoded JSON,
 * and Base64-encoded schema-less Protobuf payloads up to depth 8.
 */
export function deepDecodeJson(input: unknown, maxDepth = 8): RejsonResult {
  const kinds = new Set<RejsonKind>();
  let decodedCount = 0;

  const walk = (val: unknown, depth: number): unknown => {
    if (depth >= maxDepth) return val;

    if (typeof val === 'string') {
      const detected = detectEncodedStringPayload(val);
      if (detected) {
        decodedCount += 1;
        kinds.add(detected.codec);
        return walk(detected.decoded, depth + 1);
      }
      return val;
    }

    if (Array.isArray(val)) {
      return val.map((item) => walk(item, depth + 1));
    }

    if (val !== null && typeof val === 'object') {
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        next[k] = walk(v, depth + 1);
      }
      return next;
    }

    return val;
  };

  const value = walk(input, 0);
  return { value, decodedCount, kinds: [...kinds] };
}

/**
 * Formats a parsed JSON value into pretty-printed text while emitting exact 0-based
 * line annotations for every ReJSON-decodable field so the UI can render inline
 * clickable per-field toggle pills (decoded <-> raw), inspired by rejson.
 */
export function renderRejsonAnnotated(
  input: unknown,
  options: {
    readonly decodedPaths?: ReadonlySet<string>;
    readonly decodeAll?: boolean;
    readonly rawPaths?: ReadonlySet<string>;
    readonly maxDepth?: number;
  } = {}
): RejsonAnnotatedDocument {
  const maxDepth = options.maxDepth ?? 8;
  const annotations: RejsonInlineAnnotation[] = [];
  const lines: string[] = [''];
  let decodedCount = 0;

  const append = (chunk: string) => {
    lines[lines.length - 1] += chunk;
  };
  const newline = () => {
    lines.push('');
  };
  const currentLine = () => lines.length - 1;

  const shouldDecodePath = (path: string): boolean => {
    if (options.decodeAll) {
      return !options.rawPaths?.has(path);
    }
    return Boolean(options.decodedPaths?.has(path));
  };

  const renderValue = (val: unknown, path: string, indentLevel: number, strataDepth: number): void => {
    if (typeof val === 'string' && strataDepth < maxDepth) {
      const detected = detectEncodedStringPayload(val);
      if (detected) {
        const startLine = currentLine();
        const insertCol = lines[startLine]!.length;
        const isDecoded = shouldDecodePath(path);
        const label = path === '$' ? detected.shortCodec : path.replace(/^\$\./, '');
        if (isDecoded) {
          decodedCount += 1;
          const idx = annotations.length;
          annotations.push({
            path,
            label,
            codec: detected.codec,
            shortCodec: detected.shortCodec,
            state: 'decoded',
            line: startLine,
            endLine: startLine,
            insertCol,
            depth: strataDepth + 1,
            rawValue: val
          });
          renderValue(detected.decoded, path, indentLevel, strataDepth + 1);
          const endLine = currentLine();
          annotations[idx] = { ...annotations[idx]!, endLine };
          return;
        }
        append(JSON.stringify(val));
        annotations.push({
          path,
          label,
          codec: detected.codec,
          shortCodec: detected.shortCodec,
          state: 'raw',
          line: startLine,
          endLine: startLine,
          insertCol,
          depth: strataDepth + 1,
          rawValue: val
        });
        return;
      }
      append(JSON.stringify(val));
      return;
    }

    if (val === null || typeof val !== 'object') {
      append(JSON.stringify(val));
      return;
    }

    const pad = '  '.repeat(indentLevel);
    const childPad = '  '.repeat(indentLevel + 1);

    if (Array.isArray(val)) {
      if (val.length === 0) {
        append('[]');
        return;
      }
      append('[');
      newline();
      for (let i = 0; i < val.length; i += 1) {
        append(childPad);
        renderValue(val[i], `${path}[${i}]`, indentLevel + 1, strataDepth);
        if (i < val.length - 1) append(',');
        newline();
      }
      append(`${pad}]`);
      return;
    }

    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) {
      append('{}');
      return;
    }
    append('{');
    newline();
    for (let i = 0; i < entries.length; i += 1) {
      const [k, v] = entries[i]!;
      append(`${childPad}${JSON.stringify(k)}: `);
      renderValue(v, `${path}.${k}`, indentLevel + 1, strataDepth);
      if (i < entries.length - 1) append(',');
      newline();
    }
    append(`${pad}}`);
  };

  renderValue(input, '$', 0, 0);

  return {
    text: lines.join('\n'),
    annotations,
    decodedCount,
    totalCount: annotations.length
  };
}

export type SmartFormatResult =
  | { readonly ok: true; readonly formatted: string; readonly mode: 'json' | 'sse-json' | 'ndjson' }
  | { readonly ok: false; readonly error: string };

/**
 * Formats whole JSON documents, SSE event streams (`event: order\ndata: {...}`),
 * key-prefixed JSON lines, and NDJSON by pretty-printing ONLY the JSON segments
 * while preserving surrounding metadata/event lines verbatim (idempotent).
 */
export function formatSmartBody(raw: string): SmartFormatResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Empty body' };

  let topLevelError = 'Invalid JSON';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return { ok: true, formatted: JSON.stringify(parsed, null, 2), mode: 'json' };
  } catch (err) {
    topLevelError = err instanceof Error ? err.message : String(err);
  }

  const lines = raw.split('\n');
  const out: string[] = [];
  let formattedAny = false;
  let sawPrefix = false;

  const tryParseSpan = (firstPart: string, startIdx: number): { parsed: unknown; endIdx: number } | null => {
    try {
      return { parsed: JSON.parse(firstPart.trim()) as unknown, endIdx: startIdx };
    } catch {
      // Try accumulating a multi-line JSON block until balanced or empty line / next directive
      let acc = firstPart;
      const limit = Math.min(lines.length - 1, startIdx + 500);
      for (let j = startIdx + 1; j <= limit; j += 1) {
        const nextLine = lines[j]!;
        if (nextLine.trim() === '' || /^(?:event|data|id|retry)\s*:/.test(nextLine)) {
          break;
        }
        acc += `\n${nextLine}`;
        try {
          return { parsed: JSON.parse(acc.trim()) as unknown, endIdx: j };
        } catch {
          // keep accumulating
        }
      }
      return null;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const prefixMatch = /^(\s*[a-zA-Z0-9_-]+\s*:\s*)([{\[][\s\S]*)$/.exec(line);
    if (prefixMatch) {
      const prefix = prefixMatch[1]!;
      const rest = prefixMatch[2]!;
      const res = tryParseSpan(rest, i);
      if (res) {
        out.push(`${prefix}${JSON.stringify(res.parsed, null, 2)}`);
        formattedAny = true;
        sawPrefix = true;
        i = res.endIdx;
        continue;
      }
    }

    const lineTrim = line.trim();
    if (lineTrim.startsWith('{') || lineTrim.startsWith('[')) {
      const res = tryParseSpan(lineTrim, i);
      if (res) {
        out.push(JSON.stringify(res.parsed, null, 2));
        formattedAny = true;
        i = res.endIdx;
        continue;
      }
    }

    out.push(line);
  }

  if (formattedAny) {
    return { ok: true, formatted: out.join('\n'), mode: sawPrefix ? 'sse-json' : 'ndjson' };
  }
  return { ok: false, error: topLevelError };
}

const BASE64_STD_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_URL_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeBytesToBase64(bytes: Uint8Array, urlSafe = false, padded = !urlSafe): string {
  const alpha = urlSafe ? BASE64_URL_ALPHA : BASE64_STD_ALPHA;
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1]! : 0;
    const b2 = has2 ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alpha[(triple >>> 18) & 63]!;
    out += alpha[(triple >>> 12) & 63]!;
    out += has1 ? alpha[(triple >>> 6) & 63]! : padded ? '=' : '';
    out += has2 ? alpha[triple & 63]! : padded ? '=' : '';
  }
  return out;
}

export function encodeUtf8ToBase64(text: string, urlSafe = false, padded = !urlSafe): string {
  const bytes = new TextEncoder().encode(text);
  return encodeBytesToBase64(bytes, urlSafe, padded);
}

function parseRejsonPath(path: string): readonly (string | number)[] {
  if (path === '$') return [];
  const segments: (string | number)[] = [];
  const rest = path.startsWith('$') ? path.slice(1) : path;
  const re = /\.([^.[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest)) !== null) {
    if (m[1] !== undefined) segments.push(m[1]);
    else if (m[2] !== undefined) segments.push(Number(m[2]));
  }
  return segments;
}

function getAtPath(root: unknown, segments: readonly (string | number)[]): unknown {
  let cur: unknown = root;
  for (const seg of segments) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[seg];
  }
  return cur;
}

function setAtPath(root: unknown, segments: readonly (string | number)[], value: unknown): unknown {
  if (segments.length === 0) return value;
  let cur: unknown = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return root;
    cur = (cur as Record<string | number, unknown>)[segments[i]!];
  }
  if (cur !== null && cur !== undefined && typeof cur === 'object') {
    (cur as Record<string | number, unknown>)[segments[segments.length - 1]!] = value;
  }
  return root;
}

function reencodeSingleValue(val: unknown, ann: RejsonInlineAnnotation): string {
  switch (ann.codec) {
    case 'json-string':
      return JSON.stringify(val);
    case 'url-json':
      return encodeURIComponent(JSON.stringify(val));
    case 'base64-json': {
      const urlSafe = /[-_]/.test(ann.rawValue) && !/[+/]/.test(ann.rawValue);
      const padded = ann.rawValue.endsWith('=') || (!urlSafe && ann.rawValue.length % 4 === 0);
      return encodeUtf8ToBase64(JSON.stringify(val), urlSafe, padded);
    }
    case 'jwt': {
      if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        if (obj['header'] !== undefined && obj['payload'] !== undefined) {
          const h = encodeUtf8ToBase64(JSON.stringify(obj['header']), true, false);
          const p = encodeUtf8ToBase64(JSON.stringify(obj['payload']), true, false);
          const sig = typeof obj['signature'] === 'string' ? obj['signature'] : '';
          return `${h}.${p}.${sig}`;
        }
      }
      return ann.rawValue;
    }
    case 'base64-protobuf':
    default:
      // Schema-less protobuf cannot reliably re-serialize arbitrary edits without a .proto schema
      return ann.rawValue;
  }
}

/**
 * Re-encodes an edited ReJSON preview document back into its exact original wire encoding
 * (nested JSON strings, Base64/Base64URL JSON, URL-encoded JSON, JWT, etc.), processing
 * deepest paths first so multi-level nested encodings round-trip accurately for Mock responses.
 */
export function reencodeRejsonDocument(
  editedText: string,
  annotations: readonly RejsonInlineAnnotation[],
  options: { readonly compact?: boolean } = {}
): string {
  const decodedAnns = annotations.filter((a) => a.state === 'decoded');
  if (decodedAnns.length === 0) return editedText;

  let root: unknown;
  try {
    root = JSON.parse(editedText) as unknown;
  } catch {
    return editedText;
  }

  // Deepest nested paths first so inner fields are stringified/encoded before their parents
  const ordered = [...decodedAnns].sort((a, b) => {
    const segDiff = parseRejsonPath(b.path).length - parseRejsonPath(a.path).length;
    if (segDiff !== 0) return segDiff;
    return b.depth - a.depth;
  });

  for (const ann of ordered) {
    const segs = parseRejsonPath(ann.path);
    const currentVal = getAtPath(root, segs);
    if (currentVal === undefined || typeof currentVal === 'string') continue;
    const encoded = reencodeSingleValue(currentVal, ann);
    root = setAtPath(root, segs, encoded);
  }

  if (typeof root === 'string' && ordered.some((a) => a.path === '$')) {
    return root;
  }
  return options.compact ? JSON.stringify(root) : JSON.stringify(root, null, 2);
}
