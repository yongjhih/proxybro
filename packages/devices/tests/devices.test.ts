import { describe, expect, it } from 'vitest';
import { DeviceRegistry } from '../src/index.js';

describe('@proxybro/devices DeviceRegistry', () => {
  it('tracks LAN clients with optional pending approval and aliases', () => {
    const registry = new DeviceRegistry();
    const pending = registry.recordLanClient('192.168.1.42', true);
    expect(pending.approval).toBe('pending');
    expect(pending.client.id).toBe('lan:192.168.1.42');

    const approved = registry.setApproval('lan:192.168.1.42', 'approved', 'QA Pixel');
    expect(approved?.approval).toBe('approved');
    expect(approved?.client.label).toBe('QA Pixel (192.168.1.42)');
    expect(registry.getByIp('192.168.1.42')?.alias).toBe('QA Pixel');
  });
});
