import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ClientRef } from '@proxybro/core';

const execFileAsync = promisify(execFile);

export type DeviceApprovalStatus = 'approved' | 'pending' | 'revoked';

export interface ConnectedDevice {
  readonly id: string;
  readonly transport: 'usb-adb' | 'lan';
  readonly ip?: string;
  readonly client: ClientRef;
  readonly approval: DeviceApprovalStatus;
  readonly alias?: string;
  readonly lastSeenAt: number;
}

export interface AdbReverseOptions {
  readonly devicePort: number;
  readonly hostPort: number;
}

export interface AdbReverseResult {
  readonly ok: boolean;
  readonly command: string;
  readonly output: string;
}

export class DeviceRegistry {
  private readonly devices = new Map<string, ConnectedDevice>();

  constructor(initial: readonly ConnectedDevice[] = []) {
    for (const dev of initial) {
      this.devices.set(dev.id, dev);
    }
  }

  list(): readonly ConnectedDevice[] {
    return [...this.devices.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  getByIp(ip: string): ConnectedDevice | undefined {
    for (const dev of this.devices.values()) {
      if (dev.ip === ip) return dev;
    }
    return undefined;
  }

  recordLanClient(ip: string, requireApproval: boolean): ConnectedDevice {
    const id = `lan:${ip}`;
    const existing = this.devices.get(id);
    const now = Date.now();
    if (existing) {
      const updated: ConnectedDevice = { ...existing, lastSeenAt: now };
      this.devices.set(id, updated);
      return updated;
    }
    const created: ConnectedDevice = {
      id,
      transport: 'lan',
      ip,
      client: { id, kind: 'lan', label: id },
      approval: requireApproval ? 'pending' : 'approved',
      lastSeenAt: now
    };
    this.devices.set(id, created);
    return created;
  }

  setApproval(id: string, approval: DeviceApprovalStatus, alias?: string): ConnectedDevice | null {
    const existing = this.devices.get(id);
    if (!existing) return null;
    const updated: ConnectedDevice = {
      ...existing,
      approval,
      ...(alias !== undefined ? { alias } : {}),
      client: {
        ...existing.client,
        label: alias ? `${alias} (${existing.ip ?? existing.id})` : existing.client.label
      }
    };
    this.devices.set(id, updated);
    return updated;
  }

  async setupAdbReverse(options: AdbReverseOptions): Promise<AdbReverseResult> {
    const args = ['reverse', `tcp:${options.devicePort}`, `tcp:${options.hostPort}`];
    const command = `adb ${args.join(' ')}`;
    try {
      const { stdout, stderr } = await execFileAsync('adb', args, { timeout: 5_000 });
      const now = Date.now();
      this.devices.set('usb:adb', {
        id: 'usb:adb',
        transport: 'usb-adb',
        client: { id: 'usb:adb', kind: 'usb', label: 'usb:adb' },
        approval: 'approved',
        lastSeenAt: now
      });
      return { ok: true, command, output: `${stdout}${stderr}`.trim() || 'OK' };
    } catch (err) {
      return {
        ok: false,
        command,
        output: err instanceof Error ? err.message : String(err)
      };
    }
  }
}
