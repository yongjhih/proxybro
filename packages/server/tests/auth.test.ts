import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PasskeyProof } from '@proxybro/core';
import { ProxybroServer, createDefaultServerConfig } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'proxybro-auth-'));
  tempDirs.push(dir);
  return dir;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Produces a genuine ECDSA P-256 (ES256) WebAuthn passkey assertion signed over
 * authenticatorData || sha256(clientDataJSON) for testing server verification.
 */
function makeSyntheticPasskeyDevice(credentialId: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKeySpki = toBase64Url(publicKey.export({ format: 'der', type: 'spki' }) as Buffer);

  return {
    credentialId,
    publicKeySpki,
    signChallenge(challenge: string): PasskeyProof {
      const rpIdHash = createHash('sha256').update('localhost').digest();
      const flagsAndCounter = Buffer.from([0x05, 0x00, 0x00, 0x00, 0x01]); // UP + UV
      const authData = Buffer.concat([rpIdHash, flagsAndCounter]);
      const clientDataRaw = Buffer.from(
        JSON.stringify({ type: 'webauthn.get', challenge, origin: 'https://proxybro.test' }),
        'utf8'
      );
      const clientDataHash = createHash('sha256').update(clientDataRaw).digest();
      const signature = sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);
      return {
        credentialId,
        publicKeySpki,
        authenticatorData: toBase64Url(authData),
        clientDataJSON: toBase64Url(clientDataRaw),
        signature: toBase64Url(signature)
      };
    }
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Mutual Passkey Authentication, Write Passkey Re-Auth & Loopback-Only Security Policy', () => {
  it('enforces mutual host+client passkey pairing, per-write passkey verification, and loopback-only security writes', async () => {
    const server = new ProxybroServer({
      ...createDefaultServerConfig(makeTempDir()),
      port: 0
    });
    const { port } = await server.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    const remoteHeaders = { origin: 'https://phone.remote.test' };

    const hostKey = makeSyntheticPasskeyDevice('host-cred-1');
    const phoneKey = makeSyntheticPasskeyDevice('phone-cred-1');

    try {
      // 1. Remote phone without session or API key is rejected (401)
      const unauth = await fetch(`${baseUrl}/api/records`, { headers: remoteHeaders });
      expect(unauth.status).toBe(401);

      // 2. Remote phone starts mutual pairing (receives 256-bit pollSecret)
      const startRes = await fetch(`${baseUrl}/api/auth/pair/start`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ clientLabel: 'QA Pixel Phone' })
      });
      expect(startRes.status).toBe(201);
      const { pairing, pollSecret } = (await startRes.json()) as {
        pairing: { pairId: string; hostChallenge: string; clientChallenge: string; verificationCode: string };
        pollSecret: string;
      };
      expect(pairing.verificationCode).toMatch(/^\d{3}-\d{3}$/);
      expect(pollSecret.length).toBeGreaterThanOrEqual(32);

      // Polling status without pollSecret is rejected (403)
      const statusNoSecret = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/status`, {
        headers: remoteHeaders
      });
      expect(statusNoSecret.status).toBe(403);

      // 3. Remote client CANNOT read pending host queue or self-approve (403 LOOPBACK_ONLY_SECURITY_CHANGE)
      const remotePending = await fetch(`${baseUrl}/api/auth/pair/pending`, { headers: remoteHeaders });
      expect(remotePending.status).toBe(403);

      const remoteSelfApprove = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/host-approve`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ approve: true, proof: hostKey.signChallenge(pairing.hostChallenge) })
      });
      expect(remoteSelfApprove.status).toBe(403);

      // 4. Remote phone verifies its own Passkey (with pollSecret) -> still pending until host approves too!
      const clientVerRes = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/client-verify`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-pair-secret': pollSecret
        },
        body: JSON.stringify({ proof: phoneKey.signChallenge(pairing.clientChallenge) })
      });
      expect(clientVerRes.status).toBe(200);
      const clientVerJson = (await clientVerRes.json()) as { pairing: { status: string }; sessionToken?: string };
      expect(clientVerJson.pairing.status).toBe('pending');
      expect(clientVerJson.sessionToken).toBeUndefined();

      // 5. Host loopback App verifies Host Passkey & approves (pins hostKey!) -> pairing completes!
      const hostApproveRes = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/host-approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approve: true, proof: hostKey.signChallenge(pairing.hostChallenge) })
      });
      expect(hostApproveRes.status).toBe(200);

      const statusRes = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/status`, {
        headers: { ...remoteHeaders, 'x-proxybro-pair-secret': pollSecret }
      });
      const statusJson = (await statusRes.json()) as { pairing: { status: string }; sessionToken?: string };
      expect(statusJson.pairing.status).toBe('paired');
      expect(statusJson.sessionToken).toBeTruthy();
      const sessionToken = statusJson.sessionToken!;

      // Token is delivered once and scrubbed on subsequent polls
      const statusSecondPoll = await fetch(`${baseUrl}/api/auth/pair/${pairing.pairId}/status`, {
        headers: { ...remoteHeaders, 'x-proxybro-pair-secret': pollSecret }
      });
      expect(((await statusSecondPoll.json()) as { sessionToken?: string }).sessionToken).toBeUndefined();

      // Spoofed/different ES256 key CANNOT pass pinned Host Passkey check!
      const rogueHostKey = makeSyntheticPasskeyDevice('rogue-cred-99');
      const rogueChRes = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rogue_attempt' })
      });
      const { challengeId: rogueChId, challenge: rogueCh } = (await rogueChRes.json()) as {
        challengeId: string;
        challenge: string;
      };
      const rogueVer = await fetch(`${baseUrl}/api/auth/host-verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: rogueChId, proof: rogueHostKey.signChallenge(rogueCh) })
      });
      expect(rogueVer.status).toBe(403);

      // 6. Remote phone can now READ traffic records with x-proxybro-session
      const readOk = await fetch(`${baseUrl}/api/records`, {
        headers: { ...remoteHeaders, 'x-proxybro-session': sessionToken }
      });
      expect(readOk.status).toBe(200);

      // 7. Remote phone WRITE without fresh write passkey is rejected with 403 WRITE_PASSKEY_REQUIRED
      const writeBlocked = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.example.com/v1/items',
          action: 'respond',
          status: 200,
          body: '{"ok":true}'
        })
      });
      expect(writeBlocked.status).toBe(403);
      const writeBlockedJson = (await writeBlocked.json()) as { error: string; challengeRequired: boolean };
      expect(writeBlockedJson.error).toBe('WRITE_PASSKEY_REQUIRED');
      expect(writeBlockedJson.challengeRequired).toBe(true);

      // 8. Remote phone completes write passkey re-verification -> write succeeds!
      const chRes = await fetch(`${baseUrl}/api/auth/write-challenge`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': sessionToken },
        body: JSON.stringify({ action: 'create_mock' })
      });
      expect(chRes.status).toBe(200);
      const { challengeId, challenge } = (await chRes.json()) as { challengeId: string; challenge: string };

      const wVerRes = await fetch(`${baseUrl}/api/auth/write-verify`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': sessionToken },
        body: JSON.stringify({ challengeId, proof: phoneKey.signChallenge(challenge) })
      });
      expect(wVerRes.status).toBe(200);
      const { writeToken } = (await wVerRes.json()) as { writeToken: string };

      const writeOk = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken,
          'x-proxybro-write-token': writeToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.example.com/v1/items',
          action: 'respond',
          status: 200,
          body: '{"ok":true}'
        })
      });
      expect(writeOk.status).toBe(201);

      // 9. Single-use write token cannot be replayed (when grace=0)
      const replayBlocked = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken,
          'x-proxybro-write-token': writeToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.example.com/v1/replay',
          action: 'respond',
          status: 200
        })
      });
      expect(replayBlocked.status).toBe(403);

      // 10. Remote direct security write is rejected (must use Mutual Passkey flow)
      const remoteSecWrite = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken,
          'x-proxybro-key': server.apiKey
        },
        body: JSON.stringify({
          security: { requireWritePasskey: false }
        })
      });
      expect(remoteSecWrite.status).toBe(403);
      expect(((await remoteSecWrite.json()) as { error: string }).error).toBe(
        'MUTUAL_PASSKEY_SECURITY_CHANGE_REQUIRED'
      );

      // 11. Loopback security write ALSO requires Host Passkey verification!
      const hostSecNoPasskey = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          security: { writePasskeyGraceSeconds: 30 }
        })
      });
      expect(hostSecNoPasskey.status).toBe(403);
      expect(((await hostSecNoPasskey.json()) as { error: string }).error).toBe('HOST_PASSKEY_REQUIRED');

      const hostChRes = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'update_security_policy' })
      });
      expect(hostChRes.status).toBe(200);
      const { challengeId: hostChId, challenge: hostCh } = (await hostChRes.json()) as {
        challengeId: string;
        challenge: string;
      };
      const hostVerRes = await fetch(`${baseUrl}/api/auth/host-verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: hostChId, proof: hostKey.signChallenge(hostCh) })
      });
      expect(hostVerRes.status).toBe(200);
      const { hostWriteToken } = (await hostVerRes.json()) as { hostWriteToken: string };

      const hostSecWithPasskey = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-proxybro-host-write-token': hostWriteToken
        },
        body: JSON.stringify({
          security: { writePasskeyGraceSeconds: 30 }
        })
      });
      expect(hostSecWithPasskey.status).toBe(200);

      // 12. Remote security write CAN succeed via Mutual Passkey (Client Passkey + Loopback Host Passkey)
      const secStartRes = await fetch(`${baseUrl}/api/auth/security-change/start`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken
        },
        body: JSON.stringify({
          action: 'disable_write_passkey',
          patch: { requireWritePasskey: false }
        })
      });
      expect(secStartRes.status).toBe(201);
      const { change } = (await secStartRes.json()) as {
        change: { changeId: string; clientChallenge: string; hostChallenge: string };
      };

      // Remote cannot self-approve host side
      const remoteHostCheat = await fetch(
        `${baseUrl}/api/auth/security-change/${change.changeId}/host-approve`,
        {
          method: 'POST',
          headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': sessionToken },
          body: JSON.stringify({ approve: true, proof: hostKey.signChallenge(change.hostChallenge) })
        }
      );
      expect(remoteHostCheat.status).toBe(403);

      // Remote verifies Client Passkey
      const secClientVer = await fetch(
        `${baseUrl}/api/auth/security-change/${change.changeId}/client-verify`,
        {
          method: 'POST',
          headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': sessionToken },
          body: JSON.stringify({ proof: phoneKey.signChallenge(change.clientChallenge) })
        }
      );
      expect(secClientVer.status).toBe(200);
      expect(((await secClientVer.json()) as { applied: boolean }).applied).toBe(false);

      // Loopback Host verifies Host Passkey -> change applies atomically!
      const secHostApprove = await fetch(
        `${baseUrl}/api/auth/security-change/${change.changeId}/host-approve`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ approve: true, proof: hostKey.signChallenge(change.hostChallenge) })
        }
      );
      expect(secHostApprove.status).toBe(200);
      expect(((await secHostApprove.json()) as { applied: boolean }).applied).toBe(true);

      // Now remote write works because requireWritePasskey was mutually updated to false
      const writeAfterPolicyChange = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.example.com/v1/after-policy',
          action: 'respond',
          status: 200
        })
      });
      expect(writeAfterPolicyChange.status).toBe(201);
    } finally {
      await server.stop();
    }
  });

  it('allows unauthenticated reads on localhost and requires only ONE Host Passkey verification for localhost browser writes', async () => {
    const server = new ProxybroServer({
      ...createDefaultServerConfig(makeTempDir()),
      port: 0
    });
    const { port } = await server.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    const localhostBrowserHeaders = { origin: `http://127.0.0.1:${port}` };
    const hostKey = makeSyntheticPasskeyDevice('localhost-host-cred-1');

    try {
      // 1. Localhost reads require ZERO auth (no key, no session, no passkey)
      const healthRes = await fetch(`${baseUrl}/api/health`, { headers: localhostBrowserHeaders });
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { authorized: boolean; isLoopback: boolean };
      expect(healthJson.isLoopback).toBe(true);
      expect(healthJson.authorized).toBe(true);

      const recordsRes = await fetch(`${baseUrl}/api/records`, { headers: localhostBrowserHeaders });
      expect(recordsRes.status).toBe(200);

      // 2. First localhost browser write requires ONE Host Passkey verification
      const firstBlocked = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.local.test/one',
          action: 'respond',
          status: 200
        })
      });
      expect(firstBlocked.status).toBe(403);
      expect(((await firstBlocked.json()) as { error: string }).error).toBe('HOST_PASSKEY_REQUIRED');

      // 3. Complete Host Passkey challenge ONCE
      const ch1 = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'localhost_write' })
      });
      const { challengeId, challenge } = (await ch1.json()) as { challengeId: string; challenge: string };
      const ver1 = await fetch(`${baseUrl}/api/auth/host-verify`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId, proof: hostKey.signChallenge(challenge) })
      });
      expect(ver1.status).toBe(200);
      const { hostWriteToken } = (await ver1.json()) as { hostWriteToken: string };
      expect(hostWriteToken).toBeTruthy();

      // Next challenge returns pinnedCredentialId & pinnedPublicKeySpki so reload only needs 1 assertion prompt
      const ch2 = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'check_pin' })
      });
      const ch2Json = (await ch2.json()) as { pinnedCredentialId?: string; pinnedPublicKeySpki?: string };
      expect(ch2Json.pinnedCredentialId).toBe(hostKey.credentialId);
      expect(ch2Json.pinnedPublicKeySpki).toBe(hostKey.publicKeySpki);

      // 4. First AND second localhost writes BOTH succeed with the single hostWriteToken (no repeated prompt!)
      const write1 = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...localhostBrowserHeaders,
          'content-type': 'application/json',
          'x-proxybro-host-write-token': hostWriteToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.local.test/one',
          action: 'respond',
          status: 200
        })
      });
      expect(write1.status).toBe(201);

      const write2 = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: {
          ...localhostBrowserHeaders,
          'content-type': 'application/json',
          'x-proxybro-host-write-token': hostWriteToken
        },
        body: JSON.stringify({ activeNetworkProfileId: 'slow-3g' })
      });
      expect(write2.status).toBe(200);
    } finally {
      await server.stop();
    }
  });
});
