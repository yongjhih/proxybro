# proxybro Dev Container

Open this repository in **VS Code** (`Dev Containers: Reopen in Container`) or **GitHub Codespaces** for a preconfigured Node.js 22 + TypeScript development environment.

## Included

- Node.js 22 (`mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm`)
- Git and GitHub CLI (`gh`)
- Pre-forwarded ports:
  - `8888`: proxybro single-port proxy, HTTP API, MCP (`/mcp`, `/app/mcp`), and built App
  - `5173`: Vite dev server for `packages/web`
- Automatic `npm install && npm run build` on container creation

## Useful Commands

```bash
npm run typecheck
npm test
npm run test:coverage
npm run dev:web
```
