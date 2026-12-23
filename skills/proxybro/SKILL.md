---
name: proxybro
description: Operate proxybro from the CLI and MCP recipes to inspect captured HTTP/HTTPS/WS/SSE traffic, scope mocks/forwards/header/stream rules to specific local/LAN/USB clients, verify mutations, and open shareable views in the proxybro App at low token cost.
---

# proxybro Agent Skill (`skills/proxybro`)

Use this skill when debugging mobile or web network traffic, reproducing QA bugs, mocking or forwarding endpoints, modifying request headers, or manipulating WebSocket/SSE streams via **proxybro**.

## Operating Rules

1. **Prefer recipes first** to keep token usage minimal: start with `failures`, `slowest`, `endpoints`, `mocks`, or `changes` instead of dumping full traffic JSON.
2. **Never widen client scope accidentally**: when acting on a single phone or app, pass explicit `--client <id>` (e.g. `local:Chrome`, `lan:192.168.1.42`, `usb:adb`). proxybro refuses empty client lists rather than applying rules to everyone.
3. **Verify every mutation**: after creating a mock, `forwardTo`, header rule, or stream rule, check the hit count and confirm the affected record shows the expected mutation entry.
4. **Respect scheme rules**: full-URL header rules with `https://` never match plain `http://`.
5. **Protect secrets**: never print raw tokens/credentials unnecessarily, and never store `#key=` from hosted App links into browser storage.

## Connection Defaults

- Default local proxy & API: `http://127.0.0.1:8888`
- Environment overrides:
  - `PROXYBRO_URL` (default `http://127.0.0.1:8888`)
  - `PROXYBRO_KEY` (required when talking to a remote/LAN proxybro instance)
- MCP endpoints:
  - Full control: `http://127.0.0.1:8888/mcp`
  - Read-only + App view control: `http://127.0.0.1:8888/app/mcp`

## Core CLI Workflows

### 1. Start proxybro (`serve` / `start` / Docker Wrapper)

```bash
proxybro serve
# Or via docker-wrapper (no host Node.js required):
./scripts/proxybro-docker serve
# Share on LAN (requires API key / Passkey for remote API calls; localhost services remain blocked):
proxybro serve --host 0.0.0.0 --port 8888
```

### 2. Run Low-Token Recipes

```bash
proxybro recipe failures
proxybro recipe slowest --limit 10
proxybro recipe endpoints
proxybro recipe mocks
proxybro recipe changes
```

### 3. Search & Inspect Traffic

```bash
# Query syntax supports terms, *, -exclusion, and body:<needle>
proxybro list "api.example.com -health body:timeout" --client lan:192.168.1.42
proxybro get <record-id>
proxybro resend <record-id> --header "x-debug: 1"
# Bulk-archive current traffic list to refocus, and purge archived items to free space
proxybro archive
proxybro delete --archived
# Pause or resume recording new traffic (forwarding & mocks stay active)
proxybro pause
proxybro resume
```

### 4. Mocks, Forward (`forwardTo`), and Request Headers

```bash
# Mock an endpoint for one specific client
proxybro mock add GET "https://api.example.com/v1/items/*" \
  --status 200 --body '{"items":[]}' --delay 150 \
  --client lan:192.168.1.42

# Pause / resume the entire mock list at once without losing per-rule states
proxybro mock disable
proxybro mock enable

# Block (simulate network error)
proxybro mock add POST "https://api.example.com/v1/checkout" --block --client lan:192.168.1.42

# Forward to staging environment while preserving query, headers, and body
proxybro mock add ALL "https://api.example.com/v2/**" \
  --forward-to "https://staging.example.com/v2/" \
  --client lan:192.168.1.42

# Put or remove a request header (scheme-aware)
proxybro header add "https://api.example.com/**" --put "x-env: content-qa" --client lan:192.168.1.42
proxybro header add "https://api.example.com/**" --remove "x-legacy-flag" --client lan:192.168.1.42
```

### 5. WebSocket & SSE Stream Rules and Disconnect Testing

```bash
# Replace, drop, delay, or reply to stream messages
proxybro stream rule add "wss://stream.example.com/**" --action drop --match "heartbeat"
proxybro stream send <record-id> --direction in --data '{"type":"maintenance"}'

# Close active stream cleanly (WS Close) or abruptly (TCP reset)
proxybro stream close <record-id> --mode tcp-reset
proxybro stream close --query "stream.example.com" --mode ws-close --code 1012 --reason "Service Restart"
```

### 6. Slow Network / Throttling Profiles

```bash
# List presets (slow-4g, fast-3g, slow-3g, edge-2g, lossy-wifi, offline)
proxybro slow list
# Enable Slow 3G or Offline mode
proxybro slow set slow-3g
proxybro slow set offline
# Custom latency & bandwidth
proxybro slow custom --name "Elevator" --latency 900 --down 32000 --up 16000
# Restore normal speed
proxybro slow off
```

### 7. Failover Relay to Peer Proxy Servers

```bash
# Inspect current failover relay settings
proxybro relay list
# Add a backup peer proxy server and enable relay on network error or 5xx
proxybro relay add "Staging Proxy" http://192.168.1.50:8888 --on-5xx
# Toggle relay on/off or remove a target
proxybro relay enable --on-5xx
proxybro relay disable
proxybro relay remove <target-id>
```

### 8. Simulated Traffic Generator (Verification)

```bash
# Send 1 round of diverse simulated traffic (gzip, brotli, 404, 503, slow, Protobuf, SSE, WS)
proxybro sim
# Send multiple rounds or continuous stream every 3s
proxybro sim --rounds 3
proxybro sim --interval 3000
```

### 8. USB & LAN Device Management

```bash
proxybro device list
proxybro device usb-reverse --port 8888
```
