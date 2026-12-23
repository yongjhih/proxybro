# proxybro

[English](README.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Coverage](https://yongjhih.github.io/proxybro/covpages/badge.svg)](https://yongjhih.github.io/proxybro/covpages/)
[![Gitleaks](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml)
[![MCP Pages: Connect](https://img.shields.io/badge/MCP%20Pages-Connect-238636?logo=github&logoColor=white)](https://yongjhih.github.io/ai-proxy/dashboard#add-url=https%3A%2F%2Fyongjhih.github.io%2Fproxybro%2Fmcp.html)
[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

> **HTTP/HTTPS, WebSocket, and SSE debugging proxy for mobile & web developers, QA, scripts, and AI agents — with a browser App (zh-TW / en / ja / ko), CLI/HTTP API, and MCP server.**

🌐 **Docs & Hosted App**: [https://yongjhih.github.io/proxybro/](https://yongjhih.github.io/proxybro/)  
🤖 **MCP Page**: [https://yongjhih.github.io/proxybro/mcp.html](https://yongjhih.github.io/proxybro/mcp.html)  
📊 **Coverage Report (`covpages`)**: [https://yongjhih.github.io/proxybro/covpages/](https://yongjhih.github.io/proxybro/covpages/)  
📐 **Documentation**: [Goals & Requirements](docs/goals.md) · [Architecture](docs/architecture.md) · [Mobile Server Blueprint](docs/mobile-server.md) · [Product Context](PRODUCT.md) · [TODO](TODO.md)

---

## Why proxybro?

- **See everything fast**: Capture HTTP, HTTPS (auto-generated local CA), WebSocket, and SSE traffic from local apps (`local:curl`, `local:Chrome`), LAN phones, and USB devices (`adb reverse`).
- **Change traffic with surgical precision**: Mock status/headers/body/delay/bandwidth/network errors, forward requests elsewhere (`forwardTo`), rewrite request headers (scheme-aware), mutate or inject stream messages, and close streams via TCP reset or WebSocket Close — scoped to **one specific phone** without affecting colleagues on the same Wi-Fi.
- **Three-surface parity**: Every view and action is available in the **Web App** (built with `shadcn/ui` & Impeccable standards, supporting **zh-TW / en / ja / ko** i18n), the **CLI / HTTP API**, and **MCP** (`/mcp` full + `/app/mcp` read-only with App view sync), backed by low-token agent recipes and [`skills/proxybro`](skills/proxybro/SKILL.md).
- **Safe by default, honest about limits**: Localhost-only listener by default, host-localhost SSRF protection for remote devices, API key + optional localhost passkey device approval, click-to-reveal secrets, fragment-only `#view=`/`#key=` on the hosted App (never written to shared origin storage), and explicit refusal instead of silent widening.

---

## Architecture & Packages

One Node.js process on port `8888`, structured as nine strictly isolated npm workspaces (cross-boundary imports fail automated tests):

| Package | Purpose |
|---|---|
| `packages/core` | Zero-dependency isomorphic domain types, i18n locales (`zh-TW`/`en`/`ja`/`ko`), URL pattern matcher, query parser, decoders, recipes, Workbench interpolation/assertions/cURL, validation helpers |
| `packages/proxy` | HTTP/1.1 + HTTPS MITM proxy, WS/SSE capture, mock/forward/header/stream engines, throttling, upstream proxy, SSRF guard |
| `packages/devices` | USB (`adb reverse`) tunnel orchestration, LAN device registry, and passkey approval state |
| `packages/workbench` | Postman-style API Workbench engine: Collections & Environments store, request/collection runner with variable chaining & SSRF guard, Postman v2.1 / OpenAPI 3 / cURL importer, AI Agent Skills (`/gen-tests`, `/parameterize`, `/diagnose`, `/to-mock`) |
| `packages/server` | Unified `:8888` multiplexer, `~/.proxybro` persistence, bounded 50,000-record store, `/api/*`, `/api/workbench/*`, `/mcp`, `/app/mcp` |
| `packages/client` | Zero-React typed HTTP API, live SSE, loopback port discovery, WebAuthn Passkey helpers, and offline sample fixtures shared by CLI, Web, Mobile WebView, and e2e tests |
| `packages/cli` | `proxybro` CLI executable |
| `packages/ui` | Reusable React + Tailwind v4 + `shadcn/ui` (Base UI) components, Vim Mode, Shiki highlighting, 4-language i18n, and `HostBridge` shared across Web, Desktop, and Mobile WebView |
| `packages/web` | Thin Vite entry shell wiring `@proxybro/ui` + `@proxybro/client` for local `:8888` and hosted GitHub Pages (`docs/app/`) |

---

## Quick Start

### Option A: macOS App (`.dmg`, Zero Prerequisites)

Download the latest self-contained macOS `.dmg` (bundled with Node.js 22) from [GitHub Releases](https://github.com/yongjhih/proxybro/releases/latest), drag `proxybro.app` to Applications, and double-click — it starts the local proxy (auto-hopping ports if `8888` is occupied) and opens the local browser Web App automatically.

Verify the downloaded `.dmg` signature & provenance:

```bash
# 1. Verify maintainer SSH signature (.sha256.sig) + SHA-256 checksum
ssh-keygen -Y verify -f ALLOWED_SIGNERS -I yongjhih -n file \
  -s proxybro-v0.1.1-macos-arm64.dmg.sha256.sig < proxybro-v0.1.1-macos-arm64.dmg.sha256 && \
  shasum -a 256 -c proxybro-v0.1.1-macos-arm64.dmg.sha256

# 2. Verify GitHub Build Provenance Attestation (Sigstore) for CI-built releases
gh attestation verify proxybro-v0.1.1-macos-arm64.dmg -R yongjhih/proxybro
```

### Option B: Docker Wrapper CLI (Zero Host Node.js)

Install [`scripts/proxybro-docker`](scripts/proxybro-docker) into your `PATH` to run `proxybro serve` and every CLI command through Docker (automatically persists `~/.proxybro`, hops busy host ports, and opens the browser Web App):

```bash
curl -fsSL https://raw.githubusercontent.com/yongjhih/proxybro/main/scripts/proxybro-docker \
  -o /usr/local/bin/proxybro && chmod +x /usr/local/bin/proxybro

proxybro serve
# Client subcommands work seamlessly against the running host/container server:
proxybro status
proxybro recipe failures
```

### Option C: From Source (Node.js 22+)

```bash
git clone https://github.com/yongjhih/proxybro.git
cd proxybro
npm install && npm run build

# Start proxybro (alias: `proxybro start`) — auto-opens http://localhost:8888/
npm run serve
# Headless mode (no Web App UI endpoints — proxy, /ca, /api/*, and /mcp stay active):
node packages/cli/dist/index.js serve --no-ui
# Custom port / LAN bind:
node packages/cli/dist/index.js serve [--port 8888] [--host 127.0.0.1]

# Development checks
npm run typecheck && npm run test:coverage && npm run mcp:doctor
```

### Devcontainer

Open this repository in VS Code or GitHub Codespaces using [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json). Node 22, TypeScript tooling, and port forwarding (`8888` proxy/App + `5173` Vite dev server) are preconfigured.

---

## For AI Agents

### Direct `mcp add` (No CLI or Skill Installation Required)

Once `proxybro` is running (`npm run serve` or the macOS `.dmg` app), any MCP-compatible AI agent can control the proxy server directly over Streamable HTTP MCP — **you do NOT need to install the `proxybro` CLI or `skills/proxybro`**:

```bash
# Claude Code
claude mcp add --transport http proxybro http://127.0.0.1:8888/mcp

# Codex CLI
codex mcp add proxybro --url http://127.0.0.1:8888/mcp

# Gemini CLI
gemini mcp add --transport http proxybro http://127.0.0.1:8888/mcp
```

- Full read/write + recipes: `http://127.0.0.1:8888/mcp` (MCP `initialize` automatically supplies operating instructions for low-token recipes, client-scoped mocks, pause/resume capture, and stream controls).
- Read-only + open/focus views in the browser App: `http://127.0.0.1:8888/app/mcp`.
- *(Optional)* **CLI Skill**: Load [`skills/proxybro/SKILL.md`](skills/proxybro/SKILL.md) if you prefer driving `proxybro` from shell commands.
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
