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
