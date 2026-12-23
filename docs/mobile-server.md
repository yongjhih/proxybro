# proxybro Mobile Server App — Architecture Blueprint

> **Goal**: Run a full `proxybro` debugging proxy server **directly on an Android or iOS phone** so other apps on the same device route through `proxybro` before reaching the internet — with **zero root / zero jailbreak**, reusing the existing `packages/web` browser App, HTTP API (`/api/*`), SSE stream (`/api/events`), Streamable HTTP MCP (`/mcp`, `/app/mcp`), and Mutual Passkey security model.

---

## 1. Why a Mobile Server App?

Today's desktop `proxybro` captures phone traffic over Wi-Fi proxy settings or USB (`adb reverse`). That fails in three common mobile QA / field-debugging scenarios:

1. **Cellular (4G / 5G) or away from a laptop**: Wi-Fi HTTP proxy settings do not apply on cellular networks.
2. **Apps that ignore the system HTTP proxy** (notably Flutter/Dart apps, games, and raw TCP/TLS SDKs).
3. **Standalone QA devices**: QA engineers want to carry a test phone, capture/mock/throttle traffic directly on-device, and optionally let a colleague's laptop or an AI agent (`mcp add`) inspect the phone over LAN.

---

## 2. System Architecture (On-Device Loopback VPN + Shared Rust Core + Reused Web App)

Instead of routing packets to an external VPN server, the mobile app establishes a **local loopback VPN (`TUN` interface)** inside the phone itself. Packets from target apps enter the TUN device, are reassembled in user-space, pass through the `proxybro` MITM + rule engine, and leave directly to the real upstream server (with `proxybro` itself excluded from the VPN to avoid routing loops).

```mermaid
flowchart TB
  subgraph Phone["Mobile Device (Android / iOS — No Root / No Jailbreak)"]
    APPS["Other Apps on Phone<br/>(Native Apps, Browsers, Flutter)"]
    VPN["OS Local Loopback VPN (TUN)<br/>Android VpnService (per-app filter)<br/>iOS NEPacketTunnelProvider"]

    subgraph Core["Shared Native Engine: libproxybro_mobile (Rust)"]
      STACK["User-Space TCP/IP Stack<br/>(smoltcp / lwIP — L3/L4 → TCP)"]
      MITM["HTTP/1.1 + HTTPS MITM + WS/SSE<br/>(hyper + rustls + rcgen CA)"]
      RULES["Rule Engine & Ring Buffer<br/>(Mocks, forwardTo, Headers, Throttle, Pause)"]
      API["Local HTTP Multiplexer (:8888)<br/>/api/* · /api/events · /mcp · /app/mcp · /ca"]
    end

    WEB["Reused @proxybro/ui + @proxybro/client<br/>(Bundled @proxybro/web in WebView + HostBridge)"]
  end

  UPSTREAM["Real Upstream Servers<br/>(Direct Socket Excluded from VPN)"]
  REMOTE["Optional: Desktop Browser or AI Agent<br/>(mcp add + Mutual Passkey over LAN)"]

  APPS -->|"IP packets"| VPN
  VPN -->|"TUN fd / NEPacketTunnelFlow"| STACK
  STACK --> MITM --> RULES
  RULES -->|"Real upstream (bypass VPN)"| UPSTREAM
  RULES <--> API
  WEB <-->|"127.0.0.1:8888"| API
  REMOTE -.->|"LAN + Passkey / API Key"| API
```

### Key Architectural Principle: Reuse `@proxybro/ui` + `@proxybro/client` Above `:8888`

Yes — both the **UI** and **client** layers should directly reuse the existing Web App stack rather than rewriting Traffic Table, Perfetto Timeline, ReJSON, Vim Mode, Shiki highlighting, Mock editors, AI Chat, and 4-language i18n separately in Kotlin Compose and SwiftUI.

To support **Web (Local / GitHub Pages)**, **Desktop**, and **Mobile WebView (Android / iOS)** cleanly without coupling UI components to browser-only globals, `packages/web` should be split into three clean layers:

```mermaid
flowchart TD
  core["@proxybro/core<br/>(types, filters, ReJSON/Proto decoders, recipes, i18n types)"]
  client["@proxybro/client<br/>(HTTP/SSE client, port hopping, multi-server,<br/>Passkey/WebAuthn session, offline browse store)"]
  ui["@proxybro/ui<br/>(TrafficTable, Timeline, Inspector, BodyEditor,<br/>Vim, Shiki, Mock/Rule/AI panes, 4-lang i18n,<br/>injectable HostBridge)"]
  web["@proxybro/web<br/>(thin Vite app shell: Local :8888 & GH Pages)"]
  mobile["Mobile WebView Shell<br/>(Android WebView / iOS WKWebView + Native HostBridge)"]

  client --> core
  ui --> core
  ui --> client
  web --> ui
  web --> client
  mobile --> ui
  mobile --> client
```

| Layer | Responsibility | Shared Across |
|---|---|---|
| **`@proxybro/client`** | Typed HTTP/SSE SDK (`ProxybroClient`) **plus** connection bootstrap, loopback port hopping, multi-server switcher, Passkey/WebAuthn handshake helpers, and offline sample/browse adapter (zero React dependency) | Web App, Mobile WebView, CLI, E2E runners |
| **`@proxybro/ui`** | Pure React UI kit (`TrafficTable`, `TimelineOverview`, `RecordInspector`, `BodyViewerEditor`, `MockDialog`, `RuleDrawer`, `AiChatPane`, `PasskeyDialogs`, `VimProvider`, Shiki highlighter, 4-language `i18n`, theme tokens) parameterized by an optional `HostBridge` interface | `@proxybro/web`, Mobile WebView app, future Desktop/Electron/Tauri shell |
| **`@proxybro/web`** | Thin Vite entry shell wiring browser `location`/`history` + `HostBridge` (default web implementation) to `@proxybro/ui` and `@proxybro/client` | Local `http://127.0.0.1:8888/`, hosted `docs/app/` |
| **Thin Native Mobile Shell** | Only OS-mandatory pieces: VPN toggle (`VpnService` / `NEPacketTunnelProvider`), Android Per-App picker, OS CA install trigger, foreground notification, and injecting `window.__PROXYBRO_HOST_BRIDGE__` into the WebView | `apps/android` (Kotlin) & `apps/ios` (Swift) |

- **Zero duplicated frontend**: The mobile app bundles the built `@proxybro/ui` + `@proxybro/client` static bundle inside an in-app WebView (or lets users open `http://localhost:8888/` in mobile Safari/Chrome).
- **Native capabilities via `HostBridge`**: When running inside Android/iOS WebView, `@proxybro/ui` detects the injected `HostBridge` to surface native actions (e.g., **Start/Stop VPN**, **Pick Target Apps**, **Install Root CA Profile**, **Share HAR/JSON**), while gracefully hiding them in a regular browser.
- **Exact same wire contract**: The mobile server exposes the identical `/api/*`, `/api/events`, `/ca`, `/mcp`, and `/app/mcp` contract as `@proxybro/server`.
- **Phone as an AI-debuggable host**: A developer's laptop or AI agent (`claude mcp add --transport http phone-proxy http://<phone-ip>:8888/mcp`) can connect to the phone's proxybro server protected by Mutual Passkey authentication.

---

## 3. Why Rust Is the Right Cross-Platform Engine Core

A common question is: *"Why write the mobile proxy core in Rust instead of reusing Node.js, Kotlin, Swift, or Go?"*

### 3.1 How Rust Cross-Compiles Across Every Platform

Rust compiles directly to native machine code via LLVM with **no garbage collector and no heavyweight VM runtime**. One Rust crate (`proxybro-mobile-core`) produces native libraries for every target:

| Target Platform | Compiled Output | Host Bridge |
|---|---|---|
| **iOS** (`aarch64-apple-ios`, simulator) | Static library packaged as `ProxybroCore.xcframework` | Swift via **UniFFI** (auto-generated Swift bindings) |
| **Android** (`aarch64-linux-android`, `armv7`, `x86_64`) | Shared libraries `libproxybro_core.so` per ABI | Kotlin via **UniFFI** (auto-generated JNI bindings) |
| **macOS / Linux / Windows** (optional future desktop unification) | Native binary or N-API native addon | Direct CLI or Node.js N-API |

### 3.2 Why iOS Forces a Native, Non-GC Engine (The 50 MB Jetsam Wall)

On iOS, packet interception MUST run inside an **`NEPacketTunnelProvider` App Extension**, not the main app process. iOS enforces a **hard ~50 MB physical memory limit** on Network Extensions — exceeding it causes the kernel (Jetsam) to immediately kill the tunnel.

| Runtime / Language | Typical Idle + Active Proxy RAM | Viable inside iOS 50 MB `NEPacketTunnelProvider`? | Shared with Android? |
|---|---|---|---|
| **Rust** (`tokio` + `smoltcp` + `hyper` + `rustls`) | **~8–18 MB** (deterministic drop, no GC spike) | **Yes** — comfortable headroom for leaf cert LRU & record ring buffer | **Yes** (single codebase via UniFFI) |
| **Go** (`gomobile` + `gvisor netstack`) | ~20–45 MB (GC heap spikes under burst traffic) | **Risky** — requires aggressive `GOMEMLIMIT` tuning; bursts can trigger Jetsam OOM kills | Yes |
| **Node.js / V8** (`nodejs-mobile`) | ~45–90 MB (V8 isolate alone approaches 50 MB) | **No** — killed immediately on iOS; only viable on Android | Android only |
| **Swift + Kotlin separately** | ~10–18 MB each | Yes, but requires implementing HTTP/TLS/WS/SSE/Rules/MCP **twice** | No (2x maintenance) |

### 3.3 Why Not Flutter or KMP (Kotlin Multiplatform)?

Because mobile proxy apps have **two separate layers** — the **Packet/MITM Engine** and the **App UI/Shell** — Flutter and KMP evaluate differently at each layer:

| Layer | Flutter (Dart) | KMP / KMM (Kotlin Multiplatform) | Chosen Stack |
|---|---|---|---|
| **Packet & MITM Engine** (inside iOS 50 MB `NEPacketTunnelProvider`) | **Not viable**: Dart VM / Flutter Engine cannot run inside an iOS Network Extension and exceeds the 50 MB Jetsam cap; lacks pure-Dart TUN TCP/IP (`smoltcp`) & dynamic TLS MITM (`rcgen`) crates | **Impractical**: Kotlin/Native compiles via LLVM, but still carries a GC (risky near iOS 50 MB bursts) and lacks pure-Kotlin L3/L4 TCP/IP & dynamic TLS MITM cert-minting ecosystems (Ktor is high-level HTTP only) | **Rust** (`smoltcp` + `tokio` + `hyper` + `rustls` + `rcgen`, ~8–18 MB RAM, zero GC) |
| **App UI & Shell** | **Viable alternative** if building a dedicated 120fps native mobile UI (similar to Reqable, paired with `flutter_rust_bridge`); tradeoff is maintaining a **second UI** alongside `@proxybro/ui` (ReJSON, Vim, Shiki, Perfetto Timeline, 4-lang i18n) while still writing native Kotlin `VpnService` & Swift `NEPacketTunnelProvider` bridges | **Viable for Kotlin-heavy teams** via Compose Multiplatform, but adds a 4th primary language (TS + Rust + Kotlin + Swift) and still duplicates `@proxybro/ui` | **Thin Kotlin/Swift Shell + WebView (`@proxybro/ui` + `@proxybro/client`)** for 100% single-codebase UI parity; optional native Flutter UI remains cleanly possible later because everything talks over the same `:8888` `/api/*` contract |

### 3.4 Additional Benefits of Rust for a Debugging Proxy

- **Memory safety on untrusted network bytes**: Parsing arbitrary HTTP/1.1, TLS ClientHello/SNI, WebSocket frames, Protobuf wire types, and gzip/brotli/zstd decompression without C/C++ buffer-overflow risks.
- **Mature zero-C-dependency networking crates**:
  - `smoltcp` (or `tun2socks` user-space TCP/IP stack over raw TUN packets)
  - `tokio` (single-threaded / small-threadpool async runtime tuned for low mobile battery & memory)
  - `hyper` + `tokio-tungstenite` (HTTP/1.1, WebSocket, SSE)
  - `rustls` + `rcgen` (pure-Rust TLS 1.2/1.3 & dynamic leaf X.509 certificate minting — avoids shipping OpenSSL binaries)
  - `uniffi` (Mozilla's ergonomic Swift + Kotlin FFI generator)

---

## 4. Platform-Specific Integration & Shell Apps

### 4.1 Android Shell (`apps/android` — Kotlin)

- **VPN Tunnel**: `android.net.VpnService`
  - Calls `Builder().addAddress("10.233.0.1", 30)`, `addRoute("0.0.0.0", 0)`, `addRoute("::", 0)`.
  - Calls `addDisallowedApplication(context.packageName)` so `proxybro`'s own upstream sockets bypass the VPN loop.
  - **Per-App Capture (Killer Feature)**: Uses `addAllowedApplication(selectedPackage)` so QA can capture **only the single target app** (e.g., `com.example.shop.debug`) while leaving Slack, Spotify, and system apps untouched.
  - Passes the detached TUN file descriptor (`tunFd`) into `libproxybro_core.so` (`proxybro_start(tunFd, configJson)`).
- **Foreground Service**: Persistent notification with live stats (captured count, active mocks, 1-click **Pause Capture** / **Stop VPN** actions).
- **UI**: Embedded Android `WebView` pointing to `http://127.0.0.1:8888/` (serving bundled `packages/web/dist`), plus 1-click button to open in Chrome or export Root CA (`.crt`).
- **Distribution**: Signed APK / AAB (can be sideloaded immediately for free; Google Play is a one-time $25 fee).

### 4.2 iOS Shell (`apps/ios` — Swift / SwiftUI)

- **Main App**:
  - SwiftUI chrome hosting `WKWebView` pointing to `http://localhost:8888/` (or button to open Safari).
  - Manages `NETunnelProviderManager` lifecycle (Start/Stop tunnel), App Group shared directory (`group.io.github.yongjhih.proxybro`) for CA certs, `rules.json`, and `config.json`.
- **Network Extension (`PacketTunnelProvider`)**:
  - Subclasses `NEPacketTunnelProvider`.
  - Reads IP packets from `packetFlow.readPackets` and writes response packets via `packetFlow.writePackets` into `ProxybroCore.xcframework`.
  - Uses bounded memory budgets tailored for the 50 MB Jetsam cap:
    - Smaller on-device ring buffer default (e.g., `2,000` records, `1 MB` max body in RAM; larger bodies spilled to App Group temp storage or truncated with an honest indicator).
    - Compact leaf-certificate LRU cache (e.g., 128 hosts).
- **Signing & Entitlements**:
  - Requires a paid **Apple Developer Program** membership ($99/year) to enable the `com.apple.developer.networking.networkextension` (`packet-tunnel-provider`) entitlement and App Groups.

---

## 5. Honest OS & Security Limitations (No Overclaiming)

Consistent with `proxybro`'s honesty contract in [docs/goals.md](./goals.md):

1. **HTTPS Decryption on Android 7+ (API 24+)**:
   - Android apps ignore user-installed Root CAs by default. Decrypting HTTPS requires either:
     - The target app's debug build declaring `<certificates src="user" />` in `res/xml/network_security_config.xml` (standard practice for app developers & QA), **or**
     - A rooted test device with the CA installed into the system store.
   - Without user-CA trust, `proxybro` still records TCP metadata (SNI hostname, timing, bytes) and honestly marks the connection as TLS passthrough (`not decrypted`), never pretending to inspect what it cannot.
2. **HTTPS Decryption on iOS**:
   - Users must install the generated Root CA profile **and** manually enable it under *Settings → General → About → Certificate Trust Settings*.
3. **Certificate / SSL Pinning**:
   - Apps that enforce strict TLS certificate pinning reject any MITM CA (including `proxybro`). On-device VPN cannot and does not bypass SSL pinning on production release apps.
4. **Flutter / Dart Apps**:
   - Because the local TUN VPN intercepts raw L3/L4 TCP connections, it **solves** Flutter ignoring the OS HTTP proxy. However, Flutter bundles its own BoringSSL trust store — HTTPS decryption still requires debug-build CA acceptance (or `SecurityContext` / `HttpOverrides` in debug mode).
5. **Single Active VPN Limitation**:
   - Both Android and iOS allow only **one** active VPN at a time. While `proxybro` mobile VPN is running, corporate VPNs cannot run simultaneously (workaround: configure `proxybro`'s `upstreamProxies` or `failoverRelay` to forward through an office proxy!).
6. **LAN Remote Access Security**:
   - By default, the mobile server binds strictly to `127.0.0.1:8888` (on-device only).
   - When the user explicitly enables *"Allow LAN Access"* (to inspect from a desktop browser or AI agent via `mcp add`), all non-loopback connections require **Mutual Passkey / API Key authentication**, and the SSRF guard blocks remote clients from reaching localhost services on the phone.

---

## 6. Protocol Parity & Contract Sharing

To prevent drift between the Node.js desktop server (`@proxybro/server`) and the Rust mobile engine (`proxybro-mobile-core`):

- **Shared Contract Test Suite**: Run the exact same HTTP API + MCP integration test suite (JSON fixtures over `/api/health`, `/api/records`, `/api/mocks`, `/api/headers`, `/api/streams/*`, `/api/settings`, `/mcp`, `/app/mcp`) against both Node.js and Rust servers in CI.
- **No Silent Widening**: Identical validation rules (e.g., empty `clientScope.clients` refused with `400`, unknown fields in `PATCH /api/settings` rejected, `https://` header rule never matches `http://`).
- **Per-App Client Attribution**: On Android, `VpnService` + UID lookup maps connections directly to real app package names (`app:com.example.shop`, `app:com.android.chrome`), plugging directly into `proxybro`'s existing `ClientRef` and Client Scope Picker!

---

## 7. Phased Rollout Plan

1. **Phase 0 — Architecture & Web App Split (`@proxybro/client` + `@proxybro/ui` + `@proxybro/web`)**
   - Define the on-device VPN + Rust core + reused Web App architecture and honest OS limits (this document).
   - Extract browser/session connection, loopback port hopping, WebAuthn/Passkey helpers, and offline sample helpers out of `packages/web/src/lib/` into `@proxybro/client`.
   - Extract reusable React components, i18n catalogs, Vim mode, Shiki highlighter, and `HostBridge` contract out of `packages/web` into a dedicated `@proxybro/ui` package, keeping `@proxybro/web` as a thin Vite entry shell.
2. **Phase 1 — `proxybro-mobile-core` (Rust Crate + Contract Tests)**
   - Implement HTTP/HTTPS MITM (`rustls` + `rcgen`), WS/SSE capture, Mock / `forwardTo` / Header / Throttle rules, bounded store, `/api/*`, `/api/events`, and Streamable HTTP `/mcp` + `/app/mcp`.
   - Verify parity using the existing `@proxybro/client` contract tests.
3. **Phase 2 — Android MVP (`apps/android`, Zero Annual Fee)**
   - Kotlin `VpnService` with Per-App selector + `smoltcp`/`tun2socks` bridge to `libproxybro_core.so` (UniFFI).
   - Bundled `packages/web/dist` in WebView + 1-click CA install guide + Foreground Service pause/stop controls.
   - Publish signed Android `.apk` alongside macOS `.dmg` in GitHub Releases.
4. **Phase 3 — iOS App (`apps/ios`, Requires Apple Developer Program)**
   - SwiftUI shell + `NEPacketTunnelProvider` linked against `ProxybroCore.xcframework` (strict `< 25 MB` memory profile).
   - TestFlight / App Store release with full iOS CA onboarding wizard.
