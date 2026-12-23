import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function normalizeIp(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/^::ffff:/, '').replace(/^\[|\]$/g, '').toLowerCase();
}

export function isLoopbackIp(raw?: string): boolean {
  const ip = normalizeIp(raw);
  if (!ip) return false;
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip === '127.0.0.1' || ip.startsWith('127.')) return true;
  return false;
}

export function isHostLocalIp(raw?: string): boolean {
  const ip = normalizeIp(raw);
  if (!ip) return false;
  if (isLoopbackIp(ip)) return true;
  if (ip === '0.0.0.0' || ip === '::') return true;
  if (ip.startsWith('169.254.') || ip.startsWith('fe80:')) return true;
  return false;
}

/**
 * Checks whether a remote (non-loopback) client is attempting to reach
 * a host-local service (localhost, 127.x, ::1, link-local, or DNS resolving to them).
 */
export async function isBlockedRemoteTarget(clientIp: string | undefined, targetHost: string): Promise<boolean> {
  if (isLoopbackIp(clientIp)) {
    return false;
  }

  const host = normalizeIp(targetHost);
  if (!host || host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }
  if (isIP(host)) {
    return isHostLocalIp(host);
  }
  try {
    const resolved = await lookup(host, { all: true });
    return resolved.some((entry) => isHostLocalIp(entry.address));
  } catch {
    return false;
  }
}
