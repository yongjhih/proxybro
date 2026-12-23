import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@proxybro/core';
import { MESSAGES } from '../src/i18n/messages.js';
import { createWebHostBridge, resolveDefaultHostBridge } from '../src/host-bridge.js';

describe('@proxybro/ui i18n completeness & HostBridge', () => {
  it('provides complete, non-empty translations for zh-TW, en, ja, and ko', () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    for (const locale of SUPPORTED_LOCALES) {
      const dict = MESSAGES[locale];
      expect(Object.keys(dict).sort()).toEqual(enKeys);
      for (const [k, v] of Object.entries(dict)) {
        expect(v.trim().length, `Empty i18n string for ${locale}.${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('defaults to web HostBridge when no native mobile bridge is injected', () => {
    const bridge = resolveDefaultHostBridge();
    expect(bridge.platform).toBe('web');
    expect(typeof bridge.openExternalUrl).toBe('function');
    expect(typeof bridge.copyText).toBe('function');
    expect(createWebHostBridge().platform).toBe('web');
  });
});
