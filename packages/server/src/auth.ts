import { createHash, createPublicKey, randomBytes, randomInt, randomUUID, verify } from 'node:crypto';
import type {
  PairedSessionView,
  PairingRequestView,
  PasskeyProof,
  SecurityChangeRequestView,
  SecurityPolicy
} from '@proxybro/core';

interface InternalPairing extends PairingRequestView {
  hostApproved: boolean;
  clientVerified: boolean;
  status: 'pending' | 'paired' | 'rejected' | 'expired';
  clientCredentialId?: string;
  clientPublicKeySpki?: string;
  sessionToken?: string;
  sessionId?: string;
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
}

interface InternalSecurityChange extends SecurityChangeRequestView {
  readonly sessionId: string;
  hostApproved: boolean;
  clientVerified: boolean;
  status: 'pending' | 'applied' | 'rejected' | 'expired';
}

function base64UrlToBuffer(input: string): Buffer {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, 'base64');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Verifies a WebAuthn ES256 (ECDSA P-256 + SHA-256) assertion proof against
 * the expected server-issued challenge and SPKI public key.
 */
export function verifyPasskeyProof(options: {
  readonly proof: PasskeyProof;
  readonly expectedChallenge: string;
  readonly expectedPublicKeySpki?: string;
}): { readonly ok: true; readonly credentialId: string; readonly publicKeySpki: string } | { readonly ok: false; readonly reason: string } {
  const { proof, expectedChallenge } = options;
  if (!proof || typeof proof !== 'object') {
    return { ok: false, reason: 'Missing passkey proof.' };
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
    // Check User Present (UP) bit (0x01)
    if ((authData[32]! & 0x01) === 0) {
      return { ok: false, reason: 'Authenticator did not confirm user presence.' };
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
  private readonly pairings = new Map<string, InternalPairing>();
  private readonly sessionsByToken = new Map<string, InternalSession>();
  private readonly sessionsById = new Map<string, InternalSession>();
  private readonly writeChallenges = new Map<string, InternalWriteChallenge>();
  private readonly writeTokens = new Map<string, InternalWriteToken>();
  private readonly hostChallenges = new Map<string, InternalHostChallenge>();
  private readonly hostTokens = new Map<string, InternalHostToken>();
  private readonly securityChanges = new Map<string, InternalSecurityChange>();

  private generateVerificationCode(): string {
    const a = String(randomInt(100, 1000));
    const b = String(randomInt(100, 1000));
    return `${a}-${b}`;
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const p of this.pairings.values()) {
      if (p.status === 'pending' && p.expiresAt <= now) {
        p.status = 'expired';
      }
    }
    for (const [token, s] of this.sessionsByToken) {
      if (s.expiresAt <= now) {
        this.sessionsByToken.delete(token);
        this.sessionsById.delete(s.id);
      }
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
      if (ht.expiresAt <= now || ht.used) this.hostTokens.delete(t);
    }
    for (const sc of this.securityChanges.values()) {
      if (sc.status === 'pending' && sc.expiresAt <= now) sc.status = 'expired';
    }
  }

  startPairing(clientLabel: string, clientIp: string): PairingRequestView {
    this.pruneExpired();
    const now = Date.now();
    const pairId = `pair-${randomUUID().slice(0, 10)}`;
    const entry: InternalPairing = {
      pairId,
      verificationCode: this.generateVerificationCode(),
      clientLabel: clientLabel.trim() || `Client (${clientIp})`,
      clientIp,
      hostChallenge: toBase64Url(randomBytes(32)),
      clientChallenge: toBase64Url(randomBytes(32)),
      hostApproved: false,
      clientVerified: false,
      status: 'pending',
      createdAt: now,
      expiresAt: now + 5 * 60_000
    };
    this.pairings.set(pairId, entry);
    return this.toPublicPairing(entry);
  }

  listPendingPairings(): readonly PairingRequestView[] {
    this.pruneExpired();
    return [...this.pairings.values()]
      .filter((p) => p.status === 'pending')
      .map((p) => this.toPublicPairing(p));
  }

  getPairingStatus(pairId: string): {
    readonly pairing: PairingRequestView;
    readonly sessionToken?: string;
    readonly session?: PairedSessionView;
  } | null {
    this.pruneExpired();
    const p = this.pairings.get(pairId);
    if (!p) return null;
    const session = p.sessionId ? this.sessionsById.get(p.sessionId) : undefined;
    return {
      pairing: this.toPublicPairing(p),
      ...(p.status === 'paired' && p.sessionToken ? { sessionToken: p.sessionToken } : {}),
      ...(session ? { session: this.toPublicSession(session) } : {})
    };
  }

  /**
   * Host side (MUST be called strictly from loopback): approves or rejects pairing
   * with host passkey verification when `policy.requireMutualPasskey` is enabled.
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
      const checked = verifyPasskeyProof({
        proof: params.proof,
        expectedChallenge: p.hostChallenge
      });
      if (!checked.ok) return checked;
    }

    p.hostApproved = true;
    this.maybeFinalizePairing(p, params.policy);
    return { ok: true, pairing: this.toPublicPairing(p) };
  }

  /**
   * Remote client side: proves possession of its WebAuthn passkey against `clientChallenge`.
   */
  clientVerifyPairing(params: {
    readonly pairId: string;
    readonly proof: PasskeyProof;
    readonly policy: SecurityPolicy;
  }):
    | { readonly ok: true; readonly pairing: PairingRequestView; readonly sessionToken?: string }
    | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const p = this.pairings.get(params.pairId);
    if (!p) return { ok: false, reason: 'Pairing request not found.' };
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
    const sessionId = `sess-${randomUUID().slice(0, 10)}`;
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

  /**
   * Issues a fresh short-lived challenge for a remote client's write operation.
   */
  createWriteChallenge(sessionToken: string, action: string): {
    readonly ok: true;
    readonly challengeId: string;
    readonly challenge: string;
    readonly credentialId: string;
  } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const session = this.sessionsByToken.get(sessionToken);
    if (!session) return { ok: false, reason: 'Invalid or expired remote session.' };

    const challengeId = `wch-${randomUUID().slice(0, 10)}`;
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

  /**
   * Verifies the remote client's fresh WebAuthn passkey assertion for a write operation
   * and returns a short-lived write authorization token.
   */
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

    if (params.proof.credentialId !== session.credentialId) {
      return { ok: false, reason: 'Passkey credential does not match the paired session.' };
    }

    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.challenge,
      expectedPublicKeySpki: session.publicKeySpki
    });
    if (!checked.ok) return checked;

    entry.used = true;
    const now = Date.now();
    session.lastWriteAuthAt = now;

    const graceMs = Math.max(0, params.policy.writePasskeyGraceSeconds) * 1000;
    const singleUse = graceMs === 0;
    const expiresAt = now + (singleUse ? 60_000 : graceMs);
    const writeToken = toBase64Url(randomBytes(24));
    this.writeTokens.set(writeToken, {
      token: writeToken,
      sessionId: session.id,
      expiresAt,
      used: false,
      singleUse
    });
    return { ok: true, writeToken, expiresAt };
  }

  /**
   * Checks whether a remote write request satisfies `policy.requireWritePasskey`.
   */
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

  // === Loopback Host Passkey Verification for Security Management Writes ===
  createHostChallenge(action: string): { readonly challengeId: string; readonly challenge: string } {
    this.pruneExpired();
    const challengeId = `hch-${randomUUID().slice(0, 10)}`;
    const challenge = toBase64Url(randomBytes(32));
    this.hostChallenges.set(challengeId, {
      challengeId,
      challenge,
      action,
      expiresAt: Date.now() + 2 * 60_000,
      used: false
    });
    return { challengeId, challenge };
  }

  verifyHostChallenge(params: {
    readonly challengeId: string;
    readonly proof: PasskeyProof;
  }): { readonly ok: true; readonly hostWriteToken: string; readonly expiresAt: number } | { readonly ok: false; readonly reason: string } {
    this.pruneExpired();
    const entry = this.hostChallenges.get(params.challengeId);
    if (!entry || entry.used) {
      return { ok: false, reason: 'Host passkey challenge not found or already consumed.' };
    }
    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.challenge
    });
    if (!checked.ok) return checked;

    entry.used = true;
    const hostWriteToken = toBase64Url(randomBytes(24));
    const expiresAt = Date.now() + 60_000;
    this.hostTokens.set(hostWriteToken, {
      token: hostWriteToken,
      expiresAt,
      used: false
    });
    return { ok: true, hostWriteToken, expiresAt };
  }

  consumeHostWriteToken(token: string | undefined, policy: SecurityPolicy): boolean {
    this.pruneExpired();
    if (!policy.requireHostPasskeyForSecurityWrites) return true;
    if (!token) return false;
    const entry = this.hostTokens.get(token);
    if (!entry || entry.used || entry.expiresAt <= Date.now()) return false;
    entry.used = true;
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
    const changeId = `sec-${randomUUID().slice(0, 10)}`;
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
    if (params.proof.credentialId !== session.credentialId) {
      return { ok: false, reason: 'Client passkey credential mismatch.' };
    }
    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.clientChallenge,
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
    const checked = verifyPasskeyProof({
      proof: params.proof,
      expectedChallenge: entry.hostChallenge
    });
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
