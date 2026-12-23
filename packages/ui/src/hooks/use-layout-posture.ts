import { useEffect, useState } from 'react';
import type { FoldLayoutMode } from '../lib/ui-prefs';

/**
 * Resolved physical / adaptive layout posture across all form factors:
 * - `phone`: Narrow single-screen phone or folded foldable cover screen (< 768px)
 * - `tablet-portrait`: Portrait tablet or tall unfolded foldable (768px–1023px, height > width)
 * - `tablet-landscape`: Landscape tablet / square-wide unfolded foldable (768px–1279px)
 * - `fold-book`: Dual-screen / foldable Book posture (left|hinge|right — Surface Duo, iPhone Fold, Galaxy Z Fold)
 * - `fold-tabletop`: Dual-screen / foldable Tabletop / Tent / Laptop posture (top/hinge/bottom)
 * - `desktop`: Wide desktop monitor (>= 1280px, continuous single screen)
 */
export type LayoutPosture =
  | 'phone'
  | 'tablet-portrait'
  | 'tablet-landscape'
  | 'fold-book'
  | 'fold-tabletop'
  | 'desktop';

interface ViewportSegmentRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface ViewportSegmentsApi {
  readonly segments?: readonly ViewportSegmentRect[];
}

interface DevicePostureApi {
  readonly type?: 'continuous' | 'folded';
  addEventListener?: (event: 'change', listener: () => void) => void;
  removeEventListener?: (event: 'change', listener: () => void) => void;
}

export interface LayoutPostureState {
  readonly posture: LayoutPosture;
  readonly isFolded: boolean;
  readonly isDualScreen: boolean;
  readonly segmentsCount: number;
  readonly isTablet: boolean;
  readonly isPhone: boolean;
}

function safeMatchMedia(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

export function detectLayoutPosture(override: FoldLayoutMode = 'auto'): LayoutPostureState {
  if (typeof window === 'undefined') {
    return {
      posture: 'desktop',
      isFolded: false,
      isDualScreen: false,
      segmentsCount: 1,
      isTablet: false,
      isPhone: false
    };
  }

  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 800;
  const isPortrait = height > width;

  // 1. Inspect W3C Visual Viewport Segments API & CSS viewport-segments media queries
  const vp = (window as unknown as { viewport?: ViewportSegmentsApi }).viewport;
  const segments = Array.isArray(vp?.segments) ? vp.segments : undefined;
  const segmentsCount = segments && segments.length > 0 ? segments.length : 1;

  let hasHorizontalSegments = safeMatchMedia('(horizontal-viewport-segments: 2)');
  let hasVerticalSegments = safeMatchMedia('(vertical-viewport-segments: 2)');

  if (segments && segments.length >= 2) {
    const s0 = segments[0];
    const s1 = segments[1];
    if (s0 && s1) {
      if (Math.abs(s1.left - s0.left) > Math.abs(s1.top - s0.top)) {
        hasHorizontalSegments = true;
      } else {
        hasVerticalSegments = true;
      }
    }
  }

  // 2. Inspect W3C Device Posture API (folded = half-open / book / tabletop)
  const navPosture = (navigator as unknown as { devicePosture?: DevicePostureApi }).devicePosture;
  const isDeviceFolded =
    navPosture?.type === 'folded' || safeMatchMedia('(device-posture: folded)');

  // 3. Honor explicit user layout override (especially useful on iOS/browsers without viewport-segments)
  if (override === 'book') {
    return {
      posture: 'fold-book',
      isFolded: true,
      isDualScreen: true,
      segmentsCount: Math.max(2, segmentsCount),
      isTablet: false,
      isPhone: false
    };
  }
  if (override === 'tabletop') {
    return {
      posture: 'fold-tabletop',
      isFolded: true,
      isDualScreen: true,
      segmentsCount: Math.max(2, segmentsCount),
      isTablet: false,
      isPhone: false
    };
  }
  if (override === 'tablet-split') {
    const posture: LayoutPosture = isPortrait ? 'tablet-portrait' : 'tablet-landscape';
    return {
      posture,
      isFolded: false,
      isDualScreen: false,
      segmentsCount: 1,
      isTablet: true,
      isPhone: false
    };
  }

  // 4. Automatic posture resolution
  if (hasHorizontalSegments || (isDeviceFolded && !isPortrait)) {
    return {
      posture: 'fold-book',
      isFolded: true,
      isDualScreen: true,
      segmentsCount: Math.max(2, segmentsCount),
      isTablet: false,
      isPhone: false
    };
  }

  if (hasVerticalSegments || (isDeviceFolded && isPortrait)) {
    return {
      posture: 'fold-tabletop',
      isFolded: true,
      isDualScreen: true,
      segmentsCount: Math.max(2, segmentsCount),
      isTablet: false,
      isPhone: false
    };
  }

  if (width < 768) {
    return {
      posture: 'phone',
      isFolded: false,
      isDualScreen: false,
      segmentsCount: 1,
      isTablet: false,
      isPhone: true
    };
  }

  if (width < 1024) {
    return {
      posture: isPortrait ? 'tablet-portrait' : 'tablet-landscape',
      isFolded: false,
      isDualScreen: false,
      segmentsCount: 1,
      isTablet: true,
      isPhone: false
    };
  }

  if (width < 1280) {
    return {
      posture: 'tablet-landscape',
      isFolded: false,
      isDualScreen: false,
      segmentsCount: 1,
      isTablet: true,
      isPhone: false
    };
  }

  return {
    posture: 'desktop',
    isFolded: false,
    isDualScreen: false,
    segmentsCount: 1,
    isTablet: false,
    isPhone: false
  };
}

export function useLayoutPosture(override: FoldLayoutMode = 'auto'): LayoutPostureState {
  const [state, setState] = useState<LayoutPostureState>(() => detectLayoutPosture(override));

  useEffect(() => {
    const update = () => {
      const next = detectLayoutPosture(override);
      setState((prev) =>
        prev.posture === next.posture &&
        prev.isFolded === next.isFolded &&
        prev.segmentsCount === next.segmentsCount
          ? prev
          : next
      );
    };

    update();
    if (typeof window === 'undefined') return;

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);

    const mediaQueries = [
      '(horizontal-viewport-segments: 2)',
      '(vertical-viewport-segments: 2)',
      '(device-posture: folded)',
      '(orientation: portrait)'
    ];
    const mqls: MediaQueryList[] = [];
    for (const q of mediaQueries) {
      if (typeof window.matchMedia === 'function') {
        try {
          const mql = window.matchMedia(q);
          mql.addEventListener?.('change', update);
          mqls.push(mql);
        } catch {
          // Ignore unsupported media queries on older engines
        }
      }
    }

    const navPosture = (navigator as unknown as { devicePosture?: DevicePostureApi }).devicePosture;
    navPosture?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      for (const mql of mqls) {
        mql.removeEventListener?.('change', update);
      }
      navPosture?.removeEventListener?.('change', update);
    };
  }, [override]);

  return state;
}
