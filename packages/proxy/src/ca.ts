import { createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';

export interface CertPair {
  readonly certPem: string;
  readonly keyPem: string;
}

// Minimal ASN.1 DER encoding helpers for X.509 v3 certificates (zero external deps)
function derLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSequence(items: readonly Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(items: readonly Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInteger(buf: Buffer): Buffer {
  let b = buf;
  while (b.length > 1 && b[0] === 0 && (b[1]! & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0]! & 0x80) {
    b = Buffer.concat([Buffer.from([0x00]), b]);
  }
  return derTag(0x02, b);
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derOctetString(buf: Buffer): Buffer {
  return derTag(0x04, buf);
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0]! * 40 + parts[1]!];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i]!;
    const encoded: number[] = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      encoded.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8String(str: string): Buffer {
  return derTag(0x0c, Buffer.from(str, 'utf8'));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derName(cn: string): Buffer {
  return derSequence([
    derSet([derSequence([derOid('2.5.4.10'), derUtf8String('proxybro Local CA')])]),
    derSet([derSequence([derOid('2.5.4.3'), derUtf8String(cn)])])
  ]);
}

function derExtension(oid: string, critical: boolean, value: Buffer): Buffer {
  const parts = [derOid(oid)];
  if (critical) parts.push(derTag(0x01, Buffer.from([0xff])));
  parts.push(derOctetString(value));
  return derSequence(parts);
}

function derToPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

const SHA256_WITH_RSA_ALG = derSequence([derOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00])]);

function buildSignedCert(options: {
  subjectCn: string;
  issuerCn: string;
  publicKeySpki: Buffer;
  signingKeyPem: string;
  isCa: boolean;
  sanHost?: string;
  daysValid: number;
}): string {
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x01;

  const now = new Date(Date.now() - 60_000);
  const notAfter = new Date(Date.now() + options.daysValid * 24 * 60 * 60 * 1000);

  const extensions: Buffer[] = [];
  if (options.isCa) {
    // BasicConstraints CA:TRUE
    extensions.push(derExtension('2.5.29.19', true, derSequence([derTag(0x01, Buffer.from([0xff]))])));
    // KeyUsage: keyCertSign | cRLSign
    extensions.push(derExtension('2.5.29.15', true, derTag(0x03, Buffer.from([0x01, 0x06]))));
  } else {
    // BasicConstraints CA:FALSE
    extensions.push(derExtension('2.5.29.19', true, derSequence([])));
    // KeyUsage: digitalSignature | keyEncipherment
    extensions.push(derExtension('2.5.29.15', true, derTag(0x03, Buffer.from([0x05, 0xa0]))));
    // ExtKeyUsage: serverAuth
    extensions.push(derExtension('2.5.29.37', false, derSequence([derOid('1.3.6.1.5.5.7.3.1')])));
    if (options.sanHost) {
      const ipVersion = isIP(options.sanHost);
      let sanEntry: Buffer;
      if (ipVersion === 4) {
        sanEntry = derTag(0x87, Buffer.from(options.sanHost.split('.').map(Number)));
      } else {
        sanEntry = derTag(0x82, Buffer.from(options.sanHost, 'ascii'));
      }
      extensions.push(derExtension('2.5.29.17', false, derSequence([sanEntry])));
    }
  }

  const tbs = derSequence([
    derTag(0xa0, derInteger(Buffer.from([0x02]))), // v3
    derInteger(serial),
    SHA256_WITH_RSA_ALG,
    derName(options.issuerCn),
    derSequence([derUtcTime(now), derUtcTime(notAfter)]),
    derName(options.subjectCn),
    options.publicKeySpki,
    derTag(0xa3, derSequence(extensions))
  ]);

  const signature = sign('sha256', tbs, createPrivateKey(options.signingKeyPem));
  const certDer = derSequence([tbs, SHA256_WITH_RSA_ALG, derBitString(signature)]);
  return derToPem('CERTIFICATE', certDer);
}

export class CertificateAuthority {
  readonly caDir: string;
  readonly rootCertPath: string;
  readonly rootKeyPath: string;
  private readonly root: CertPair;
  private readonly leafCache = new Map<string, CertPair>();
  private readonly maxCacheSize = 500;

  constructor(dataDir: string) {
    this.caDir = join(dataDir, 'ca');
    this.rootCertPath = join(this.caDir, 'root-ca.pem');
    this.rootKeyPath = join(this.caDir, 'root-ca-key.pem');
    this.root = this.loadOrCreateRoot();
  }

  getRootCertPem(): string {
    return this.root.certPem;
  }

  private loadOrCreateRoot(): CertPair {
    if (existsSync(this.rootCertPath) && existsSync(this.rootKeyPath)) {
      return {
        certPem: readFileSync(this.rootCertPath, 'utf8'),
        keyPem: readFileSync(this.rootKeyPath, 'utf8')
      };
    }

    mkdirSync(this.caDir, { recursive: true, mode: 0o700 });
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const publicKeySpki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
    const certPem = buildSignedCert({
      subjectCn: 'proxybro Root CA',
      issuerCn: 'proxybro Root CA',
      publicKeySpki,
      signingKeyPem: keyPem,
      isCa: true,
      daysValid: 3650
    });

    writeFileSync(this.rootKeyPath, keyPem, { mode: 0o600 });
    writeFileSync(this.rootCertPath, certPem, { mode: 0o644 });
    try {
      chmodSync(this.rootKeyPath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
    return { certPem, keyPem };
  }

  getCertForHost(hostname: string): CertPair {
    const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    const cached = this.leafCache.get(cleanHost);
    if (cached) return cached;

    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const publicKeySpki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;

    const certPem = buildSignedCert({
      subjectCn: cleanHost,
      issuerCn: 'proxybro Root CA',
      publicKeySpki,
      signingKeyPem: this.root.keyPem,
      isCa: false,
      sanHost: cleanHost,
      daysValid: 365
    });

    const pair: CertPair = { certPem, keyPem };
    if (this.leafCache.size >= this.maxCacheSize) {
      const oldest = this.leafCache.keys().next().value;
      if (oldest !== undefined) this.leafCache.delete(oldest);
    }
    this.leafCache.set(cleanHost, pair);
    return pair;
  }
}
