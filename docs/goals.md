# proxybro: Goals and Requirements

A brief for anyone — person or AI agent — building or changing **proxybro**. It says what proxybro is for, who uses it, what it must do, and what it must never do. The [README](../README.md) says how to use it; [docs/architecture.md](./architecture.md) says how it is built. When a change fits this brief and the code disagrees, the brief is the intent; when the brief is wrong, change it in the same PR.

## What proxybro is

An HTTP/HTTPS debugging proxy for mobile and web developers and QA, in the spirit of Charles and Proxyman, with its UI (the **proxybro App**) in a browser. It records the traffic of browsers, simulators, phones, and command-line tools, decrypts HTTPS with its own CA, and answers chosen requests with mocks. Everything it does is available to people (the App), to scripts (CLI, HTTP API), and to AI agents (MCP, a skill).

## Who uses it, for what

- **A developer debugging an app**: what did the app send, what came back, why did it fail.
- **QA testing a build**: force an error, an empty list, a slow network, a server push, or a dropped connection, without a backend change or a new app build.
- **A joint test between app and backend**: point one request at another environment or a new path while the backend is not ready (`forwardTo`), add a header only the test server understands (`x-env: content-qa`), for one phone only.
- **An AI agent working for one of them**: find the request, mock it, check the mock fired, show the person the view, all from tools, at little token cost.
- **e2e tests** driving it from case files over the HTTP API.

## Goals

1. **See everything an app does on the network, fast.** One list for every client; find a request in seconds by url, status, method, type, client, time, or a word in a body.
2. **Change what the app gets, without touching the app or the server.** Mock, block, delay, slow down, forward elsewhere, change request headers, push or drop stream messages, close a stream.
3. **Aim each change at exactly what is being tested.** A mock or header rule can act on one client (the phone under test), not on a colleague's phone on the same Wi-Fi.
4. **Every view and every action is reachable three ways**: the App, the CLI/HTTP API, and MCP. A feature is not done until all three (and the skill) have it.
5. **Safe by default on a shared network**, and honest about what it cannot protect.
6. **One program, any OS**: Node.js and a browser; also a macOS app, a container, a devcontainer, and a hosted copy of the App on the docs site that connects to the local proxy.

## Functional requirements

### Capture and read

- HTTP, HTTPS (decrypted with proxybro's CA, generated on first run), WebSocket, and Server-Sent Events (SSE). HTTP/1.1 toward clients (every client falls back to it).
- Clients: this computer's apps (told apart by app, `local:curl`, `local:Chrome`), devices on the network (by address), and phones over USB (`adb reverse`).
- Each record: request and response headers and bodies (decoded: gzip, brotli, zstd; protobuf read without a schema; base64 messages decoded), timing (waiting and downloading), client, and what proxybro did to it (mocked, forwarded, headers changed, stream rule, closed).
- Streams: every message, both directions, as it flows.
- A request can be sent again (as it was, or edited); a resend counts as its original's client.

### Find and keep

- Filter box (`terms`, `*`, `-exclusion`, `body:`), chips (status class, method, type, kind), a host list, a client list, a time range on the overview timeline. The sidebar (hosts, streams, mocks, rules) narrows with the picked clients and the time range.
- Archive hides without deleting; delete is explicit. A bounded number of records kept (default `50,000`), bodies kept up to `10 MB`.
- A view is a link: the filters and the selected request are in the address (`?q=…` on proxybro's own page, `#view=…` on the hosted one, which is never sent to the static host).

### Change the traffic

- **Mocks** by method and url pattern (`*` one segment, `**` any, a host or any host, an exact query): status, headers, body, delay, bandwidth, block (fail like a network error), on/off, hit counts that survive a restart. For every client or chosen clients. Made from a captured response in one click; edited in place.
- **Forward instead of answering (`forwardTo`)**: sends the request on to another path or server with its query, headers, and body; the app gets that server's real response.
- **Request header rules**: put or remove a header on matching requests, in order, for every client or chosen clients; a full url's scheme counts (an `https` rule never touches plain `http`).
- **Stream rules**: replace, drop, delay, or reply to stream messages; send a message to either side.
- **Close a stream** to test reconnecting: dropped (a TCP reset, as a lost network) or a WebSocket Close with a code and reason (as the server would), by id or by search.
- **Slow network profiles**; an **upstream proxy** (always, or as a fallback, per host).

### For agents & AI Chat

- MCP at `/mcp` (everything) and `/app/mcp` (read-only, plus showing views in the open App).
- Built-in **AI Chat** inside the proxybro App (composed with `shadcn/ui` chat primitives: `MessageScroller`, `Message`, `Bubble`, `Marker`, `Trace`, `CodeBlock`, `InputGroup`) that executes proxybro recipes, traffic queries, quick mock creation, view focus, and one-click `ai-proxy` MCP Pages connection.
- Recipes: common questions (failures, slowest, endpoints, mocks, what changed) answered in one call as a short table, not pages of JSON.
- A skill (`skills/proxybro`) that teaches an agent the CLI.

## Non-functional requirements

### Security

- Listens on this computer (`127.0.0.1`) by default.
- Devices on the network cannot reach this computer's own services through the proxy.
- Non-loopback clients connecting to the proxy server (including mobile/tablet browsers operating the proxybro Web App remotely) must authenticate via **Mutual Passkey Pairing** (both the proxy server host loopback App and the remote client present WebAuthn Passkey confirmations + 6-digit verification code) or configured auth policy.
- Remote client **write operations** (creating/updating/deleting mocks, header rules, stream rules, resending, archiving/deleting records, closing/injecting streams) require a fresh **Client Passkey re-verification** (configurable grace window in Settings).
- **Security management writes** (Passkey policies, revoking remote sessions, device approval) on loopback still require **Host Passkey verification**; non-loopback security management writes are never accepted directly and can only proceed via **Mutual Passkey approval** (Client Passkey + loopback Host Passkey confirmation).
- A key or paired session token travels in memory / `#` fragment (`history.state`), never in storage the hosted page's origin shares (`localStorage`, `sessionStorage`, `IndexedDB`, `document.cookie`).
- No credential, token, or internal host name in the repository or its history.
- Captured secrets are hidden on screen until clicked.

### Honesty

- Never claim more than is true: a scan exception has a reason and an end date; the docs say what is not a protection (an approved IP can be taken over; plugins would run with the user's rights).

### No silent widening

- Input that would quietly mean "everything" (an empty client list from a typo, an older proxybro that would drop a field) is refused, not accepted.

### Supply chain

- Dependencies install from the organization's registry.
- A version the registry refuses is replaced or removed, never fetched around the policy (no vendored copies of refused packages, no reliance on a cache from before the block).
- The security scan checks every locked package is still fetchable, plus `npm audit`, OSV, `gitleaks`, and `semgrep`.

### Performance

- The App stays responsive with `50,000` records and live traffic; work that grows with traffic is batched or bounded.

### Accessibility, Foldables, Tablets, and Phones

- The App works with a keyboard and adapts cleanly across **Desktop**, **Surface Duo / dual-screen foldables** (`viewport-segments` hinge-aware split), **Tablets** (2-pane split with toggleable scope drawer), and **narrow phone screens** (single pane at a time with thumb-friendly bottom navigation for Scope, Traffic, Inspector, and AI Chat).

### Languages (i18n)

- The App, README, and docs site support **Traditional Chinese (`zh-TW`)**, **English (`en`)**, **Japanese (`ja`)**, and **Korean (`ko`)**.

## Constraints on how it is built

- One Node process, one port (`8888`); packages `core` (no dependencies, runs in the browser too), `proxy`, `devices`, `server`, `client`, `cli`, `web`; an import that crosses these lines fails a test.
- Every change has tests; a bug fix has a test that failed before it. CI runs the tests and the security scan on a self-hosted runner, in a sandbox.
- Names are proxybro's own (no names borrowed from other products for what proxybro defines).
- Settings and mocks persist in `~/.proxybro`; nothing of the user's is changed without being asked.

## Not goals (for now)

- HTTP/2 and HTTP/3 toward clients (HTTP/1.1 is offered, and every client falls back).
- In-app debug server bridges (not in scope).
- Running user JavaScript on traffic: designed in [TODO.md](../TODO.md) (intercept plugins), not built.
- Telling several phones on one USB connection apart: in [TODO.md](../TODO.md).
- A sandbox against hostile code, or a defense against someone already on the same network.

## How to tell it is done

- The person can do it in the App, an agent can do it over MCP, a script can do it with the CLI or HTTP API, and the skill and README say how.
- It is tested, including the case that would have broken it, and checked by hand in a browser or on a device when it is UI or traffic.
- What it changes in a record is visible in that record (what was changed, by which rule, to what).
