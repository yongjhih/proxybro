# proxybro API Workbench (Postman-Style Client + AI Agent Skills) — Layered Architecture

> **Goal**: Bring **Postman-grade API Client, Collections, Environments (`{{var}}`), Declarative Assertions, Collection Runner, OpenAPI/Postman/cURL Import, and AI Agent Skills** directly into `proxybro` — seamlessly bridging **captured proxy traffic** with **interactive API composition, testing, and AI-assisted debugging** while preserving strict monorepo package boundaries.

---

## 1. Why Integrate Postman Capabilities into proxybro?

Developers normally split their workflow across two tools:
1. A debugging proxy (capture live app/browser traffic, inspect headers/ReJSON/Protobuf, apply mocks).
2. An API client (Postman / Bruno / Insomnia: compose requests, organize collections, switch `dev`/`staging`/`prod` environments, run assertions in CI, ask AI to generate tests or fix a failing `401`/`503`).

Integrating **API Workbench** directly into `proxybro` closes the loop:
- **Capture → Collection in 1 click**: Turn any captured `TrafficRecord` (including headers, query, ReJSON/decoded body) into a reusable Collection request or open it directly in the Request Composer.
- **Execute through proxybro's pipeline**: Run requests directly or through proxybro's local proxy so Mocks, `forwardTo`, Header Rules, and Network Throttling apply transparently and appear in the Traffic List.
- **Postman Agent Mode-style AI Skills** (both in-app and via `/mcp`):
  - `/gen-tests` — Analyze an actual captured or composer response (status, JSON shape, ID prefixes, types, latency) and synthesize precise assertions automatically.
  - `/parameterize` — Detect hardcoded base URLs, Bearer tokens, and IDs and extract them into `{{baseUrl}}` / `{{authToken}}` Environment variables (marking tokens as `secret: true`).
  - `/diagnose` — Trace failing `4xx`/`5xx` requests across headers, auth tokens, missing env vars, and active proxy mocks, proposing 1-click fixes.
  - `/to-mock` — Turn any Collection request + expected response into a client-scoped `proxybro` Mock rule.

---

## 2. Strict Layered Package Architecture (9 Workspaces)

No feature is dumped into `@proxybro/web` or `@proxybro/server`. The Workbench introduces one clean, isolated domain engine package — **`@proxybro/workbench`** — enforced by `tests/boundaries.test.ts`:

```mermaid
flowchart TD
  core["@proxybro/core<br/>(Workbench types, {{var}} interpolation,<br/>declarative assertions, cURL codec, record->request)"]
  proxy["@proxybro/proxy<br/>(HTTP/HTTPS MITM, Rules, SSRF Guard)"]
  devices["@proxybro/devices<br/>(USB adb & LAN Registry)"]
  workbench["@proxybro/workbench (NEW)<br/>(Collections/Envs store, Runner, Variable Chaining,<br/>OpenAPI/Postman/cURL Importer, AI Skills Engine)"]
  server["@proxybro/server<br/>(/api/workbench/* + MCP Workbench tools)"]
  client["@proxybro/client<br/>(Typed Workbench SDK — zero React)"]
  cli["@proxybro/cli<br/>(proxybro send / run / collection / env — CI ready)"]
  ui["@proxybro/ui<br/>(ApiWorkbenchPane + Inspector 'Open in Composer'<br/>+ AiChatPane /skills & @collection context)"]
  web["@proxybro/web<br/>(Thin Vite Shell)"]

  proxy --> core
  devices --> core
  workbench --> core
  client --> core
  server --> core
  server --> proxy
  server --> devices
  server --> workbench
  cli --> core
  cli --> client
  cli --> server
  ui --> core
  ui --> client
  web --> core
  web --> client
  web --> ui
```

### Hard Boundary Guarantees
1. `@proxybro/workbench` depends **only** on `@proxybro/core` — it never imports `@proxybro/proxy`, `@proxybro/devices`, `@proxybro/server`, `@proxybro/ui`, or `@proxybro/web`.
2. `@proxybro/core` stays **zero-dependency & browser-safe** (interpolation, assertion evaluation, cURL parsing/generation, and traffic-to-request conversion all run identically in Browser, CLI, and Node.js).
3. `@proxybro/client` stays **zero-React & zero-`node:*`** so CLI, E2E scripts, Web App, and Mobile WebView share the exact same typed Workbench SDK.
4. `@proxybro/web` stays a **thin Vite shell** — all Workbench UI lives in `@proxybro/ui`.

---

## 3. Security & Honesty Boundaries

1. **Zero Arbitrary JS `eval` / RCE**:
   - Instead of executing untrusted JavaScript `eval(pm.test)` on the server, proxybro uses **structured Declarative Assertions** (`status`, `latencyMs`, `header`, `jsonPath` operators `eq | neq | contains | exists | type | matches | gte | lte`, `bodyContains`) and **Declarative Variable Extractors** (`jsonPath` / `header` → `{{envVar}}`) for multi-step request chaining (e.g., Login → extract `$.token` → `{{authToken}}` → Checkout).
   - This eliminates RCE attack surfaces, guarantees deterministic AI-generated test suites, and keeps the format portable to the future Rust mobile engine (`libproxybro_mobile`).
2. **SSRF Host-Localhost Protection**:
   - Remote (non-loopback) clients executing `/api/workbench/send` or `/api/workbench/run` are blocked from targeting host loopback / link-local addresses (`127.0.0.1`, `::1`, `localhost`, `169.254.x.x`) with `403 Forbidden`, matching `@proxybro/proxy`'s SSRF policy.
3. **Secret Environment Variables**:
   - Variables flagged `secret: true` (e.g., `authToken`, `apiKey`) are masked in UI inputs/previews (click-to-reveal), stored locally in `~/.proxybro/workbench.json` (`0600`), and never persisted to browser `localStorage` / `sessionStorage`.

---

## 4. Three-Surface Parity

| Surface | Capabilities |
|---|---|
| **Web / Mobile UI (`@proxybro/ui`)** | Mode toggle between **Traffic Monitor** and **API Workbench** (or split); Collection tree + Environment switcher; Request Composer (Method, URL with `{{var}}`, Headers, Body with Vim/ReJSON/Highlight, Assertions, Extractors); 1-click **Open in Composer / Save to Collection** from any captured `TrafficRecord`; Collection Runner with pass/fail summary; built-in **AI Skills** (`/gen-tests`, `/parameterize`, `/diagnose`, `/to-mock`) |
| **CLI & CI (`@proxybro/cli`)** | `proxybro send <METHOD> <URL>`, `proxybro collection list/import`, `proxybro env list/set`, `proxybro run <collectionId> [--env <envId>]` (returns exit code `0` on all assertions passing, `1` on failure — drop-in CI replacement for Newman / Postman CLI) |
| **MCP (`/mcp`)** | `list_collections`, `save_collection_request`, `list_environments`, `upsert_environment`, `send_api_request`, `run_collection`, `run_workbench_ai_skill` (`gen-tests`, `parameterize`, `diagnose`, `to-mock`) |

---

## 5. Proxy × API Workbench Synergies (What Standalone Proxies & Standalone API Clients Cannot Do)

Because `proxybro` owns **both** the live MITM traffic pipeline (`@proxybro/proxy`) **and** the Postman-style API Workbench (`@proxybro/workbench`) inside the same process and MCP surface, connecting them unlocks workflows neither tool can deliver alone:

1. **Real Mobile Session → 1-Click Executable CI Regression Suite**
   - Tap through a user flow (Login → Cart → Checkout) once on a real iPhone/Android phone routed through proxybro.
   - Select the captured traffic records and send them into a Workbench Collection → `/parameterize` automatically extracts `{{baseUrl}}` and secret `{{authToken}}`, `/gen-tests` synthesizes schema/prefix/latency assertions from the actual responses, and extractors chain `$.token` across requests.
   - Run `proxybro run <collectionId>` in GitHub Actions CI as a drop-in, zero-license replacement for Newman / Postman CLI.

2. **Proxy-to-Workbench Live Auth Token Sync (Zero Expired-Token Copy/Paste)** *(Planned Phase 2)*
   - A classic pain point in Postman is constantly copying fresh OAuth JWTs or CSRF cookies after they expire.
   - Because proxybro intercepts the app/browser's real login traffic, an opt-in **Auto-Sync Rule** (strictly scoped to a chosen host + client, with `secret: true` masking) can extract fresh tokens from live proxy responses directly into the active Workbench Environment (`{{authToken}}`) — keeping Workbench requests authenticated automatically.

3. **Closed-Loop Mock, Throttle & Failover Verification (`Via Proxy` Mode)**
   - Executing Workbench requests or a full Collection with **Via Proxy** enabled routes them directly through proxybro's Mock, `forwardTo`, Header Injection, Slow Network Profile, and Failover Relay pipeline.
   - Every Workbench run immediately appears in the **Traffic Waterfall** with transparent mutation badges (`mock`, `forward`, `header`), letting teams verify their mocks and resilience rules in one window.

4. **Live vs Mock Drift Detection (Shadow Diff)** *(Planned Phase 2)*
   - Run any Collection request twice — once **Direct (Live Staging)** and once **Via Proxy (Active Mock)** — to automatically diff status codes, headers, and JSON schema keys and catch stale mocks before mobile QA hits false positives.

5. **Edit & Resend → Verify Hypothesis → Crystallize into Collection or Client-Scoped Mock**
   - Spot a failing `401`/`503` in the Traffic List → click **Edit & Resend** right inside the Inspector to tweak the URL/host, Query Params (live-synced with URL), Headers, or Body while preserving the original device's `client` attribution.
   - Once the fix works, 1-click **Open in Workbench** to save it as a permanent test case or `/to-mock` to turn the response into a client-scoped Mock rule.

6. **Unified MCP Context Graph for AI Agents**
   - Over a single `/mcp` connection, an AI agent sees **both** live runtime failures (`recipe(failures)`) **and** the team's Collections/Environments (`list_workbench`):
     > *"Find the checkout failure my phone just hit, save it to the Orders collection, run `/diagnose`, replay a fixed request via `send_api_request`, generate assertions with `/gen-tests`, and verify the whole collection passes with `run_collection`."*

