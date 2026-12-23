# proxybro

[English](README.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Coverage](https://yongjhih.github.io/proxybro/covpages/badge.svg)](https://yongjhih.github.io/proxybro/covpages/)
[![MCP Pages: Connect](https://img.shields.io/badge/MCP%20Pages-Connect-238636?logo=github&logoColor=white)](https://yongjhih.github.io/ai-proxy/dashboard#add-url=https%3A%2F%2Fyongjhih.github.io%2Fproxybro%2Fmcp.html)
[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

> **HTTP/HTTPS, WebSocket, and SSE debugging proxy for mobile & web developers, QA, scripts, and AI agents — with a browser App (zh-TW / en / ja / ko), CLI/HTTP API, and MCP server.**

🌐 **Docs & Hosted App**: [https://yongjhih.github.io/proxybro/](https://yongjhih.github.io/proxybro/)  
🤖 **MCP Page**: [https://yongjhih.github.io/proxybro/mcp.html](https://yongjhih.github.io/proxybro/mcp.html)  
📊 **Coverage Report (`covpages`)**: [https://yongjhih.github.io/proxybro/covpages/](https://yongjhih.github.io/proxybro/covpages/)  
📐 **Documentation**: [Goals & Requirements](docs/goals.md) · [Architecture](docs/architecture.md) · [Product Context](PRODUCT.md) · [TODO](TODO.md)

---

## Why proxybro?

- **See everything fast**: Capture HTTP, HTTPS (auto-generated local CA), WebSocket, and SSE traffic from local apps (`local:curl`, `local:Chrome`), LAN phones, and USB devices (`adb reverse`).
- **Change traffic with surgical precision**: Mock status/headers/body/delay/bandwidth/network errors, forward requests elsewhere (`forwardTo`), rewrite request headers (scheme-aware), mutate or inject stream messages, and close streams via TCP reset or WebSocket Close — scoped to **one specific phone** without affecting colleagues on the same Wi-Fi.
- **Three-surface parity**: Every view and action is available in the **Web App** (built with `shadcn/ui` & Impeccable standards, supporting **zh-TW / en / ja / ko** i18n), the **CLI / HTTP API**, and **MCP** (`/mcp` full + `/app/mcp` read-only with App view sync), backed by low-token agent recipes and [`skills/proxybro`](skills/proxybro/SKILL.md).
- **Safe by default, honest about limits**: Localhost-only listener by default, host-localhost SSRF protection for remote devices, API key + optional localhost passkey device approval, click-to-reveal secrets, fragment-only `#view=`/`#key=` on the hosted App (never written to shared origin storage), and explicit refusal instead of silent widening.

---

## Architecture & Packages

One Node.js process on port `8888`, structured as seven strictly isolated npm workspaces (cross-boundary imports fail automated tests):

| Package | Purpose |
|---|---|
| `packages/core` | Zero-dependency isomorphic domain types, i18n locales (`zh-TW`/`en`/`ja`/`ko`), URL pattern matcher, query parser, decoders, recipes, validation helpers |
| `packages/proxy` | HTTP/1.1 + HTTPS MITM proxy, WS/SSE capture, mock/forward/header/stream engines, throttling, upstream proxy, SSRF guard |
| `packages/devices` | USB (`adb reverse`) tunnel orchestration, LAN device registry, and passkey approval state |
| `packages/server` | Unified `:8888` multiplexer, `~/.proxybro` persistence, bounded 50,000-record store, `/api/*`, `/mcp`, `/app/mcp` |
| `packages/client` | Typed HTTP API & live SSE client shared by CLI, Web App, and e2e tests |
| `packages/cli` | `proxybro` CLI executable |
| `packages/web` | React + Vite + Tailwind v4 + `shadcn/ui` (Base UI) App, `zh-TW` / `en` / `ja` / `ko` i18n |

---

## Quick Start (Development)

> **Status**: Architecture, documentation, and monorepo scaffold are ready. Feature implementation follows the phased plan in [docs/architecture.md](docs/architecture.md#8-phased-implementation-plan).

```bash
# 1. Install dependencies (Node 22+)
npm install

# 2. Run typecheck, boundary tests, and unit tests
npm run typecheck
npm test

# 3. Generate LCOV coverage and update covpages
npm run test:coverage

# 4. Verify MCP Pages compliance
npm run mcp:doctor
```

### Devcontainer

Open this repository in VS Code or GitHub Codespaces using [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json). Node 22, TypeScript tooling, and port forwarding (`8888` proxy/App + `5173` Vite dev server) are preconfigured.

---

## For AI Agents

- **Local MCP**: Connect to `http://127.0.0.1:8888/mcp` (full read/write + recipes) or `http://127.0.0.1:8888/app/mcp` (read-only + open/focus views in the proxybro App).
- **CLI Skill**: Load [`skills/proxybro/SKILL.md`](skills/proxybro/SKILL.md) to drive `proxybro` via CLI and compact recipes (`failures`, `slowest`, `endpoints`, `mocks`, `changes`).
- **Static Docs MCP Page**:
  ```bash
  npx ai-proxy add https://yongjhih.github.io/proxybro/mcp.html
  ```

---

## Security & Honest Non-Protections

- **Default bind**: `127.0.0.1:8888` (local computer only).
- **Remote device isolation**: LAN devices cannot reach host-local services through proxybro and require an API key for management APIs.
- **What is NOT a protection**:
  - An approved LAN IP address can be spoofed or taken over by another host on the same network.
  - proxybro does not sandbox hostile code; future user JavaScript intercept plugins (see [TODO.md](TODO.md)) would run with the user's OS privileges.

---

## License

MIT
