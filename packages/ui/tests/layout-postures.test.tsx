// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { detectLayoutPosture } from '../src/hooks/use-layout-posture';
import { loadUiPreferences } from '../src/lib/ui-prefs';

function mockViewport(opts: {
  width: number;
  height: number;
  horizontalSegments?: boolean;
  verticalSegments?: boolean;
  foldedPosture?: boolean;
  segments?: readonly { left: number; top: number; width: number; height: number }[];
}) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: opts.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: opts.height });

  Object.defineProperty(window, 'viewport', {
    configurable: true,
    writable: true,
    value: opts.segments ? { segments: opts.segments } : undefined
  });

  Object.defineProperty(navigator, 'devicePosture', {
    configurable: true,
    writable: true,
    value: opts.foldedPosture ? { type: 'folded' } : { type: 'continuous' }
  });

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        (query === '(horizontal-viewport-segments: 2)' && Boolean(opts.horizontalSegments)) ||
        (query === '(vertical-viewport-segments: 2)' && Boolean(opts.verticalSegments)) ||
        (query === '(device-posture: folded)' && Boolean(opts.foldedPosture)) ||
        (query === '(orientation: portrait)' && opts.height > opts.width),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Tablet & Foldable (iPhone Fold / Surface Duo) Layout Postures', () => {
  it('detects all 6 form-factor postures accurately across viewport, segments, and Device Posture API', () => {
    // 1. Closed cover phone
    mockViewport({ width: 390, height: 844 });
    expect(detectLayoutPosture('auto').posture).toBe('phone');

    // 2. Tablet Portrait (iPad Air portrait)
    mockViewport({ width: 820, height: 1180 });
    expect(detectLayoutPosture('auto').posture).toBe('tablet-portrait');

    // 3. Tablet Landscape (iPad / Galaxy Tab landscape)
    mockViewport({ width: 1180, height: 820 });
    expect(detectLayoutPosture('auto').posture).toBe('tablet-landscape');

    // 4. Desktop
    mockViewport({ width: 1440, height: 900 });
    expect(detectLayoutPosture('auto').posture).toBe('desktop');

    // 5. Foldable Book Posture via horizontal-viewport-segments: 2
    mockViewport({ width: 1114, height: 720, horizontalSegments: true });
    expect(detectLayoutPosture('auto').posture).toBe('fold-book');

    // 6. Foldable Book Posture via window.viewport.segments side-by-side
    mockViewport({
      width: 1114,
      height: 720,
      segments: [
        { left: 0, top: 0, width: 540, height: 720 },
        { left: 574, top: 0, width: 540, height: 720 }
      ]
    });
    const bookSeg = detectLayoutPosture('auto');
    expect(bookSeg.posture).toBe('fold-book');
    expect(bookSeg.segmentsCount).toBe(2);

    // 7. Foldable Tabletop / Tent Posture via vertical-viewport-segments: 2
    mockViewport({ width: 720, height: 1114, verticalSegments: true });
    expect(detectLayoutPosture('auto').posture).toBe('fold-tabletop');

    // 8. Foldable Tabletop Posture via Device Posture API (folded + portrait)
    mockViewport({ width: 720, height: 1080, foldedPosture: true });
    expect(detectLayoutPosture('auto').posture).toBe('fold-tabletop');

    // 9. Foldable Book Posture via Device Posture API (folded + landscape)
    mockViewport({ width: 1080, height: 720, foldedPosture: true });
    expect(detectLayoutPosture('auto').posture).toBe('fold-book');
  });

  it('adapts Tablet Portrait to full-width top/bottom split with slide-over sidebar drawer and backdrop', () => {
    mockViewport({ width: 820, height: 1180 });
    render(<App />);

    const workspace = screen.getByTestId('workspace-root');
    expect(workspace.getAttribute('data-layout-posture')).toBe('tablet-portrait');
    expect(workspace.getAttribute('data-inspector-position')).toBe('bottom');
    expect(screen.getByTestId('posture-cycle-btn')).toBeTruthy();

    // Open and dismiss slide-over sidebar drawer via backdrop
    const sidebar = screen.getByTestId('workspace-sidebar');
    expect(sidebar.getAttribute('data-drawer-open')).toBe('false');
    fireEvent.click(screen.getByTestId('tablet-sidebar-toggle-btn'));
    expect(sidebar.getAttribute('data-drawer-open')).toBe('true');

    const backdrop = screen.getByTestId('tablet-sidebar-backdrop');
    fireEvent.click(backdrop);
    expect(sidebar.getAttribute('data-drawer-open')).toBe('false');
  });

  it('renders Foldable Book (L|R) and Tabletop (T/B) postures with direct grid host, hinge spacer, and no bottom phone nav', () => {
    mockViewport({ width: 1114, height: 720, horizontalSegments: true });
    render(<App />);

    const workspace = screen.getByTestId('workspace-root');
    const mainSplit = screen.getByTestId('workspace-main-split');
    expect(workspace.getAttribute('data-layout-posture')).toBe('fold-book');
    expect(mainSplit.getAttribute('data-layout-posture')).toBe('fold-book');
    expect(screen.getByTestId('fold-hinge-spacer')).toBeTruthy();
    // Bottom phone nav should NOT be active in dual-screen mode
    expect(screen.getByTestId('mobile-bottom-nav').className).not.toContain('max-md:grid');

    // Rotate/fold into Tabletop (T/B) posture dynamically
    mockViewport({ width: 720, height: 1114, verticalSegments: true });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(workspace.getAttribute('data-layout-posture')).toBe('fold-tabletop');
    expect(mainSplit.getAttribute('data-layout-posture')).toBe('fold-tabletop');
  });

  it('allows manually switching and persisting Book / Tabletop / Tablet Split posture from Appearance settings and toolbar pill', () => {
    mockViewport({ width: 1180, height: 820 });
    render(<App />);

    const workspace = screen.getByTestId('workspace-root');
    expect(workspace.getAttribute('data-layout-posture')).toBe('tablet-landscape');

    // Cycle via quick posture pill: auto -> book -> tabletop -> tablet-split -> auto
    const cycleBtn = screen.getByTestId('posture-cycle-btn');
    fireEvent.click(cycleBtn);
    expect(workspace.getAttribute('data-layout-posture')).toBe('fold-book');
    expect(loadUiPreferences().foldLayoutMode).toBe('book');

    fireEvent.click(cycleBtn);
    expect(workspace.getAttribute('data-layout-posture')).toBe('fold-tabletop');
    expect(loadUiPreferences().foldLayoutMode).toBe('tabletop');

    // Also switch from Settings -> Appearance tab
    fireEvent.click(screen.getByTestId('topbar-settings-btn'));
    fireEvent.click(screen.getByRole('tab', { name: /Appearance|外觀/i }));
    expect(screen.getByTestId('settings-detected-posture')).toBeTruthy();

    fireEvent.click(screen.getByTestId('fold-layout-mode-tablet-split'));
    expect(workspace.getAttribute('data-layout-posture')).toBe('tablet-landscape');
    expect(loadUiPreferences().foldLayoutMode).toBe('tablet-split');

    fireEvent.click(screen.getByTestId('fold-layout-mode-auto'));
    expect(loadUiPreferences().foldLayoutMode).toBe('auto');
  });
});
