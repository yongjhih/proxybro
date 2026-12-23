import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function normalizeIp(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/^::ffff:/i, '').replace(/^\[|\]$/g, '').toLowerCase();
}

function parseHexMappedIpv4(raw: string): string | null {
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(raw.trim().replace(/^\[|\]$/g, ''));
  if (!m) return null;
  const hi = parseInt(m[1]!, 16);
  const lo = parseInt(m[2]!, 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isLoopbackIp(raw?: string): boolean {
  if (!raw) return false;
  const mapped = parseHexMappedIpv4(raw);
  const ip = mapped ?? normalizeIp(raw);
  if (!ip) return false;
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip === '127.0.0.1' || ip.startsWith('127.')) return true;
  return false;
}

export function isHostLocalIp(raw?: string): boolean {
  if (!raw) return false;
  const mapped = parseHexMappedIpv4(raw);
  const ip = mapped ?? normalizeIp(raw);
  if (!ip) return false;
  if (isLoopbackIp(ip)) return true;
  if (ip === '0.0.0.0' || ip.startsWith('0.') || ip === '::') return true;
  if (ip.startsWith('169.254.') || ip.startsWith('fe80:')) return true;
  return false;
}

/**
 * Checks whether a remote (non-loopback) client is attempting to reach
 * a host-local service (localhost, 127.x, ::1, hex-mapped IPv6 loopback,
 * link-local, or DNS resolving to them). Fails CLOSED on DNS error.
 */
export async function isBlockedRemoteTarget(clientIp: string | undefined, targetHost: string): Promise<boolean> {
  if (isLoopbackIp(clientIp)) {
    return false;
  }

  const trimmed = targetHost.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!trimmed || trimmed === 'localhost' || trimmed.endsWith('.localhost')) {
    return true;
  }
  const mapped = parseHexMappedIpv4(trimmed);
  if (mapped) {
    return isHostLocalIp(mapped);
  }
  if (isIP(trimmed)) {
    return isHostLocalIp(trimmed);
  }
  try {
    const resolved = await lookup(trimmed, { all: true });
    if (resolved.length === 0) return true;
    return resolved.some((entry) => isHostLocalIp(entry.address));
  } catch {
    // Fail closed so unresolvable/poisoned names cannot bypass host isolation
    return true;
  }
}
