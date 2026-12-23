import {
  createHash,
  createPublicKey,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
  verify
} from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  PairedSessionView,
  PairingRequestView,
  PasskeyProof,
  RegisteredDeviceView,
  SecurityChangeRequestView,
  SecurityPolicy
} from '@proxybro/core';

export interface PinnedHostPasskey {
  readonly credentialId: string;
  readonly publicKeySpki: string;
  readonly enrolledAt: number;
}

interface InternalRegisteredDevice extends RegisteredDeviceView {
  readonly publicKeySpki: string;
  clientIp: string;
  lastConnectedAt: number;
}

interface InternalReconnectChallenge {
  readonly challengeId: string;
  readonly challenge: string;
  readonly expiresAt: number;
  used: boolean;
}

interface InternalPairing extends PairingRequestView {
  readonly pollSecret: string;
  hostApproved: boolean;
  clientVerified: boolean;
  status: 'pending' | 'paired' | 'rejected' | 'expired';
  clientCredentialId?: string;
  clientPublicKeySpki?: string;
  sessionToken?: string;
  sessionId?: string;
  tokenDelivered: boolean;
}

interface InternalSession extends PairedSessionView {
  readonly token: string;
  readonly publicKeySpki: string;
  lastWriteAuthAt?: number;
}

interface InternalWriteChallenge {
  readonly challengeId: string;
  readonly sessionId: string;
  readonly challenge: string;
  readonly action: string;
  readonly expiresAt: number;
  used: boolean;
}

interface InternalWriteToken {
  readonly token: string;
  readonly sessionId: string;
  readonly expiresAt: number;
  used: boolean;
  readonly singleUse: boolean;
}

interface InternalHostChallenge {
  readonly challengeId: string;
  readonly challenge: string;
  readonly action: string;
  readonly expiresAt: number;
  used: boolean;
}

interface InternalHostToken {
  readonly token: string;
  readonly expiresAt: number;
  used: boolean;
  readonly singleUse: boolean;
}

interface InternalSecurityChange extends SecurityChangeRequestView {
  readonly sessionId: string;
  hostApproved: boolean;
  clientVerified: boolean;
  status: 'pending' | 'applied' | 'rejected' | 'expired';
}

const MAX_PENDING_ITEMS = 64;

function base64UrlToBuffer(input: string): Buffer {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, 'base64');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function safeStringEqual(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Verifies a WebAuthn ES256 (ECDSA P-256 + SHA-256) assertion proof against
 * the expected server-issued challenge and SPKI public key, requiring both
 * User Present (UP 0x01) and User Verified (UV 0x04) authenticator flags.
 */
export function verifyPasskeyProof(options: {
  readonly proof: PasskeyProof;
  readonly expectedChallenge: string;
  readonly expectedPublicKeySpki?: string;
  readonly expectedCredentialId?: string;
}):
  | { readonly ok: true; readonly credentialId: string; readonly publicKeySpki: string }
  | { readonly ok: false; readonly reason: string } {
  const { proof, expectedChallenge } = options;
  if (!proof || typeof proof !== 'object') {
    return { ok: false, reason: 'Missing passkey proof.' };
  }
  if (options.expectedCredentialId && proof.credentialId !== options.expectedCredentialId) {
    return { ok: false, reason: 'Passkey credential ID does not match pinned credential.' };
  }
  const spkiB64 = options.expectedPublicKeySpki ?? proof.publicKeySpki;
  if (!proof.credentialId || !spkiB64 || !proof.authenticatorData || !proof.clientDataJSON || !proof.signature) {
    return { ok: false, reason: 'Incomplete WebAuthn passkey assertion fields.' };
  }

  let clientDataRaw: Buffer;
  let clientData: { challenge?: string; type?: string };
  try {
    clientDataRaw = base64UrlToBuffer(proof.clientDataJSON);
    clientData = JSON.parse(clientDataRaw.toString('utf8')) as { challenge?: string; type?: string };
  } catch {
    return { ok: false, reason: 'Invalid clientDataJSON encoding.' };
  }

  if (clientData.challenge !== expectedChallenge) {
    return { ok: false, reason: 'Passkey challenge mismatch.' };
  }
  if (clientData.type !== 'webauthn.get' && clientData.type !== 'webauthn.create') {
    return { ok: false, reason: 'Invalid WebAuthn ceremony type.' };
  }

  try {
    const authData = base64UrlToBuffer(proof.authenticatorData);
    if (authData.length < 37) {
      return { ok: false, reason: 'Invalid authenticatorData length.' };
    }
    // Require both UP (0x01) and UV (0x04)
    if ((authData[32]! & 0x05) !== 0x05) {
      return { ok: false, reason: 'Authenticator did not confirm user presence and verification (UP+UV).' };
    }

    const clientDataHash = createHash('sha256').update(clientDataRaw).digest();
    const signedData = Buffer.concat([authData, clientDataHash]);
    const signatureBuf = base64UrlToBuffer(proof.signature);
    const keyObj = createPublicKey({
      key: base64UrlToBuffer(spkiB64),
      format: 'der',
      type: 'spki'
    });

    const valid = verify('sha256', signedData, keyObj, signatureBuf);
    if (!valid) {
      return { ok: false, reason: 'Invalid WebAuthn passkey signature.' };
    }
    return { ok: true, credentialId: proof.credentialId, publicKeySpki: spkiB64 };
  } catch (err) {
    return {
      ok: false,
      reason: `Passkey cryptographic verification failed: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export class PasskeyAuthManager {
  private readonly hostPasskeyPath: string | undefined;
  private readonly registeredDevicesPath: string | undefined;
  private pinnedHostPasskey: PinnedHostPasskey | null = null;
  private readonly registeredByCredId = new Map<string, InternalRegisteredDevice>();
  private readonly registeredById = new Map<string, InternalRegisteredDevice>();
  private readonly reconnectChallenges = new Map<string, InternalReconnectChallenge>();
  private readonly pairings = new Map<string, InternalPairing>();
  private readonly sessionsByToken = new Map<string, InternalSession>();
  private readonly sessionsById = new Map<string, InternalSession>();
  private readonly writeChallenges = new Map<string, InternalWriteChallenge>();
  private readonly writeTokens = new Map<string, InternalWriteToken>();
  private readonly hostChallenges = new Map<string, InternalHostChallenge>();
  private readonly hostTokens = new Map<string, InternalHostToken>();
  private readonly securityChanges = new Map<string, InternalSecurityChange>();

  constructor(dataDir?: string) {
    if (dataDir) {
      this.hostPasskeyPath = join(dataDir, 'host-passkey.json');
      this.registeredDevicesPath = join(dataDir, 'registered-devices.json');
      this.loadPinnedHostPasskey();
      this.loadRegisteredDevices();
    }
  }

  private loadRegisteredDevices(): void {
    if (!this.registeredDevicesPath || !existsSync(this.registeredDevicesPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.registeredDevicesPath, 'utf8')) as Partial<InternalRegisteredDevice>[];
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (item.id && item.credentialId && item.publicKeySpki) {
          const rec: InternalRegisteredDevice = {
            id: item.id,
            clientLabel: item.clientLabel ?? 'Registered Device',
            clientIp: item.clientIp ?? 'unknown',
            credentialId: item.credentialId,
            publicKeySpki: item.publicKeySpki,
            registeredAt: item.registeredAt ?? Date.now(),
            lastConnectedAt: item.lastConnectedAt ?? Date.now()
          };
          this.registeredByCredId.set(rec.credentialId, rec);
          this.registeredById.set(rec.id, rec);
        }
      }
    } catch {
      // ignore corrupted file
    }
  }

  private persistRegisteredDevices(): void {
    if (!this.registeredDevicesPath) return;
    const list = [...this.registeredById.values()];
    const tmp = `${this.registeredDevicesPath}.${randomUUID()}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.registeredDevicesPath);
    try {
      chmodSync(this.registeredDevicesPath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
  }

  private upsertRegisteredDevice(params: {
    readonly clientLabel: string;
    readonly clientIp: string;
    readonly credentialId: string;
    readonly publicKeySpki: string;
  }): InternalRegisteredDevice {
    const now = Date.now();
    const existing = this.registeredByCredId.get(params.credentialId);
    if (existing) {
      existing.clientIp = params.clientIp;
      existing.lastConnectedAt = now;
      this.persistRegisteredDevices();
      return existing;
    }
    const rec: InternalRegisteredDevice = {
      id: `dev-${randomUUID()}`,
      clientLabel: params.clientLabel,
      clientIp: params.clientIp,
      credentialId: params.credentialId,
      publicKeySpki: params.publicKeySpki,
      registeredAt: now,
      lastConnectedAt: now
    };
    this.registeredByCredId.set(rec.credentialId, rec);
    this.registeredById.set(rec.id, rec);
    this.persistRegisteredDevices();
    return rec;
  }

  listRegisteredDevices(): readonly RegisteredDeviceView[] {
    return [...this.registeredById.values()].map((d) => ({
      id: d.id,
      clientLabel: d.clientLabel,
      clientIp: d.clientIp,
      credentialId: d.credentialId,
      registeredAt: d.registeredAt,
      lastConnectedAt: d.lastConnectedAt
    }));
  }

  revokeRegisteredDevice(deviceId: string): boolean {
    const dev = this.registeredById.get(deviceId);
    if (!dev) return false;
    this.registeredById.delete(deviceId);
    this.registeredByCredId.delete(dev.credentialId);
    this.persistRegisteredDevices();
    // Also revoke any live sessions belonging to this credential
    for (const [id, s] of this.sessionsById) {
      if (s.credentialId === dev.credentialId) {
        this.sessionsById.delete(id);
        this.sessionsByToken.delete(s.token);
      }
    }
    return true;
  }

  createReconnectChallenge(): { readonly challengeId: string; readonly challenge: string; readonly expiresAt: number } {
    this.pruneExpired();
    const challengeId = `rch-${randomUUID()}`;
    const challenge = toBase64Url(randomBytes(32));
    const expiresAt = Date.now() + 2 * 60_000;
    this.reconnectChallenges.set(challengeId, {
      challengeId,
      challenge,
      expiresAt,
      used: false
    });
    return { challengeId, challenge, expiresAt };
  }

  /**
   * One-step Client Passkey reconnect for an already-registered remote device
   * (e.g. after client reopen or server restart), without needing host re-approval.
   */
  verifyReconnectChallenge(params: {
    readonly challengeId: string;
    readonly proof: PasskeyProof;
    readonly clientIp: string;
    readonly policy: SecurityPolicy;
  }):
    | {
        readonly ok: true;
        readonly sessionToken: string;
        readonly session: PairedSessionView;
        readonly credentialId: string;
        readonly publicKeySpki: string;
      }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const entry = this.reconnectChallenges.get(params.challengeId);
    if (!entry || entry.used) {
      return { ok: false, reason: 'Reconnect challenge not found or already consumed.' };
    }
    const dev = params.proof?.credentialId ? this.registeredByCredId.get(params.proof.credentialId) : undefined;
    if (!dev) {
      return {
        ok: false,
        reason: 'This device Passkey is not registered on the proxy server. Complete mutual pairing first.'
      };
    }

    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.challenge,
      expectedCredentialId: dev.credentialId,
      expectedPublicKeySpki: dev.publicKeySpki
    });
    if (!checked.ok) return checked;

    entry.used = true;
    const now = Date.now();
    dev.clientIp = params.clientIp;
    dev.lastConnectedAt = now;
    this.persistRegisteredDevices();

    const sessionId = `sess-${randomUUID()}`;
    const token = toBase64Url(randomBytes(32));
    const ttlMs = Math.max(1, params.policy.sessionTtlMinutes) * 60_000;
    const session: InternalSession = {
      id: sessionId,
      token,
      clientLabel: dev.clientLabel,
      clientIp: params.clientIp,
      credentialId: dev.credentialId,
      publicKeySpki: dev.publicKeySpki,
      createdAt: now,
      expiresAt: now + ttlMs
    };
    this.sessionsByToken.set(token, session);
    this.sessionsById.set(sessionId, session);
    return {
      ok: true,
      sessionToken: token,
      session: this.toPublicSession(session),
      credentialId: dev.credentialId,
      publicKeySpki: dev.publicKeySpki
    };
  }

  private loadPinnedHostPasskey(): void {
    if (!this.hostPasskeyPath || !existsSync(this.hostPasskeyPath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.hostPasskeyPath, 'utf8')) as Partial<PinnedHostPasskey>;
      if (parsed.credentialId && parsed.publicKeySpki) {
        this.pinnedHostPasskey = {
          credentialId: parsed.credentialId,
          publicKeySpki: parsed.publicKeySpki,
          enrolledAt: parsed.enrolledAt ?? Date.now()
        };
      }
    } catch {
      this.pinnedHostPasskey = null;
    }
  }

  private persistPinnedHostPasskey(pinned: PinnedHostPasskey): void {
    this.pinnedHostPasskey = pinned;
    if (!this.hostPasskeyPath) return;
    const tmp = `${this.hostPasskeyPath}.${randomUUID()}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(pinned, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.hostPasskeyPath);
    try {
      chmodSync(this.hostPasskeyPath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
  }

  getPinnedHostPasskey(): PinnedHostPasskey | null {
    return this.pinnedHostPasskey;
  }

  /**
   * Verifies a host passkey proof against the pinned host credential (enrolling
   * and pinning the credential on first host ceremony so arbitrary keys cannot
   * later forge host approvals).
   */
  private verifyOrPinHostProof(proof: PasskeyProof, expectedChallenge: string) {
    if (this.pinnedHostPasskey) {
      return verifyPasskeyProof({
        proof,
        expectedChallenge,
        expectedCredentialId: this.pinnedHostPasskey.credentialId,
        expectedPublicKeySpki: this.pinnedHostPasskey.publicKeySpki
      });
    }
    const checked = verifyPasskeyProof({ proof, expectedChallenge });
    if (checked.ok) {
      this.persistPinnedHostPasskey({
        credentialId: checked.credentialId,
        publicKeySpki: checked.publicKeySpki,
        enrolledAt: Date.now()
      });
    }
    return checked;
  }

  private generateVerificationCode(): string {
    const a = String(randomInt(100, 1000));
    const b = String(randomInt(100, 1000));
    return `${a}-${b}`;
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, p] of this.pairings) {
      if (p.status === 'pending' && p.expiresAt <= now) p.status = 'expired';
      if (p.status !== 'pending' && p.expiresAt + 60_000 <= now) this.pairings.delete(id);
    }
    for (const [token, s] of this.sessionsByToken) {
      if (s.expiresAt <= now) {
        this.sessionsByToken.delete(token);
        this.sessionsById.delete(s.id);
      }
    }
    for (const [id, rc] of this.reconnectChallenges) {
      if (rc.expiresAt <= now || rc.used) this.reconnectChallenges.delete(id);
    }
    for (const [id, c] of this.writeChallenges) {
      if (c.expiresAt <= now || c.used) this.writeChallenges.delete(id);
    }
    for (const [t, wt] of this.writeTokens) {
      if (wt.expiresAt <= now || (wt.singleUse && wt.used)) this.writeTokens.delete(t);
    }
    for (const [id, hc] of this.hostChallenges) {
      if (hc.expiresAt <= now || hc.used) this.hostChallenges.delete(id);
    }
    for (const [t, ht] of this.hostTokens) {
      if (ht.expiresAt <= now || (ht.singleUse && ht.used)) this.hostTokens.delete(t);
    }
    for (const [id, sc] of this.securityChanges) {
      if (sc.status === 'pending' && sc.expiresAt <= now) sc.status = 'expired';
      if (sc.status !== 'pending' && sc.expiresAt + 60_000 <= now) this.securityChanges.delete(id);
    }
  }

  startPairing(clientLabel: string, clientIp: string): { readonly pairing: PairingRequestView; readonly pollSecret: string } {
    this.pruneExpired();
    if (this.pairings.size >= MAX_PENDING_ITEMS) {
      const oldestKey = this.pairings.keys().next().value;
      if (oldestKey) this.pairings.delete(oldestKey);
    }
    const now = Date.now();
    const pairId = `pair-${randomUUID()}`;
    const pollSecret = toBase64Url(randomBytes(32));
    const entry: InternalPairing = {
      pairId,
      pollSecret,
      verificationCode: this.generateVerificationCode(),
      clientLabel: clientLabel.trim() || `Client (${clientIp})`,
      clientIp,
      hostChallenge: toBase64Url(randomBytes(32)),
      clientChallenge: toBase64Url(randomBytes(32)),
      hostApproved: false,
      clientVerified: false,
      status: 'pending',
      tokenDelivered: false,
      createdAt: now,
      expiresAt: now + 5 * 60_000
    };
    this.pairings.set(pairId, entry);
    return { pairing: this.toPublicPairing(entry), pollSecret };
  }

  listPendingPairings(): readonly PairingRequestView[] {
    this.pruneExpired();
    return [...this.pairings.values()]
      .filter((p) => p.status === 'pending')
      .map((p) => this.toPublicPairing(p));
  }

  getPairingStatus(
    pairId: string,
    pollSecret?: string
  ):
    | {
        readonly ok: true;
        readonly pairing: PairingRequestView;
        readonly sessionToken?: string;
        readonly session?: PairedSessionView;
      }
    | { readonly ok: false; readonly status: 403 | 404; readonly reason: string } {
    this.pruneExpired();
    const p = this.pairings.get(pairId);
    if (!p) return { ok: false, status: 404, reason: 'Pairing not found.' };
    if (!safeStringEqual(pollSecret, p.pollSecret)) {
      return { ok: false, status: 403, reason: 'Invalid or missing pairing poll secret.' };
    }
    const session = p.sessionId ? this.sessionsById.get(p.sessionId) : undefined;
    let deliveredToken: string | undefined;
    if (p.status === 'paired' && p.sessionToken && !p.tokenDelivered) {
      deliveredToken = p.sessionToken;
      p.tokenDelivered = true;
      delete p.sessionToken;
    }
    return {
      ok: true,
      pairing: this.toPublicPairing(p),
      ...(deliveredToken ? { sessionToken: deliveredToken } : {}),
      ...(session ? { session: this.toPublicSession(session) } : {})
    };
  }

  /**
   * Host side (MUST be called strictly from loopback): approves or rejects pairing
   * with pinned Host Passkey verification when `policy.requireMutualPasskey` is enabled.
   */
  hostDecidePairing(params: {
    readonly pairId: string;
    readonly approve: boolean;
    readonly proof?: PasskeyProof;
    readonly policy: SecurityPolicy;
  }): { readonly ok: true; readonly pairing: PairingRequestView } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const p = this.pairings.get(params.pairId);
    if (!p) return { ok: false, reason: 'Pairing request not found.' };
    if (p.status !== 'pending') return { ok: false, reason: `Pairing is already ${p.status}.` };

    if (!params.approve) {
      p.status = 'rejected';
      return { ok: true, pairing: this.toPublicPairing(p) };
    }

    if (params.policy.requireMutualPasskey) {
      if (!params.proof) {
        return { ok: false, reason: 'Host passkey assertion is required to approve pairing.' };
      }
      const checked = this.verifyOrPinHostProof(params.proof, p.hostChallenge);
      if (!checked.ok) return checked;
    }

    p.hostApproved = true;
    this.maybeFinalizePairing(p, params.policy);
    return { ok: true, pairing: this.toPublicPairing(p) };
  }

  /**
   * Remote client side: proves possession of its WebAuthn passkey against `clientChallenge`,
   * authenticated by `pollSecret`.
   */
  clientVerifyPairing(params: {
    readonly pairId: string;
    readonly pollSecret?: string;
    readonly proof: PasskeyProof;
    readonly policy: SecurityPolicy;
  }):
    | { readonly ok: true; readonly pairing: PairingRequestView; readonly sessionToken?: string }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const p = this.pairings.get(params.pairId);
    if (!p) return { ok: false, reason: 'Pairing request not found.' };
    if (!safeStringEqual(params.pollSecret, p.pollSecret)) {
      return { ok: false, reason: 'Invalid or missing pairing poll secret.' };
    }
    if (p.status !== 'pending') return { ok: false, reason: `Pairing is already ${p.status}.` };

    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: p.clientChallenge
    });
    if (!checked.ok) return checked;

    p.clientVerified = true;
    p.clientCredentialId = checked.credentialId;
    p.clientPublicKeySpki = checked.publicKeySpki;
    const issuedToken = this.maybeFinalizePairing(p, params.policy);
    if (issuedToken) {
      p.tokenDelivered = true;
      delete p.sessionToken;
    }
    return {
      ok: true,
      pairing: this.toPublicPairing(p),
      ...(issuedToken ? { sessionToken: issuedToken } : {})
    };
  }

  private maybeFinalizePairing(p: InternalPairing, policy: SecurityPolicy): string | undefined {
    if (!p.hostApproved || !p.clientVerified || !p.clientCredentialId || !p.clientPublicKeySpki) {
      return undefined;
    }
    const now = Date.now();
    const sessionId = `sess-${randomUUID()}`;
    const token = toBase64Url(randomBytes(32));
    const ttlMs = Math.max(1, policy.sessionTtlMinutes) * 60_000;
    const session: InternalSession = {
      id: sessionId,
      token,
      clientLabel: p.clientLabel,
      clientIp: p.clientIp,
      credentialId: p.clientCredentialId,
      publicKeySpki: p.clientPublicKeySpki,
      createdAt: now,
      expiresAt: now + ttlMs
    };
    this.sessionsByToken.set(token, session);
    this.sessionsById.set(sessionId, session);
    this.upsertRegisteredDevice({
      clientLabel: p.clientLabel,
      clientIp: p.clientIp,
      credentialId: p.clientCredentialId,
      publicKeySpki: p.clientPublicKeySpki
    });
    p.status = 'paired';
    p.sessionId = sessionId;
    p.sessionToken = token;
    return token;
  }

  validateSession(token?: string): PairedSessionView | null {
    this.pruneExpired();
    if (!token) return null;
    const session = this.sessionsByToken.get(token);
    return session ? this.toPublicSession(session) : null;
  }

  listSessions(): readonly PairedSessionView[] {
    this.pruneExpired();
    return [...this.sessionsById.values()].map((s) => this.toPublicSession(s));
  }

  revokeSession(sessionId: string): boolean {
    const s = this.sessionsById.get(sessionId);
    if (!s) return false;
    this.sessionsById.delete(sessionId);
    this.sessionsByToken.delete(s.token);
    return true;
  }

  createWriteChallenge(sessionToken: string, action: string): {
    readonly ok: true;
    readonly challengeId: string;
    readonly challenge: string;
    readonly credentialId: string;
  } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const session = this.sessionsByToken.get(sessionToken);
    if (!session) return { ok: false, reason: 'Invalid or expired remote session.' };

    const challengeId = `wch-${randomUUID()}`;
    const challenge = toBase64Url(randomBytes(32));
    this.writeChallenges.set(challengeId, {
      challengeId,
      sessionId: session.id,
      challenge,
      action,
      expiresAt: Date.now() + 2 * 60_000,
      used: false
    });
    return { ok: true, challengeId, challenge, credentialId: session.credentialId };
  }

  verifyWriteChallenge(params: {
    readonly sessionToken: string;
    readonly challengeId: string;
    readonly proof: PasskeyProof;
    readonly policy: SecurityPolicy;
  }): { readonly ok: true; readonly writeToken: string; readonly expiresAt: number } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const session = this.sessionsByToken.get(params.sessionToken);
    if (!session) return { ok: false, reason: 'Invalid or expired remote session.' };

    const entry = this.writeChallenges.get(params.challengeId);
    if (!entry || entry.used || entry.sessionId !== session.id) {
      return { ok: false, reason: 'Write challenge not found or already consumed.' };
    }

    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.challenge,
      expectedCredentialId: session.credentialId,
      expectedPublicKeySpki: session.publicKeySpki
    });
    if (!checked.ok) return checked;

    entry.used = true;
    const now = Date.now();
    session.lastWriteAuthAt = now;

    const graceMs = Math.max(0, params.policy.writePasskeyGraceSeconds) * 1000;
    const singleUse = graceMs === 0;
    const expiresAt = now + (singleUse ? 60_000 : graceMs);
    const writeToken = toBase64Url(randomBytes(32));
    this.writeTokens.set(writeToken, {
      token: writeToken,
      sessionId: session.id,
      expiresAt,
      used: false,
      singleUse
    });
    return { ok: true, writeToken, expiresAt };
  }

  consumeWriteAuthorization(params: {
    readonly sessionToken?: string;
    readonly writeToken?: string;
    readonly policy: SecurityPolicy;
  }): boolean {
    this.pruneExpired();
    if (!params.policy.requireWritePasskey) return true;
    if (!params.sessionToken) return false;
    const session = this.sessionsByToken.get(params.sessionToken);
    if (!session) return false;

    if (params.writeToken) {
      const wt = this.writeTokens.get(params.writeToken);
      if (wt && wt.sessionId === session.id && wt.expiresAt > Date.now() && !(wt.singleUse && wt.used)) {
        wt.used = true;
        return true;
      }
    }

    if (params.policy.writePasskeyGraceSeconds > 0 && session.lastWriteAuthAt) {
      if (Date.now() - session.lastWriteAuthAt <= params.policy.writePasskeyGraceSeconds * 1000) {
        return true;
      }
    }

    return false;
  }

  // === Loopback Host Passkey Verification (pinned host credential) ===
  createHostChallenge(action: string): {
    readonly challengeId: string;
    readonly challenge: string;
    readonly pinnedCredentialId?: string;
    readonly pinnedPublicKeySpki?: string;
  } {
    this.pruneExpired();
    const challengeId = `hch-${randomUUID()}`;
    const challenge = toBase64Url(randomBytes(32));
    this.hostChallenges.set(challengeId, {
      challengeId,
      challenge,
      action,
      expiresAt: Date.now() + 2 * 60_000,
      used: false
    });
    return {
      challengeId,
      challenge,
      ...(this.pinnedHostPasskey
        ? {
            pinnedCredentialId: this.pinnedHostPasskey.credentialId,
            pinnedPublicKeySpki: this.pinnedHostPasskey.publicKeySpki
          }
        : {})
    };
  }

  verifyHostChallenge(params: {
    readonly challengeId: string;
    readonly proof: PasskeyProof;
    readonly policy?: SecurityPolicy;
  }):
    | {
        readonly ok: true;
        readonly hostWriteToken: string;
        readonly expiresAt: number;
        readonly credentialId: string;
        readonly publicKeySpki: string;
      }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const entry = this.hostChallenges.get(params.challengeId);
    if (!entry || entry.used) {
      return { ok: false, reason: 'Host passkey challenge not found or already consumed.' };
    }
    const checked = this.verifyOrPinHostProof(params.proof, entry.challenge);
    if (!checked.ok) return checked;

    entry.used = true;
    const graceSec = params.policy?.hostWriteGraceSeconds ?? 3600;
    const singleUse = graceSec <= 0;
    const hostWriteToken = toBase64Url(randomBytes(32));
    const expiresAt = Date.now() + (singleUse ? 60_000 : graceSec * 1000);
    this.hostTokens.set(hostWriteToken, {
      token: hostWriteToken,
      expiresAt,
      used: false,
      singleUse
    });
    return {
      ok: true,
      hostWriteToken,
      expiresAt,
      credentialId: checked.credentialId,
      publicKeySpki: checked.publicKeySpki
    };
  }

  hasValidHostWriteToken(token: string | undefined): boolean {
    this.pruneExpired();
    if (!token) return false;
    const entry = this.hostTokens.get(token);
    return Boolean(entry && entry.expiresAt > Date.now() && !(entry.singleUse && entry.used));
  }

  consumeHostWriteToken(
    token: string | undefined,
    policy: SecurityPolicy,
    options?: { readonly isSecurityWrite?: boolean }
  ): boolean {
    this.pruneExpired();
    const isSec = options?.isSecurityWrite ?? true;
    if (isSec ? !policy.requireHostPasskeyForSecurityWrites : !policy.requireLoopbackWritePasskey) {
      return true;
    }
    if (!token) return false;
    const entry = this.hostTokens.get(token);
    if (!entry || entry.expiresAt <= Date.now() || (entry.singleUse && entry.used)) return false;
    if (entry.singleUse) entry.used = true;
    return true;
  }

  // === Remote Mutual Passkey Security Change Requests ===
  startSecurityChange(params: {
    readonly sessionToken: string;
    readonly action: string;
    readonly patch: Partial<SecurityPolicy>;
  }): { readonly ok: true; readonly change: SecurityChangeRequestView } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const session = this.sessionsByToken.get(params.sessionToken);
    if (!session) return { ok: false, reason: 'Paired remote passkey session is required.' };
    const now = Date.now();
    const changeId = `sec-${randomUUID()}`;
    const entry: InternalSecurityChange = {
      changeId,
      sessionId: session.id,
      verificationCode: this.generateVerificationCode(),
      clientLabel: session.clientLabel,
      clientIp: session.clientIp,
      action: params.action,
      patch: params.patch,
      hostChallenge: toBase64Url(randomBytes(32)),
      clientChallenge: toBase64Url(randomBytes(32)),
      hostApproved: false,
      clientVerified: false,
      status: 'pending',
      createdAt: now,
      expiresAt: now + 5 * 60_000
    };
    this.securityChanges.set(changeId, entry);
    return { ok: true, change: this.toPublicSecurityChange(entry) };
  }

  listPendingSecurityChanges(): readonly SecurityChangeRequestView[] {
    this.pruneExpired();
    return [...this.securityChanges.values()]
      .filter((c) => c.status === 'pending')
      .map((c) => this.toPublicSecurityChange(c));
  }

  getSecurityChange(changeId: string): SecurityChangeRequestView | null {
    this.pruneExpired();
    const c = this.securityChanges.get(changeId);
    return c ? this.toPublicSecurityChange(c) : null;
  }

  clientVerifySecurityChange(params: {
    readonly changeId: string;
    readonly sessionToken: string;
    readonly proof: PasskeyProof;
  }):
    | { readonly ok: true; readonly change: SecurityChangeRequestView; readonly readyToApply: boolean }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const session = this.sessionsByToken.get(params.sessionToken);
    const entry = this.securityChanges.get(params.changeId);
    if (!session || !entry || entry.sessionId !== session.id) {
      return { ok: false, reason: 'Security change request not found for this session.' };
    }
    if (entry.status !== 'pending') {
      return { ok: false, reason: `Security change request is already ${entry.status}.` };
    }
    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.clientChallenge,
      expectedCredentialId: session.credentialId,
      expectedPublicKeySpki: session.publicKeySpki
    });
    if (!checked.ok) return checked;

    entry.clientVerified = true;
    const readyToApply = entry.hostApproved && entry.clientVerified;
    if (readyToApply) entry.status = 'applied';
    return { ok: true, change: this.toPublicSecurityChange(entry), readyToApply };
  }

  hostDecideSecurityChange(params: {
    readonly changeId: string;
    readonly approve: boolean;
    readonly proof?: PasskeyProof;
  }):
    | { readonly ok: true; readonly change: SecurityChangeRequestView; readonly readyToApply: boolean }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const entry = this.securityChanges.get(params.changeId);
    if (!entry) return { ok: false, reason: 'Security change request not found.' };
    if (entry.status !== 'pending') {
      return { ok: false, reason: `Security change request is already ${entry.status}.` };
    }
    if (!params.approve) {
      entry.status = 'rejected';
      return { ok: true, change: this.toPublicSecurityChange(entry), readyToApply: false };
    }
    if (!params.proof) {
      return { ok: false, reason: 'Host passkey assertion is required to approve security changes.' };
    }
    const checked = this.verifyOrPinHostProof(params.proof, entry.hostChallenge);
    if (!checked.ok) return checked;

    entry.hostApproved = true;
    const readyToApply = entry.hostApproved && entry.clientVerified;
    if (readyToApply) entry.status = 'applied';
    return { ok: true, change: this.toPublicSecurityChange(entry), readyToApply };
  }

  private toPublicSecurityChange(c: InternalSecurityChange): SecurityChangeRequestView {
    return {
      changeId: c.changeId,
      verificationCode: c.verificationCode,
      clientLabel: c.clientLabel,
      clientIp: c.clientIp,
      action: c.action,
      patch: c.patch,
      hostChallenge: c.hostChallenge,
      clientChallenge: c.clientChallenge,
      hostApproved: c.hostApproved,
      clientVerified: c.clientVerified,
      status: c.status,
      createdAt: c.createdAt,
      expiresAt: c.expiresAt
    };
  }

  private toPublicPairing(p: InternalPairing): PairingRequestView {
    return {
      pairId: p.pairId,
      verificationCode: p.verificationCode,
      clientLabel: p.clientLabel,
      clientIp: p.clientIp,
      hostChallenge: p.hostChallenge,
      clientChallenge: p.clientChallenge,
      hostApproved: p.hostApproved,
      clientVerified: p.clientVerified,
      status: p.status,
      createdAt: p.createdAt,
      expiresAt: p.expiresAt
    };
  }

  private toPublicSession(s: InternalSession): PairedSessionView {
    return {
      id: s.id,
      clientLabel: s.clientLabel,
      clientIp: s.clientIp,
      credentialId: s.credentialId,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      ...(s.lastWriteAuthAt ? { lastWriteAuthAt: s.lastWriteAuthAt } : {})
    };
  }
}
