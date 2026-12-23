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
- **Native macOS App Wrapper & OCI Container Image**
  - Lightweight macOS menu-bar shell wrapping the single Node process (`:8888`), plus multi-arch container image for CI/headless deployments.
