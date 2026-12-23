// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SAMPLE_HEADERS,
  SAMPLE_MOCKS,
  SAMPLE_RECORDS,
  discoverLoopbackProxyUrl,
  getLoopbackFallbackUrls,
  isIpLiteralHost,
  isLoopbackProxyUrl,
  sanitizeProxyUrl
} from '../src/index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('@proxybro/client connection, webauthn, and sample helpers', () => {
  it('sanitizes proxy URLs strictly to http/https origins', () => {
    expect(sanitizeProxyUrl('http://127.0.0.1:8888/extra?x=1')).toBe('http://127.0.0.1:8888');
    expect(sanitizeProxyUrl('https://proxy.example.com:9443/app')).toBe('https://proxy.example.com:9443');
    expect(sanitizeProxyUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeProxyUrl('not-a-url')).toBeUndefined();
    expect(sanitizeProxyUrl(undefined)).toBeUndefined();
  });

  it('detects loopback origins and generates consecutive port-hopping candidates', () => {
    expect(isLoopbackProxyUrl('http://127.0.0.1:8888')).toBe(true);
    expect(isLoopbackProxyUrl('http://localhost:8888')).toBe(true);
    expect(isLoopbackProxyUrl('http://[::1]:8888')).toBe(true);
    expect(isLoopbackProxyUrl('http://192.168.1.10:8888')).toBe(false);

    expect(getLoopbackFallbackUrls('http://127.0.0.1:8888', 4)).toEqual([
      'http://127.0.0.1:8889',
      'http://127.0.0.1:8890',
      'http://127.0.0.1:8891'
    ]);
    expect(getLoopbackFallbackUrls('http://192.168.1.10:8888', 4)).toEqual([]);
  });

  it('discovers an auto-hopped loopback proxy port via /api/health', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:8890/api/health') {
        return new Response(JSON.stringify({ ok: true, port: 8890, recordCount: 2 }), { status: 200 });
      }
      throw new Error('ECONNREFUSED');
    });

    const found = await discoverLoopbackProxyUrl('http://127.0.0.1:8888', { range: 5, timeoutMs: 200 });
    expect(found).toBe('http://127.0.0.1:8890');
  });

  it('detects IP literal hostnames for WebAuthn RP ID guard', () => {
    expect(isIpLiteralHost('127.0.0.1')).toBe(true);
    expect(isIpLiteralHost('::1')).toBe(true);
    expect(isIpLiteralHost('localhost')).toBe(false);
    expect(isIpLiteralHost('yongjhih.github.io')).toBe(false);
  });

  it('exports synthetic offline browse-mode fixtures cleanly', () => {
    expect(SAMPLE_RECORDS.length).toBeGreaterThan(0);
    expect(SAMPLE_MOCKS.length).toBeGreaterThan(0);
    expect(SAMPLE_HEADERS.length).toBeGreaterThan(0);
  });
});
