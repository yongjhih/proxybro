import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@proxybro/core';
import { MESSAGES } from '../src/i18n/messages.js';

describe('@proxybro/web i18n completeness', () => {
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
});
