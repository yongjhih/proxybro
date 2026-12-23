# proxybro

[English](README.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Coverage](https://yongjhih.github.io/proxybro/covpages/badge.svg)](https://yongjhih.github.io/proxybro/covpages/)
[![Gitleaks](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml)
[![MCP Pages: Connect](https://img.shields.io/badge/MCP%20Pages-Connect-238636?logo=github&logoColor=white)](https://yongjhih.github.io/ai-proxy/dashboard#add-url=https%3A%2F%2Fyongjhih.github.io%2Fproxybro%2Fmcp.html)
[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#授權條款)

> **專為行動與網頁開發者、QA、自動化腳本與 AI Agent 打造的 HTTP/HTTPS、WebSocket、SSE 除錯代理 — 具備瀏覽器 App（支援中／英／日／韓 i18n）、CLI/HTTP API 與 MCP 伺服器。**

🌐 **文件與託管版 App**：[https://yongjhih.github.io/proxybro/](https://yongjhih.github.io/proxybro/)  
🤖 **MCP Page**：[https://yongjhih.github.io/proxybro/mcp.html](https://yongjhih.github.io/proxybro/mcp.html)  
📊 **測試覆蓋率報告 (`covpages`)**：[https://yongjhih.github.io/proxybro/covpages/](https://yongjhih.github.io/proxybro/covpages/)  
📐 **專案文件**：[目標與需求](docs/goals.md) · [系統架構](docs/architecture.md) · [產品脈絡](PRODUCT.md) · [待辦規劃](TODO.md)

---

## 核心特色

- **快速看見所有網路行為**：統一收錄本機程式（`local:curl`、`local:Chrome`）、區網手機與 USB 裝置（`adb reverse`）的 HTTP、HTTPS（首次執行自動產生本機 CA）、WebSocket 與 SSE 流量。
- **精準修改測試流量**：支援 Mock（狀態碼、標頭、內容、延遲、限速、斷線錯誤、重啟保留命中次數）、轉發（`forwardTo`）、依序且區分協定（`http`/`https`）的請求標頭規則、串流訊息規則（替換、丟棄、延遲、回覆、主動推送），以及模擬斷線（TCP reset 或 WebSocket Close）——可精準鎖定**單一測試手機**，不影響同 Wi-Fi 的同事裝置。
- **三端一致與四語系 i18n**：所有檢視與操作皆同步支援 **Web App**（採用 `shadcn/ui` 與 Impeccable 規範，支援繁體中文／英文／日文／韓文）、**CLI / HTTP API** 與 **MCP**（`/mcp` 完整權限、`/app/mcp` 唯讀與 App 畫面導覽），並提供低 Token 消耗的 Agent Recipes 與 [`skills/proxybro`](skills/proxybro/SKILL.md)。
- **預設安全、誠實揭露邊界**：預設僅監聽本機 `127.0.0.1`、禁止區網裝置透過代理存取本機服務、API 金鑰保護與可選的本機 Passkey 裝置核准、畫面上的敏感資訊點擊才顯示、託管版頁面連結金鑰與檢視狀態僅存於 `#` 後且絕不寫入同源瀏覽器儲存空間，並嚴格拒絕會導致「靜默擴大作用範圍」的錯誤輸入。

---

## 系統架構與套件分層

單一 Node.js 程序、單一埠號（`8888`），劃分為八個嚴格隔離的 npm workspaces（跨邊界匯入會直接讓測試失敗）：

| 套件 | 職責 |
|---|---|
| `packages/core` | 零外部依賴、瀏覽器與 Node 共用的核心型別、四語系（`zh-TW`/`en`/`ja`/`ko`）語系工具、URL 模式比對、篩選查詢解析、解碼器、Recipes 與驗證工具 |
| `packages/proxy` | HTTP/1.1 + HTTPS MITM 代理、WS/SSE 攔截、Mock/轉發/標頭/串流引擎、弱網限速、上游代理與本機 SSRF 防護 |
| `packages/devices` | USB (`adb reverse`) 通道管理、區網裝置清單與 Passkey 核准狀態 |
| `packages/server` | 單一 `:8888` 多工伺服器、`~/.proxybro` 持久化、上限 50,000 筆記錄儲存、`/api/*`、`/mcp`、`/app/mcp` |
| `packages/client` | 零 React 依賴的型別安全 HTTP API、SSE、loopback 自動跳號探索、WebAuthn Passkey 與離線瀏覽資料（共用於 CLI、Web、Mobile WebView 與 e2e） |
| `packages/cli` | `proxybro` 命令列工具 |
| `packages/ui` | 可重用 React + Tailwind v4 + `shadcn/ui` (Base UI) 介面元件、Vim 模式、Shiki 高亮、四語系 i18n 與 `HostBridge`（共用於 Web、桌面與行動端 WebView） |
| `packages/web` | 薄殼 Vite 入口，將 `@proxybro/ui` 與 `@proxybro/client` 打包為本機 `:8888` 與託管版 GitHub Pages App |

---

## 快速開始（開發環境）

> **目前進度**：已完成架構規劃、文件與 Monorepo 專案骨架。功能開發將依照 [docs/architecture.md](docs/architecture.md#8-phased-implementation-plan) 的分階段計畫推進。

```bash
# 1. 安裝相依套件（需 Node 22+）
npm install

# 2. 執行型別檢查、邊界測試與單元測試
npm run typecheck
npm test

# 3. 產生 LCOV 測試覆蓋率報告
npm run test:coverage

# 4. 驗證 MCP Pages 合規性
npm run mcp:doctor
```

### Devcontainer 開發容器

可直接在 VS Code 或 GitHub Codespaces 開啟 [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json)，已預先配置 Node 22、TypeScript 開發工具與埠號轉發（`8888` 代理/App 與 `5173` Vite 開發伺服器）。

---

## 給 AI Agent 使用

- **本機 MCP**：連線至 `http://127.0.0.1:8888/mcp`（完整操作與 Recipes）或 `http://127.0.0.1:8888/app/mcp`（唯讀查詢並可切換本機開啟的 proxybro App 畫面）。
- **CLI Skill**：載入 [`skills/proxybro/SKILL.md`](skills/proxybro/SKILL.md)，讓 Agent 透過 CLI 與低 Token Recipes（`failures`、`slowest`、`endpoints`、`mocks`、`changes`）操作。
- **靜態文件 MCP Page**：
  ```bash
  npx ai-proxy add https://yongjhih.github.io/proxybro/mcp.html
  ```

---

## 安全性與誠實揭露的非保護範圍

- **預設監聽**：`127.0.0.1:8888`（僅本機）。
- **區網隔離**：區網裝置無法透過 proxybro 存取本機服務，且存取管理 API 必須提供 API 金鑰。
- **明確不屬於保護範圍的項目**：
  - 同區網下的其他裝置仍可能偽造或接管已核准的 IP 位址。
  - proxybro 不提供針對惡意程式碼的沙盒防護；未來規劃的使用者 JavaScript 攔截外掛（見 [TODO.md](TODO.md)）將以使用者權限執行。

---

## 授權條款

MIT
