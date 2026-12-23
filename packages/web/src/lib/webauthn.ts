import type { PasskeyProof } from '@proxybro/core';

function toBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): ArrayBuffer {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const raw = atob(norm + pad);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

export interface LocalPasskeyIdentity {
  readonly credentialId: string;
  readonly publicKeySpki: string;
}

export function isIpLiteralHost(hostname: string): boolean {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(':');
}

function resolveWebAuthnRpId(): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  if (isIpLiteralHost(host)) {
    const portPart = window.location.port ? `:${window.location.port}` : '';
    throw new Error(
      `WebAuthn Passkey cannot run on IP address "${host}". Open http://localhost${portPart}/ instead.`
    );
  }
  return host;
}

export function isWebAuthnAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator.credentials?.create === 'function'
  );
}

/**
 * Registers a fresh ES256 (P-256) WebAuthn Passkey on this device and immediately
 * signs the provided server challenge so proxybro server can verify it cryptographically.
 */
export async function registerAndSignPasskey(
  challenge: string,
  displayName: string
): Promise<{ readonly proof: PasskeyProof; readonly identity: LocalPasskeyIdentity }> {
  if (!isWebAuthnAvailable()) {
    throw new Error(
      'WebAuthn Passkey requires a secure context (HTTPS with proxybro CA or http://localhost).'
    );
  }

  const rpId = resolveWebAuthnRpId();
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);

  const created = (await navigator.credentials.create({
    publicKey: {
      rp: { id: rpId, name: 'proxybro' },
      user: {
        id: userId,
        name: displayName,
        displayName
      },
      challenge: fromBase64Url(challenge),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256 (P-256)
      authenticatorSelection: {
        userVerification: 'required',
        residentKey: 'preferred'
      },
      timeout: 60_000,
      attestation: 'none'
    }
  })) as PublicKeyCredential | null;

  if (!created) {
    throw new Error('Passkey creation was cancelled.');
  }

  const attResp = created.response as AuthenticatorAttestationResponse;
  const spkiBuf = attResp.getPublicKey?.();
  if (!spkiBuf) {
    throw new Error('Browser did not return SPKI public key from Passkey registration.');
  }

  const credentialId = toBase64Url(created.rawId);
  const publicKeySpki = toBase64Url(spkiBuf);
  const identity: LocalPasskeyIdentity = { credentialId, publicKeySpki };

  const proof = await assertExistingPasskey(challenge, identity);
  return { proof, identity };
}

/**
 * Prompts the user's device Passkey to sign a server challenge (used for host approval,
 * remote pairing, and per-write re-verification).
 */
export async function assertExistingPasskey(
  challenge: string,
  identity: LocalPasskeyIdentity
): Promise<PasskeyProof> {
  if (!isWebAuthnAvailable()) {
    throw new Error(
      'WebAuthn Passkey requires a secure context (HTTPS with proxybro CA or localhost / adb reverse).'
    );
  }

  const rpId = resolveWebAuthnRpId();
  const assertion = (await navigator.credentials.get({
    publicKey: {
      rpId,
      challenge: fromBase64Url(challenge),
      allowCredentials: [{ type: 'public-key', id: fromBase64Url(identity.credentialId) }],
      userVerification: 'required',
      timeout: 60_000
    }
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey verification was cancelled.');
  }

  const resp = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: toBase64Url(assertion.rawId),
    publicKeySpki: identity.publicKeySpki,
    authenticatorData: toBase64Url(resp.authenticatorData),
    clientDataJSON: toBase64Url(resp.clientDataJSON),
    signature: toBase64Url(resp.signature)
  };
}

/**
 * Prompts the OS/browser Passkey picker for a discoverable resident Passkey
 * without relying on localStorage or sessionStorage. The server resolves the
 * returned `credentialId` against `~/.proxybro/registered-devices.json`.
 */
export async function assertDiscoverablePasskey(challenge: string): Promise<PasskeyProof> {
  if (!isWebAuthnAvailable()) {
    throw new Error(
      'WebAuthn Passkey requires a secure context (HTTPS with proxybro CA or http://localhost).'
    );
  }

  const rpId = resolveWebAuthnRpId();
  const assertion = (await navigator.credentials.get({
    publicKey: {
      rpId,
      challenge: fromBase64Url(challenge),
      userVerification: 'required',
      timeout: 60_000
    }
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey sign-in was cancelled.');
  }

  const resp = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: toBase64Url(assertion.rawId),
    authenticatorData: toBase64Url(resp.authenticatorData),
    clientDataJSON: toBase64Url(resp.clientDataJSON),
    signature: toBase64Url(resp.signature)
  };
}
