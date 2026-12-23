# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

npm workspaces + TypeScript (Node 22), React + Vite + Tailwind v4 + shadcn/ui (Base UI), static build served both by the local Node proxy (port 8888) and hosted on GitHub Pages (`docs/`).

## Users

- **Mobile and web developers** debugging live apps: inspecting what an app sent, what came back, why a request or stream failed, and resending edited requests.
- **QA engineers** testing builds: forcing errors, empty states, slow networks, server pushes, or dropped connections without backend changes or new app builds.
- **App + backend joint testers**: forwarding chosen requests to alternate environments/paths (`forwardTo`) and injecting environment-routing headers (`x-env: content-qa`) scoped strictly to a single test device on a shared network.
- **AI agents** working on behalf of developers or QA: finding requests, installing mocks, verifying mock hits, and deep-linking or focusing views in the open App at minimal token cost.
- **Automated e2e test suites** driving proxy rules and assertions programmatically over the HTTP API.

## Product Purpose

proxybro is a local-first HTTP/HTTPS, WebSocket, and SSE debugging proxy for mobile and web developers and QA — in the spirit of Charles and Proxyman — with a browser-based App UI, full CLI/HTTP API, and MCP server. It captures and decrypts traffic across local apps, LAN devices, and USB phones (`adb reverse`), and lets humans, scripts, and AI agents inspect and precisely modify traffic without touching app or backend code.

Success means:
1. Finding any request across all local, LAN, and USB clients in seconds.
2. Applying targeted mocks, forwards, header rules, stream rules, throttling, or stream closes to the exact client under test without side effects on colleagues' devices.
3. Every view and action works identically across three surfaces — the Web App, CLI/HTTP API, and MCP — plus a CLI skill for agents, with every modification transparently recorded on the affected traffic record.

## Positioning

- **Three-surface parity by contract**: Every capability is first-class in the Web App, CLI/HTTP API, and MCP (`/mcp` full, `/app/mcp` read-only + App view control), backed by low-token agent recipes and `skills/proxybro`.
- **Single-process, cross-OS, zero-host-leak**: One Node.js process on port `8888`, runnable anywhere (local, devcontainer, container, or hosted App on GitHub Pages talking to the local proxy with `#view=` / `#key=` never leaving the client or entering shared origin storage).
- **Full CJK + English localization**: First-class i18n in Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`).

## Operating Context

- Local workstation running macOS, Linux, or Windows (Node 22 + modern browser), plus devcontainer and container environments.
- Shared office Wi-Fi networks with multiple developers' phones and simulators alongside USB-tethered Android devices (`adb reverse`).
- Hosted static documentation and App on GitHub Pages (`https://yongjhih.github.io/proxybro/`) with MCP Pages (`mcp.html`) and `covpages` test coverage reports.
- Persistent user state stored solely under `~/.proxybro` (generated CA, settings, mocks, persistent hit counts); never modifies user system files unasked.

## Capabilities and Constraints

- **Capture & decode**: HTTP/1.1 toward clients (clients fall back cleanly), HTTPS MITM via first-run generated CA, WebSocket, SSE; gzip/brotli/zstd decompression; schema-less protobuf inspection; base64 decoding; timing breakdown (waiting/downloading); client attribution (`local:<app>`, LAN IP, USB `adb reverse`); resend (original or edited, attributed to original client).
- **Find & keep**: Query bar (`terms`, `*`, `-exclusion`, `body:`), filter chips (status class, method, type, kind), host/client/stream/mock/rule sidebar narrowed by picked clients and timeline range, archive (hide) vs explicit delete, bounded 50,000-record retention and 10 MB body cap, shareable URL view state (`?q=` locally, `#view=` hosted).
- **Traffic manipulation**: Mocks (`*`, `**`, host/any-host, exact query; status, headers, body, delay, bandwidth, network-error block, toggle, persistent hit counts, per-client scoping, 1-click from capture, inline edit); `forwardTo` (map remote); ordered scheme-aware request header put/remove rules; stream rules (replace, drop, delay, reply, inject); stream close (TCP reset vs WebSocket Close with code/reason, by ID or search); slow network profiles; per-host upstream proxy (always or fallback).
- **Security & honesty**: Localhost-only listener by default; remote clients blocked from reaching host localhost services via proxy and require API key; optional passkey device approval strictly via localhost App; link keys travel after `#` and never enter shared origin storage (`localStorage`/`sessionStorage`/`IndexedDB`/`cookie`); captured secrets masked on screen until clicked; no credentials/tokens/internal hostnames in git history; explicit refusal of unsupported or malformed inputs, no silent widening on empty/malformed scopes or older servers.
- **Supply chain**: Organization-registry installable dependencies only; no vendored workarounds for refused packages; CI checks lockfile fetchability, `npm audit`, OSV, gitleaks, and semgrep.
- **Architecture constraints**: One Node process on port `8888`; strict 7-package workspace (`core`, `proxy`, `devices`, `server`, `client`, `cli`, `web`) where `core` has zero dependencies and runs in browser + Node, `devices` owns USB (`adb reverse`) & LAN device discovery/approval, and cross-boundary imports fail automated tests; proxybro-native naming; every change tested (regression test first for bugs).
- **Explicit non-goals (for now)**: HTTP/2 & HTTP/3 toward clients; in-app debug server bridges (out of scope); user JS intercept plugins (documented in `TODO.md`); distinguishing multiple phones on one USB connection (`TODO.md`); hostile-code sandboxing or defense against an attacker already on the same network.
- **Internationalization (i18n)**: Web App, README, and docs site in Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`).

## Brand Commitments

- Name: **proxybro** (original naming throughout; no names borrowed from other proxy products for concepts proxybro defines).
- UI component library: **shadcn/ui** (Base UI primitives + Tailwind CSS v4).
- Design standard: **Impeccable** compliance across Web App (Operate mode) and docs/landing surfaces.

## Evidence on Hand

- Authoritative product brief provided in user request (recorded in `docs/goals.md`).
- No pre-existing codebase, logos, benchmarks, or customer testimonials; future surfaces must not fabricate commercial claims or unverified metrics.

## Product Principles

1. **Three-way parity**: No feature is complete until App, CLI/HTTP API, MCP, and `skills/proxybro` all expose it.
2. **Honesty over convenience**: Refuse unsupported capabilities and invalid scopes explicitly; never silently widen a rule; document non-protections candidly.
3. **Traceable mutations**: Every traffic record visibly states what proxybro changed, by which rule, and to what.
4. **Safe by default, candid about limits**: Protect localhost and secrets automatically, keep tokens out of shared web storage, and document threat boundaries plainly.
5. **Fast at scale**: Stay responsive at 50,000 records and live streaming traffic by batching and bounding all traffic-proportional work.

## Accessibility & Inclusion

- Full keyboard navigation across panes, traffic table, filters, and detail inspectors.
- Responsive phone-browser support (one pane at a time).
- 4-language i18n across App and documentation: Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`).
- Masked secrets with accessible click/keyboard reveal controls.
