# proxybro Architecture

This document defines how **proxybro** is structured, how its eight packages interact, how traffic and rules flow through a single Node.js process on port `8888`, and how security, honesty, three-surface parity, 4-language i18n (`zh-TW` / `en` / `ja` / `ko`), and CI verification are enforced.

See [docs/goals.md](./goals.md) for product goals and requirements, and [PRODUCT.md](../PRODUCT.md) for durable product context.

---

## 1. System Overview

proxybro runs as **one Node.js process listening on one port (`8888` by default)**. A single port multiplexer handles:

1. **HTTP / HTTPS Forward Proxy & MITM** (`http://` absolute-URI requests, `CONNECT` tunnels with dynamic per-host leaf certs signed by `~/.proxybro/ca/`).
2. **WebSocket & SSE Interception** (bidirectional WS frame capture, mutation, injection, and controlled TCP reset / WS Close; SSE event capture and mutation).
3. **Management HTTP API (`/api/*`)** (JSON CRUD for records, streams, mocks, forwards, header rules, stream rules, network profiles, upstream proxies, USB/LAN devices, settings, passkey device approval, and live SSE event push `/api/events`).
4. **MCP Endpoints**:
   - `/mcp` — Full MCP server (read + write tools + low-token recipes).
   - `/app/mcp` — Read-only MCP server + App view focus/navigation tools (opening/filtering views in connected proxybro App sessions).
5. **proxybro App (`/`)** — Built static bundle from `packages/web` (React + Vite + Tailwind v4 + `shadcn/ui` Base UI), localized in **zh-TW / en / ja / ko**, also deployable statically to GitHub Pages (`docs/app/`) where it talks to the user's local `http://127.0.0.1:8888` proxy.

```mermaid
flowchart LR
  subgraph Clients
    Local["Local Apps\n(local:curl, local:Chrome)"]
    LAN["LAN Devices\n(Wi-Fi phones)"]
    USB["USB Devices\n(adb reverse)"]
  end

  subgraph NodeProc["Single Node.js Process (:8888)"]
    Mux["Port 8888 Multiplexer"]
    Proxy["@proxybro/proxy\nHTTP/1.1 + MITM + WS/SSE"]
    Devices["@proxybro/devices\nUSB adb reverse & LAN Registry"]
    Server["@proxybro/server\nAPI, MCP, Store, Static App"]
    Store["~/.proxybro\nCA, Config, Mocks, Hit Counts"]
  end

  subgraph Surfaces
    Web["@proxybro/web\nLocal App or Hosted GH Pages"]
    CLI["@proxybro/cli\nCLI + skills/proxybro"]
    Agent["AI Agents\n/mcp & /app/mcp"]
    E2E["e2e Runners\n@proxybro/client"]
  end

  Local --> Mux
  LAN --> Mux
  USB --> Mux
  USB -.-> Devices
  LAN -.-> Devices

  Mux --> Proxy
  Mux --> Server
  Proxy --> Server
  Devices --> Server
  Server <--> Store

  Web -->|@proxybro/client| Server
  CLI -->|@proxybro/client| Server
  E2E -->|@proxybro/client| Server
  Agent -->|/mcp & /app/mcp| Server
```

---

## 2. Package Graph & Import Boundaries

proxybro is organized as an **npm workspaces** monorepo with **eight packages**. Cross-boundary imports are forbidden and enforced automatically by `tests/boundaries.test.ts`.

| Package | Role | Allowed Internal Imports | Runtime Environment |
|---|---|---|---|
| `@proxybro/core` | Domain types, locale metadata (`zh-TW`/`en`/`ja`/`ko`), URL pattern matcher, filter parser, body decoders, secret detector, view-link codec, recipes formatter, validation & honesty helpers | **None** (0 runtime dependencies) | Browser + Node.js |
| `@proxybro/proxy` | HTTP/1.1 proxy, CA & leaf cert generator, HTTPS MITM, WS/SSE interception, mock/forward/header/stream rule engines, throttling, upstream proxy, client attribution, localhost SSRF guard | `@proxybro/core` | Node.js |
| `@proxybro/devices` | USB (`adb reverse`) tunnel management, LAN client registry, and passkey device approval state | `@proxybro/core` | Node.js |
| `@proxybro/workbench` | Postman-style API Workbench engine: persistent Collections & Environments (`~/.proxybro/workbench.json`), sequential Request/Collection Runner with `{{var}}` chaining & SSRF guard, Postman v2.1 / OpenAPI 3 / cURL importer, and AI Skills engine (`/gen-tests`, `/parameterize`, `/diagnose`, `/to-mock`). See [docs/api-workbench.md](./api-workbench.md). | `@proxybro/core` | Node.js |
| `@proxybro/server` | Unified `:8888` HTTP server & multiplexer, bounded ring store (`50,000` records, `10 MB` body cap), `~/.proxybro` persistence, auth & passkey approval endpoints, `/api/*`, `/api/workbench/*`, `/mcp`, `/app/mcp`, static App server | `@proxybro/core`, `@proxybro/proxy`, `@proxybro/devices`, `@proxybro/workbench` | Node.js |
| `@proxybro/client` | Zero-React typed HTTP API, SSE stream client, URL/hash connection bootstrap, loopback port discovery, WebAuthn Passkey helpers, and offline browse fixtures | `@proxybro/core` | Browser + Node.js |
| `@proxybro/cli` | `proxybro` CLI executable (`start`/`serve`, capture queries, rule CRUD, recipes, CA management, USB/LAN device helpers) | `@proxybro/core`, `@proxybro/client`, `@proxybro/server` | Node.js |
| `@proxybro/ui` | Reusable React + Tailwind v4 + `shadcn/ui` (Base UI) components, Vim Mode, Shiki highlighting, 4-language i18n, and injectable `HostBridge` for Web / Desktop / Mobile WebView | `@proxybro/core`, `@proxybro/client` | Browser / WebView |
| `@proxybro/web` | Thin Vite entry shell wiring `@proxybro/ui` + `@proxybro/client` for local `:8888` and hosted GitHub Pages (`docs/app/`) | `@proxybro/core`, `@proxybro/client`, `@proxybro/ui` | Browser |

```mermaid
flowchart TD
  core["@proxybro/core\n(zero deps, isomorphic)"]
  proxy["@proxybro/proxy"]
  devices["@proxybro/devices"]
  client["@proxybro/client\n(zero React)"]
  server["@proxybro/server"]
  cli["@proxybro/cli"]
  ui["@proxybro/ui\n(reusable UI + HostBridge)"]
  web["@proxybro/web\n(thin Vite shell)"]

  proxy --> core
  devices --> core
  client --> core
  server --> core
  server --> proxy
  server --> devices
  cli --> core
  cli --> client
  cli --> server
  ui --> core
  ui --> client
  web --> core
  web --> client
  web --> ui
```

### Multi-Surface UI Reuse (`@proxybro/client` + `@proxybro/ui` + `@proxybro/web`)

The frontend is cleanly split into three layers (enforced by `tests/boundaries.test.ts`):

- **`@proxybro/client`**: Owns HTTP/SSE calls, URL/hash connection bootstrap (`connection.ts`), loopback port discovery, WebAuthn/Passkey helpers (`webauthn.ts`), and offline browse fixtures (`sampleData.ts`) with **zero React or `node:*` dependencies**.
- **`@proxybro/ui`**: Houses reusable React components (`TrafficTable`, `TimelineOverview`, `RecordInspector`, `BodyViewerEditor`, `MockDialog`, `RuleDrawer`, `AiChatPane`, `PasskeyDialogs`), `VimProvider`, Shiki highlighter, 4-language i18n (`zh-TW` / `en` / `ja` / `ko`), theme tokens, and an injectable `HostBridge` for native mobile/desktop hooks.
- **`@proxybro/web`**: Thin Vite entry shell wiring browser `HostBridge`, Tailwind v4 `@source`, and Vite bundling around `@proxybro/ui` + `@proxybro/client`.

See [docs/mobile-server.md](./mobile-server.md) for how Android/iOS WebView shells consume `@proxybro/ui` + `@proxybro/client`.

### Hard Boundary Rules (Tested on Every Commit)

1. `@proxybro/core` must have **zero** runtime `dependencies` and zero `node:*` built-in imports so it runs cleanly in both browsers and Node.js.
2. `@proxybro/proxy` and `@proxybro/devices` never import each other or `@proxybro/server`.
3. `@proxybro/client` and `@proxybro/web` never import `@proxybro/proxy`, `@proxybro/devices`, `@proxybro/server`, or `@proxybro/cli`.
4. Relative imports escaping a package root (`../../other-pkg/...`) are forbidden; all cross-package imports go through workspace package names (`@proxybro/*`).

---

## 3. Core Domain Model (`@proxybro/core`)

### 3.1 Traffic Records & Mutation Provenance

Every captured HTTP transaction or stream carries a `TrafficRecord` containing:

- **Identity & attribution**: `id`, `kind` (`http | https | ws | sse`), `client` (`ClientRef`: `local:<app>`, `lan:<ip>`, `usb:adb`), `originClient` (preserved when resending a request).
- **Request / Response**: `method`, `url`, `scheme`, `host`, `path`, `query`, `status`, `requestHeaders`, `responseHeaders`, `requestBody` / `responseBody` (capped at `10 MB` with `truncated: true` marker), decoded views (`gzip`, `brotli`, `zstd`, schema-less protobuf wire tree, decoded base64 payloads).
- **Timing**: `startedAt`, `waitingMs` (TTFB), `downloadingMs`, `totalMs`.
- **Stream messages**: Ordered list of `StreamFrame` entries (`direction: in | out`, `timestamp`, `opcode/event`, `payload`, `mutations`).
- **Lifecycle**: `archived: boolean` (hidden from default views without deletion; explicit delete removes from store).
- **Transparent Mutations (`mutations: RecordMutation[]`)**:
  - Every change proxybro performs is stamped directly on the record:
    - `mock` (rule ID, rule label, status/delay/bandwidth/block applied)
    - `forward` (rule ID, original URL -> forwarded URL)
    - `header` (rule ID, action `put | remove`, header name, before/after summary)
    - `stream_rule` (rule ID, action `replace | drop | delay | reply | inject`)
    - `stream_close` (mode `tcp_reset | ws_close`, code, reason, trigger `id | search`)

### 3.2 Pattern Matching & No-Silent-Widening Validation

- **URL pattern grammar**:
  - `*`: matches exactly one path segment (`[^/]+`).
  - `**`: matches zero or more path segments.
  - Host: explicit host (`api.example.com`) or wildcard host (`*` / omitted host when matching any host).
  - Query: exact query string matching when specified in pattern.
  - Scheme: when a full URL with scheme (`https://...`) is supplied on a request header rule, scheme matching is strict — an `https://` rule **never** matches plain `http://`.
- **Client scoping (`ClientScope`)**:
  - Either `{ mode: "all" }` or `{ mode: "selected", clients: [non-empty array] }`.
  - **No silent widening**: Passing `{ mode: "selected", clients: [] }`, a blank/whitespace client string, an unrecognized scope key, or an unknown protocol field to an older server is **rejected with HTTP 400 / validation error**, never coerced to `"all"`.
- **Schema negotiation**:
  - Every write payload includes optional capability/feature keys validated against a strict known-fields allowlist; unsupported or unknown rule fields are refused explicitly rather than silently dropped.

### 3.3 Filter Query, View Links & Recipes

- **Query DSL**: Space-separated `terms`, `*` wildcards, `-exclusion` negations, and `body:<needle>` full-body search, combined with structured chips (status class `2xx`/`3xx`/`4xx`/`5xx`, method, content type, kind), host/client selection, and overview timeline `[fromTs, toTs]` range.
- **Sidebar narrowing**: Host list, stream list, mock list, and rule list dynamically narrow to match selected clients and active timeline range.
- **View links**:
  - Local proxy UI: `?q=<encoded>` + `&id=<recordId>` + structured filter params.
  - Hosted static UI: `#view=<encoded>` (fragment-only so query filters, internal URLs, and optional `#key=<apiKey>` are **never** sent in HTTP requests to the static host and **never** written to `localStorage`, `sessionStorage`, `IndexedDB`, or `document.cookie`).
- **Low-token Agent Recipes**:
  - `failures`: Non-2xx/3xx & network-error requests summarized in a compact markdown/TSV table.
  - `slowest`: Top N slowest requests ranked by `totalMs` (`waitingMs` + `downloadingMs`).
  - `endpoints`: Deduplicated `(method, host, normalizedPath)` summary with counts, error rates, p50/p95 latency.
  - `mocks`: Active mocks, client scope, and persistent hit counts.
  - `changes`: Records mutated by proxybro (mocked, forwarded, headers changed, stream-mutated, closed) with rule IDs.

### 3.4 Internationalization (`zh-TW` / `en` / `ja` / `ko`)

- `@proxybro/core` defines the canonical locale union `Locale = 'zh-TW' | 'en' | 'ja' | 'ko'` and `resolveLocale()` negotiator (maps browser `navigator.languages` / `LANG` tags such as `zh-Hant`, `zh-TW`, `ja-JP`, `ko-KR`, falling back to `en`).
- `packages/web` ships complete, type-checked translation dictionaries for all four locales (`zh-TW`, `en`, `ja`, `ko`) with an instant language switcher in the App chrome and zero hardcoded untranslated UI copy.
- Documentation ships in all four languages: `README.md` (EN), `README.zh-TW.md` (繁體中文), `README.ja.md` (日本語), and `README.ko.md` (한국어), plus localized views on the GitHub Pages docs portal.

---

## 4. Proxy, Device Connectivity & Persistence (`@proxybro/proxy`, `@proxybro/devices`, `@proxybro/server`)

### 4.1 Proxy Engine (`@proxybro/proxy`)

- **CA & TLS MITM**:
  - Generated automatically on first run into `~/.proxybro/ca/root-ca.pem` and `root-ca-key.pem` (file mode `0600`).
  - Leaf certificates minted on-the-fly per SNI hostname with in-memory LRU caching.
  - HTTP/1.1 ALPN negotiated toward clients so every client falls back reliably.
- **Client Attribution**:
  - Local requests (`127.0.0.1` / `::1`): inspect OS socket table (`lsof` on macOS/Linux, `netstat` on Windows) with short TTL cache to attribute process name (`local:curl`, `local:Chrome`).
  - USB phones over `adb reverse`: tagged cleanly (see `TODO.md` for future multi-USB disambiguation).
  - LAN devices: attributed by remote IP (plus optional passkey-approved device alias).
- **Rule Execution Pipeline (per request)**:
  1. **Localhost SSRF Guard**: If client is non-loopback and target resolves to loopback / link-local / host-local interface, reject with `403 Forbidden` before opening any upstream socket.
  2. **Request Header Rules**: Applied in deterministic priority order for matching client + scheme + URL pattern (`put` / `remove`), recording each mutation.
  3. **Mock Rules**: First matching enabled rule for the client wins:
     - `block`: abort socket (TCP reset / network error).
     - `forwardTo`: rewrite destination host/path preserving query, headers, and body, then fetch real upstream response.
     - Static/dynamic mock response: apply `delayMs`, stream response through `bandwidthBps` token bucket, increment persistent `hitCount`.
  4. **Upstream Routing & Throttling**: Apply active slow network profile (latency + up/down bandwidth cap) and per-host upstream proxy (`always` or `fallback` on direct connection error).
- **Resend**: Re-dispatches a captured request (verbatim or edited) through the proxy pipeline while stamping `client = original.client`.
- **Stream Rules & Stream Close**:
  - Live rules match WS/SSE frames to `replace`, `drop`, `delay`, or `reply`, plus on-demand `send` injection to client or server.
  - `close` terminates active streams by record ID or search filter using either `tcp_reset` (`socket.resetAndDestroy()`) or WebSocket `Close` frame (`code`, `reason`).

### 4.2 USB & LAN Device Registry (`@proxybro/devices`)

Manages physical phone onboarding and device approval:

- **USB `adb reverse` orchestration**: Sets up and tears down `adb reverse tcp:8888 tcp:8888` for connected Android devices and exposes CA certificate download/setup instructions.
- **LAN device registry & approval state**: Tracks discovered LAN clients, friendly aliases, and passkey approval records (strictly approved from the local App on `127.0.0.1`).

### 4.3 Storage & Retention (`~/.proxybro`)

- `~/.proxybro/ca/` — Root CA certificate & private key.
- `~/.proxybro/config.json` — Port, bind address (`127.0.0.1` default), network profiles, upstream proxy rules, approved devices, preferred locale.
- `~/.proxybro/rules.json` — Mocks (including persistent `hitCount`), forwards, header rules, stream rules (atomic write via temp file + rename).
- In-memory bounded ring buffer for traffic records: default `50,000` records, max `10 MB` per body, batched SSE event delivery to keep UI frame times smooth under heavy load.

---

## 5. Security Model & Honest Non-Protections

### Protections Built In

1. **Loopback by default**: Listens on `127.0.0.1:8888` unless the user explicitly enables LAN sharing (`--host 0.0.0.0`).
2. **Host-service isolation**: Remote devices using the proxy cannot reach `127.0.0.1`, `::1`, or host-local services through proxybro (including DNS rebinding check on resolved IP before connect).
3. **API authentication**: Non-loopback clients must present the proxybro API key for `/api/*` and `/mcp`.
4. **Optional passkey device approval**: New LAN devices can require approval via WebAuthn passkey, and approval endpoints are strictly accepted only from the local App on `127.0.0.1`.
5. **Fragment-only secrets on hosted App**: Hosted GitHub Pages App reads `#key=` and `#view=` from `location.hash`, keeps `#key=` exclusively in ephemeral memory / tab-scoped `history.state`, scrubs the URL bar, and **never** writes keys to `localStorage`, `sessionStorage`, `IndexedDB`, or `document.cookie`.
6. **Secret masking in UI**: Captured `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, and token-like fields are masked on screen until explicitly clicked/focused to reveal.
7. **Clean repository & supply chain**: Zero credentials, tokens, or internal hostnames in git; lockfile fetchability check + `npm audit` + OSV + `gitleaks` + `semgrep` in CI; any exception requires a written reason and expiration date.

### Honest Non-Protections (Documented Plainly)

- **Same-network attacker / IP takeover**: An approved LAN IP address can be spoofed or taken over by another device on the same Wi-Fi/LAN; IP approval is a convenience gate for friendly office networks, not cryptographic mutual authentication.
- **No hostile-code sandbox**: proxybro runs with the local user's OS privileges; future user JavaScript intercept plugins (see [TODO.md](../TODO.md)) will execute with the user's rights and are not sandboxed against hostile code.

---

## 6. Three-Surface Parity & Agent Integration

Every feature ships across all four touchpoints:

| Surface | Entry Point | Notes |
|---|---|---|
| **Web App** | `http://127.0.0.1:8888/` or hosted `https://yongjhih.github.io/proxybro/` | React + Vite + Tailwind v4 + `shadcn/ui` (Base UI), Impeccable Operate mode, keyboard-first, single-pane mobile responsive, `zh-TW` / `en` / `ja` / `ko` |
| **CLI & HTTP API** | `proxybro <cmd>` / `/api/*` | Shared `@proxybro/client`; scriptable JSON output & compact tables; e2e case file runner |
| **MCP** | `/mcp` (full) & `/app/mcp` (read-only + App view control) | Exposes low-token recipes (`failures`, `slowest`, `endpoints`, `mocks`, `changes`), traffic queries, rule management, and App focus links |
| **Agent Skill** | `skills/proxybro/SKILL.md` | Teaches agents CLI workflows, recipes, client scoping, and verification |

Additionally, the static GitHub Pages docs site (`docs/`) exposes a compliant **MCP Pages** endpoint (`docs/mcp.html` + vendored `docs/web/*.mjs`) verified with `ai-proxy doctor --dir docs`, allowing AI tools to query proxybro docs, CLI reference, and architecture directly from a browser tab.

---

## 7. Web App Design & Impeccable Architecture (`@proxybro/web`)

- **Surface mode**: **Operate** (precision, scanability, density, restraint; code-first per Impeccable Operate rules).
- **UI Primitives**: `shadcn/ui` initialized on **Base UI** (`@base-ui/react`) + **Tailwind CSS v4** with semantic CSS tokens, full keyboard navigation, and accessible dialogs/sheets/tabs/command palette.
- **Performance at 50,000 records**:
  - Virtualized traffic table so DOM node count stays constant regardless of record count.
  - Batched SSE ingestion (animation-frame / 100 ms flush window) and incremental sidebar aggregation.
- **Responsive layout**:
  - Desktop: Sidebar (Clients / Hosts / Streams / Mocks / Rules) + Timeline overview + Virtualized Traffic Table + Inspector Drawer/Pane.
  - Phone (`< 768px`): Single-pane stack (Filter/List -> Detail -> Rules) with zero horizontal overflow.
- **4-Language i18n**: Runtime Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`) message catalogs with locale negotiation (`resolveLocale`) and type-safe keys.

---

## 8. Phased Implementation Plan

Once this architecture and scaffold are approved, implementation proceeds in testable vertical slices:

1. **Phase 1 — `@proxybro/core` + Boundary & Unit Tests**: Domain types, i18n locale negotiation (`zh-TW`/`en`/`ja`/`ko`), URL pattern matcher, query parser, no-silent-widening validators, body decoders (gzip/brotli/zstd/protobuf/base64), secret redactor, view-link codec, recipe formatters.
2. **Phase 2 — `@proxybro/proxy`, `@proxybro/devices` & `~/.proxybro` Persistence**: First-run CA & dynamic leaf cert generation, HTTP/1.1 + HTTPS MITM proxy, client attribution, USB `adb reverse` & LAN device registry, localhost SSRF guard, mocks/forwards/header rules, throttling, upstream proxy, WebSocket/SSE capture + stream rules + close (`tcp_reset` / `ws_close`), resend.
3. **Phase 3 — `@proxybro/server`, `@proxybro/client`, `@proxybro/cli`, MCP**: Unified `:8888` multiplexer, API key + passkey approval, `/mcp` & `/app/mcp`, full CLI commands, e2e integration tests.
4. **Phase 4 — `@proxybro/web` (Impeccable + shadcn/ui + 4-language i18n)**: Complete Operate-mode App, 50k virtualized list, timeline scrubber, inline mock/rule editors, click-to-reveal secrets, `zh-TW`/`en`/`ja`/`ko` i18n, hosted mode (`#view=` / `#key=`), Impeccable `detect` & finish review + `DESIGN.md`.
5. **Phase 5 — Docs Site, MCP Pages & Covpages**: Full 4-language docs site, live hosted App build, LCOV coverage publication to `docs/covpages/`, CI security scan verification.
6. **Phase 6 — Web App Split (`@proxybro/client` + `@proxybro/ui` + thin `@proxybro/web`) & On-Device Mobile Server App (Android & iOS)**: Extract client session/connection helpers into `@proxybro/client` and reusable UI + `HostBridge` into `@proxybro/ui`, then pair with the shared Rust core (`libproxybro_mobile`) and local loopback VPN shells described in [docs/mobile-server.md](./mobile-server.md).
