/**
 * Host environment bridge allowing `@proxybro/ui` to run unchanged inside:
 * - Local Web App (`http://localhost:8888/`)
 * - Hosted GitHub Pages (`https://yongjhih.github.io/proxybro/app/`)
 * - Desktop wrappers (macOS `.app` / Tauri / Electron)
 * - On-device Mobile Server WebView shells (Android `WebView` / iOS `WKWebView`)
 *
 * Mobile shells inject `window.__PROXYBRO_HOST_BRIDGE__` to expose native OS
 * capabilities (VPN toggle, Android Per-App filter, OS CA profile installer)
 * while keeping the UI 100% single-codebase.
 */
export type HostPlatform = 'web' | 'desktop' | 'android' | 'ios';

export interface MobileVpnStatus {
  readonly active: boolean;
  readonly allowedApps?: readonly string[];
}

export interface HostBridge {
  readonly platform: HostPlatform;
  openExternalUrl(url: string): void;
  copyText(text: string): Promise<void>;
  /** Optional mobile native VPN status & controls (Android VpnService / iOS NEPacketTunnelProvider). */
  getVpnStatus?(): Promise<MobileVpnStatus>;
  toggleVpn?(enable: boolean): Promise<MobileVpnStatus>;
  pickTargetApps?(): Promise<readonly string[]>;
  installRootCaProfile?(caUrl: string): Promise<void>;
}

declare global {
  interface Window {
    __PROXYBRO_HOST_BRIDGE__?: HostBridge;
  }
}

export function createWebHostBridge(): HostBridge {
  return {
    platform: 'web',
    openExternalUrl(url: string) {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    async copyText(text: string) {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    }
  };
}

export function resolveDefaultHostBridge(): HostBridge {
  if (typeof window !== 'undefined' && window.__PROXYBRO_HOST_BRIDGE__) {
    return window.__PROXYBRO_HOST_BRIDGE__;
  }
  return createWebHostBridge();
}
