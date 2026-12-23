# Design System — proxybro

<!-- impeccable:design-schema 1 -->

Derived from the shipped `packages/web` implementation (`src/index.css`, `components.json`, `src/App.tsx`, `src/components/*`) and `docs/index.html`.

## Mode & Visual Direction

- **Surface Mode**: **Operate** (`packages/web`) and **Read** (`docs/index.html`).
- **Primitive System**: `shadcn/ui` (`base-nova`, `@base-ui/react` primitives) + **Tailwind CSS v4** (`@theme inline`) + `lucide-react` icons in a single consistent stroke weight.
- **Visual Strategy**: Restrained cool blueprint-slate neutrals (`oklch`) with clear tonal layer separation between the navigation/scope rail (`--sidebar`), main content canvas (`--background`), and elevated inspector/card surfaces (`--card`), anchored by a single engineering cobalt primary accent (`--primary`).
- **Signature Operate Move**: **Overview Timeline + Scope Scrubber** (`src/components/TimelineOverview.tsx`) docked directly above the virtualized traffic stream, showing 48 time-bucketed traffic density bars colored by error/mutation/normal state; selecting a range narrows both the virtualized traffic table and the sidebar counts simultaneously.

## Color Tokens (`packages/web/src/index.css`)

| Role | CSS Variable | Light (`oklch`) | Dark (`oklch`) | Usage |
|---|---|---|---|---|
| Canvas | `--background` | `oklch(0.985 0.004 250)` | `oklch(0.155 0.014 254)` | App workspace ground |
| Ink | `--foreground` | `oklch(0.19 0.02 252)` | `oklch(0.94 0.008 250)` | Primary text |
| Shell Rail | `--sidebar` | `oklch(0.958 0.008 250)` | `oklch(0.128 0.014 254)` | Top toolbar & left scope rail |
| Elevated Panel | `--card` | `oklch(1 0 0)` | `oklch(0.18 0.015 254)` | Inspector, timeline bar, filter strip |
| Primary Accent | `--primary` | `oklch(0.49 0.19 258)` | `oklch(0.66 0.17 254)` | Primary CTA, active client/host selection, focus |
| Muted Text | `--muted-foreground` | `oklch(0.47 0.02 252)` | `oklch(0.68 0.018 252)` | Secondary metadata, timestamps, host prefix |
| Border | `--border` | `oklch(0.885 0.012 250)` | `oklch(0.27 0.018 254)` | 1px hairlines between panes and rows |
| Status 2xx | `--status-ok` | `oklch(0.52 0.15 155)` | `oklch(0.72 0.15 155)` | Successful HTTP responses & connected indicator |
| Status 3xx | `--status-redirect` | `oklch(0.52 0.14 235)` | `oklch(0.72 0.14 235)` | Redirect responses |
| Status 4xx | `--status-warn` | `oklch(0.58 0.16 68)` | `oklch(0.78 0.15 75)` | Client errors & offline preview badge |
| Status 5xx / Err | `--status-err` | `oklch(0.54 0.21 25)` | `oklch(0.69 0.19 25)` | Server/network failures & destructive actions |
| Mutation Accent | `--mutation` | `oklch(0.51 0.17 295)` | `oklch(0.74 0.16 295)` | Records mutated by mocks, forwards, headers, or stream rules |

## Typography & Browser Surfaces

- **UI Stack**: System CJK-aware sans (`-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", "Noto Sans JP", "Noto Sans KR", Roboto, sans-serif`) for crisp rendering across `zh-TW`, `en`, `ja`, and `ko`.
- **Data & Code**: Monospace reserved strictly for HTTP status codes, methods, URLs, header key/value pairs, JSON/Protobuf/Base64 bodies, rule IDs, and timings.
- **Tabular Numerals**: `.tabular-nums` (`font-variant-numeric: tabular-nums`) applied to status codes, latencies (`ms`), byte sizes, hit counts, and sidebar counts.
- **Themed Browser Surfaces**: Palette-tinted `::selection`, `caret-color: var(--primary)`, `text-underline-offset: 3px`, thin custom scrollbars, and `focus-visible` rings (`--ring`).

## Layout, Density & Responsive Rules

- **Desktop (`>= 1280px`)**: 3-pane full-viewport shell (`h-dvh overflow-hidden`) — fixed `w-56` scope sidebar | flexible center column (Overview Timeline + virtualized 38px-row Traffic Table) | `w-[440px] xl:w-[480px]` right pane switching cleanly between **Inspector** and **AI Chat**.
- **Surface Duo / Dual-Screen Foldables (`@media (horizontal-viewport-segments: 2)` & `(vertical-viewport-segments: 2)`)**: Uses CSS `env(viewport-segment-width 0 0)` and `env(viewport-segment-left 1 0)` with a dedicated hinge spacer (`.proxybro-duo-hinge`) so traffic list sits on screen 0 and Inspector / AI Chat sit on screen 1 with zero content obscured by the physical hinge.
- **Tablet (`768px .. 1279px`)**: 2-pane workspace (Timeline + Traffic Table on left, Inspector / AI Chat on right) with a toolbar-toggled slide-over Scope sidebar.
- **Narrow Phone (`< 768px`, down to `320px`)**: Single-pane view switched via a thumb-friendly 4-tab bottom navigation bar (`Scope` / `Traffic` / `Inspector` / `AI Chat`) with `env(safe-area-inset-bottom)` padding and zero horizontal overflow.
- **AI Chat (`src/components/AiChatPane.tsx`)**: Composed strictly with `shadcn/ui` chat primitives (`MessageScroller`, `Message`, `Bubble`, `Marker`, `Trace`, `CodeBlock`, `InputGroup`) — never hand-rolled bubbles or raw scroll containers.
- **Passkey Dialogs (`src/components/PasskeyDialogs.tsx`)**: Host loopback approval popup (auto-triggered via SSE `pair_request` with 6-digit verification code), Remote mutual Passkey pairing dialog, and automatic Write Passkey re-verification prompt. Security settings in `RuleDrawer` lock read-only with an explicit warning banner whenever accessed from a non-loopback client.
- **Scale & Performance**: Fixed-height windowing (`ROW_HEIGHT = 38`, `OVERSCAN = 12`) + 100ms batched SSE upserts keep frame times smooth at 50,000 records.
- **Keyboard Navigation**: `/` focuses the filter input; `j`/`k` and `ArrowDown`/`ArrowUp` step through captured records.

## Security & i18n UI Contracts

- **Secret Masking**: Headers matched by `isSensitiveHeader()` (`Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, etc.) render masked via `maskSecretValue()` with an explicit accessible toggle button (`EyeIcon` / `EyeOffIcon`) per header.
- **4-Language i18n**: Runtime switcher supporting `zh-TW` (繁體中文), `en` (English), `ja` (日本語), and `ko` (한국어) with full key-parity tested in `packages/web/tests/web.test.ts`.
- **Zero Anti-Patterns**: Verified `[]` (0 findings) via `impeccable detect --json packages/web/src docs/index.html`.
