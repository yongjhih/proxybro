import { randomBytes } from 'node:crypto';

export interface ParsedWsFrame {
  readonly fin: boolean;
  readonly opcode: number;
  readonly masked: boolean;
  readonly payload: Buffer;
}

const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024; // 16 MB hard bound against memory DoS

/**
 * Stateful RFC 6455 WebSocket frame parser supporting fragmented TCP chunks.
 */
export class WsFrameDecoder {
  private buffer = Buffer.alloc(0);

  push(chunk: Buffer): ParsedWsFrame[] {
    if (this.buffer.length + chunk.length > MAX_WS_FRAME_BYTES * 2) {
      throw new Error('WebSocket buffer exceeded safety limit');
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames: ParsedWsFrame[] = [];

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0]!;
      const b1 = this.buffer[1]!;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) break;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) break;
        const bigLen = this.buffer.readBigUInt64BE(offset);
        if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
          throw new Error('WebSocket frame exceeds maximum allowed size');
        }
        payloadLen = Number(bigLen);
        offset += 8;
      }
      if (payloadLen > MAX_WS_FRAME_BYTES) {
        throw new Error('WebSocket frame exceeds maximum allowed size');
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) break;

      const maskKey = masked ? this.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;

      const rawPayload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      if (maskKey) {
        for (let i = 0; i < rawPayload.length; i++) {
          rawPayload[i] = rawPayload[i]! ^ maskKey[i % 4]!;
        }
      }

      this.buffer = this.buffer.subarray(offset + payloadLen);
      frames.push({ fin, opcode, masked, payload: rawPayload });
    }

    return frames;
  }
}

export function encodeWsFrame(options: {
  readonly opcode: number;
  readonly payload: Buffer;
  readonly masked: boolean;
  readonly fin?: boolean;
}): Buffer {
  const finBit = options.fin === false ? 0x00 : 0x80;
  const b0 = finBit | (options.opcode & 0x0f);
  const len = options.payload.length;
  const maskBit = options.masked ? 0x80 : 0x00;

  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([b0, maskBit | len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = b0;
    header[1] = maskBit | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = b0;
    header[1] = maskBit | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  if (!options.masked) {
    return Buffer.concat([header, options.payload]);
  }

  const maskKey = randomBytes(4);
  const maskedPayload = Buffer.from(options.payload);
  for (let i = 0; i < maskedPayload.length; i++) {
    maskedPayload[i] = maskedPayload[i]! ^ maskKey[i % 4]!;
  }
  return Buffer.concat([header, maskKey, maskedPayload]);
}

export function encodeWsCloseFrame(code = 1000, reason = '', masked = false): Buffer {
  const reasonBuf = Buffer.from(reason, 'utf8');
  const payload = Buffer.alloc(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return encodeWsFrame({ opcode: 0x08, payload, masked });
}
