# proxybro TODO & Explicit Non-Goals (For Now)

Items tracked here are intentionally deferred from the initial core scope per [docs/goals.md](./docs/goals.md).

## Deferred Features

- **Intercept Plugins (User JavaScript on Traffic)**
  - Planned hook points: `onRequest`, `onResponse`, `onStreamMessage`.
  - Security honesty note: Plugins will execute with the local user's OS privileges; proxybro does **not** claim to sandbox hostile plugin code.
- **Multi-Phone Disambiguation over a Single USB Connection**
  - Distinguish multiple Android devices simultaneously forwarding through `adb reverse` (e.g., per-device local port allocation or proxy-auth tagging).
- **HTTP/2 & HTTP/3 Toward Clients**
  - Currently HTTP/1.1 is negotiated toward clients (all modern mobile/web clients fall back cleanly).
- **Native macOS App Wrapper (`.dmg` via GitHub Release) & OCI Container Image**
  - Package a macOS `.app` + signed/notarized `.dmg` wrapping the single Node process (`:8888`) and opening the local App, published automatically via GitHub Release workflow (`v*` tag) once v1 stabilizes. *(Shipped in `v0.1.0` / `v0.1.1`; optional Apple Developer ID notarization hooks ready.)*
  - Multi-arch OCI container image (`ghcr.io/yongjhih/proxybro`) and `scripts/proxybro-docker` wrapper for CI and headless deployments. *(Shipped.)*
- **Split Web App into `@proxybro/client` + `@proxybro/ui` + thin `@proxybro/web` Shell**
  - Move browser connection bootstrap, loopback port hopping, multi-server helpers, WebAuthn/Passkey handshake helpers, and offline browse-mode helpers from `packages/web/src/lib/` into `@proxybro/client` (zero React dependency).
  - Extract reusable React components (`TrafficTable`, `TimelineOverview`, `RecordInspector`, `BodyViewerEditor`, `MockDialog`, `RuleDrawer`, `AiChatPane`, `PasskeyDialogs`), `VimProvider`, Shiki highlighter, 4-language i18n, and an injectable `HostBridge` into a dedicated `@proxybro/ui` package so Web, Desktop, and Android/iOS WebView shells share one UI & client stack.
- **On-Device Mobile Server App (Android & iOS — Local Loopback VPN)**
  - Architecture blueprint captured in [docs/mobile-server.md](./docs/mobile-server.md): shared Rust engine core (`libproxybro_mobile` via UniFFI, `< 20 MB` RAM to fit inside iOS's 50 MB `NEPacketTunnelProvider` limit) + Android `VpnService` (with per-app capture) / iOS `NEPacketTunnelProvider` + reused `@proxybro/ui` + `@proxybro/client` stack and identical `/api/*` & `/mcp` contract.
