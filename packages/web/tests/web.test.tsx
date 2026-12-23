// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProxybroApp, createWebHostBridge } from '@proxybro/ui';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('@proxybro/web thin shell integration', () => {
  it('mounts ProxybroApp from @proxybro/ui with a Web HostBridge', () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });

    render(<ProxybroApp hostBridge={createWebHostBridge()} />);
    expect(screen.getByTestId('connection-status-btn')).toBeTruthy();
  });
});
