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

      // 6. Remote phone can READ and perform normal writes with x-proxybro-session (default: only security writes require Passkey)
      const readOk = await fetch(`${baseUrl}/api/records`, {
        headers: { ...remoteHeaders, 'x-proxybro-session': sessionToken }
      });
      expect(readOk.status).toBe(200);

      const normalRemoteWriteOk = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: {
          ...remoteHeaders,
          'content-type': 'application/json',
          'x-proxybro-session': sessionToken
        },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.example.com/v1/default-ok',
          action: 'respond',
          status: 200,
          body: '{"ok":true}'
        })
      });
      expect(normalRemoteWriteOk.status).toBe(201);

      // 7. When strict `requireWritePasskey` is enabled via Host Passkey security write, remote writes require fresh Client Passkey
      const enableStrictCh = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'enable_strict_write_passkey' })
      });
      const { challengeId: strictChId, challenge: strictCh } = (await enableStrictCh.json()) as {
        challengeId: string;
        challenge: string;
      };
      const strictVer = await fetch(`${baseUrl}/api/auth/host-verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: strictChId, proof: hostKey.signChallenge(strictCh) })
      });
      const { hostWriteToken: strictHostToken } = (await strictVer.json()) as { hostWriteToken: string };
      const strictEnableRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-proxybro-host-write-token': strictHostToken },
        body: JSON.stringify({ security: { requireWritePasskey: true } })
      });
      expect(strictEnableRes.status).toBe(200);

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

  it('allows unauthenticated reads and normal writes on localhost, requiring Host Passkey only for security writes by default', async () => {
    const server = new ProxybroServer({
      ...createDefaultServerConfig(makeTempDir()),
      port: 0
    });
    const { port } = await server.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    const localhostBrowserHeaders = { origin: `http://localhost:${port}` };
    const hostKey = makeSyntheticPasskeyDevice('localhost-host-cred-1');

    try {
      // 1. Localhost reads & normal debugging writes require ZERO auth by default
      const healthRes = await fetch(`${baseUrl}/api/health`, { headers: localhostBrowserHeaders });
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { authorized: boolean; isLoopback: boolean };
      expect(healthJson.isLoopback).toBe(true);
      expect(healthJson.authorized).toBe(true);

      const normalMockWrite = await fetch(`${baseUrl}/api/mocks`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          method: 'GET',
          urlPattern: 'https://api.local.test/one',
          action: 'respond',
          status: 200
        })
      });
      expect(normalMockWrite.status).toBe(201);

      const normalSlowWrite = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ activeNetworkProfileId: 'slow-3g' })
      });
      expect(normalSlowWrite.status).toBe(200);

      // 2. Localhost SECURITY management write requires Host Passkey verification
      const secBlocked = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ security: { sessionTtlMinutes: 90 } })
      });
      expect(secBlocked.status).toBe(403);
      expect(((await secBlocked.json()) as { error: string }).error).toBe('HOST_PASSKEY_REQUIRED');

      // 3. Complete Host Passkey challenge ONCE -> subsequent security writes reuse session token
      const ch1 = await fetch(`${baseUrl}/api/auth/host-challenge`, {
        method: 'POST',
        headers: { ...localhostBrowserHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'update_security_policy' })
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

      // 4. First AND second localhost security writes BOTH succeed with the single hostWriteToken
      const sec1 = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: {
          ...localhostBrowserHeaders,
          'content-type': 'application/json',
          'x-proxybro-host-write-token': hostWriteToken
        },
        body: JSON.stringify({ security: { sessionTtlMinutes: 90 } })
      });
      expect(sec1.status).toBe(200);

      const sec2 = await fetch(`${baseUrl}/api/settings`, {
        method: 'PATCH',
        headers: {
          ...localhostBrowserHeaders,
          'content-type': 'application/json',
          'x-proxybro-host-write-token': hostWriteToken
        },
        body: JSON.stringify({ security: { sessionTtlMinutes: 120 } })
      });
      expect(sec2.status).toBe(200);
    } finally {
      await server.stop();
    }
  });

  it('persists registered remote devices across server restarts so reconnect needs only Client Passkey and normal writes need none', async () => {
    const dataDir = makeTempDir();
    const remoteHeaders = { origin: 'https://phone.remote.test' };
    const hostKey = makeSyntheticPasskeyDevice('persist-host-cred');
    const phoneKey = makeSyntheticPasskeyDevice('persist-phone-cred');
    const rogueKey = makeSyntheticPasskeyDevice('unregistered-rogue-cred');

    // Phase 1: First-time mutual registration
    const server1 = new ProxybroServer({ ...createDefaultServerConfig(dataDir), port: 0 });
    const { port: port1 } = await server1.start();
    const base1 = `http://127.0.0.1:${port1}`;
    let oldSessionToken = '';
    try {
      const startRes = await fetch(`${base1}/api/auth/pair/start`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ clientLabel: 'QA iPhone 16' })
      });
      const { pairing, pollSecret } = (await startRes.json()) as {
        pairing: { pairId: string; hostChallenge: string; clientChallenge: string };
        pollSecret: string;
      };
      await fetch(`${base1}/api/auth/pair/${pairing.pairId}/client-verify`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-pair-secret': pollSecret },
        body: JSON.stringify({ proof: phoneKey.signChallenge(pairing.clientChallenge) })
      });
      await fetch(`${base1}/api/auth/pair/${pairing.pairId}/host-approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approve: true, proof: hostKey.signChallenge(pairing.hostChallenge) })
      });
      const statusRes = await fetch(`${base1}/api/auth/pair/${pairing.pairId}/status`, {
        headers: { ...remoteHeaders, 'x-proxybro-pair-secret': pollSecret }
      });
      oldSessionToken = ((await statusRes.json()) as { sessionToken: string }).sessionToken;
      expect(oldSessionToken).toBeTruthy();
    } finally {
      await server1.stop();
    }

    // Phase 2: Server restarts on same dataDir -> old session expired, registered phone reconnects with Client Passkey ONLY!
    const server2 = new ProxybroServer({ ...createDefaultServerConfig(dataDir), port: 0 });
    const { port: port2 } = await server2.start();
    const base2 = `http://127.0.0.1:${port2}`;
    try {
      const health = (await (await fetch(`${base2}/api/health`, { headers: remoteHeaders })).json()) as {
        authorized: boolean;
        hasRegisteredDevices: boolean;
      };
      expect(health.authorized).toBe(false);
      expect(health.hasRegisteredDevices).toBe(true);

      // Old session token is no longer valid after restart
      const oldRead = await fetch(`${base2}/api/records`, {
        headers: { ...remoteHeaders, 'x-proxybro-session': oldSessionToken }
      });
      expect(oldRead.status).toBe(401);

      // Unregistered rogue device CANNOT reconnect
      const chRogue = (await (
        await fetch(`${base2}/api/auth/reconnect/start`, { method: 'POST', headers: remoteHeaders })
      ).json()) as { challengeId: string; challenge: string };
      const rogueVer = await fetch(`${base2}/api/auth/reconnect/verify`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: chRogue.challengeId, proof: rogueKey.signChallenge(chRogue.challenge) })
      });
      expect(rogueVer.status).toBe(403);

      // Registered phone reconnects with ONLY its Client Passkey (zero host approval needed!)
      const chPhone = (await (
        await fetch(`${base2}/api/auth/reconnect/start`, { method: 'POST', headers: remoteHeaders })
      ).json()) as { challengeId: string; challenge: string };
      const phoneVer = await fetch(`${base2}/api/auth/reconnect/verify`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: chPhone.challengeId, proof: phoneKey.signChallenge(chPhone.challenge) })
      });
      expect(phoneVer.status).toBe(200);
      const { sessionToken: freshSession } = (await phoneVer.json()) as { sessionToken: string };
      expect(freshSession).toBeTruthy();

      // Normal debugging write succeeds immediately with ZERO extra Passkey prompt
      const normalWrite = await fetch(`${base2}/api/mocks`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': freshSession },
        body: JSON.stringify({ method: 'GET', urlPattern: 'https://api.reconnect.test/ok', action: 'respond', status: 200 })
      });
      expect(normalWrite.status).toBe(201);

      // Security-management write STILL requires Passkey flow
      const secWrite = await fetch(`${base2}/api/settings`, {
        method: 'PATCH',
        headers: { ...remoteHeaders, 'content-type': 'application/json', 'x-proxybro-session': freshSession },
        body: JSON.stringify({ security: { sessionTtlMinutes: 15 } })
      });
      expect(secWrite.status).toBe(403);
      expect(((await secWrite.json()) as { error: string }).error).toBe('MUTUAL_PASSKEY_SECURITY_CHANGE_REQUIRED');

      // Loopback host revoking registered device blocks future reconnects permanently
      const regList = (await (await fetch(`${base2}/api/auth/registered-devices`)).json()) as {
        devices: { id: string }[];
      };
      expect(regList.devices).toHaveLength(1);
      const hCh = (await (
        await fetch(`${base2}/api/auth/host-challenge`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'revoke_device' })
        })
      ).json()) as { challengeId: string; challenge: string };
      const hVer = (await (
        await fetch(`${base2}/api/auth/host-verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ challengeId: hCh.challengeId, proof: hostKey.signChallenge(hCh.challenge) })
        })
      ).json()) as { hostWriteToken: string };
      const delRes = await fetch(`${base2}/api/auth/registered-devices/${regList.devices[0]!.id}`, {
        method: 'DELETE',
        headers: { 'x-proxybro-host-write-token': hVer.hostWriteToken }
      });
      expect(delRes.status).toBe(200);

      // Revoked device can no longer reconnect
      const chAfterRevoke = (await (
        await fetch(`${base2}/api/auth/reconnect/start`, { method: 'POST', headers: remoteHeaders })
      ).json()) as { challengeId: string; challenge: string };
      const verAfterRevoke = await fetch(`${base2}/api/auth/reconnect/verify`, {
        method: 'POST',
        headers: { ...remoteHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          challengeId: chAfterRevoke.challengeId,
          proof: phoneKey.signChallenge(chAfterRevoke.challenge)
        })
      });
      expect(verAfterRevoke.status).toBe(403);
    } finally {
      await server2.stop();
    }
  });
});
