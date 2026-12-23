# proxybro

[English](README.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Coverage](https://yongjhih.github.io/proxybro/covpages/badge.svg)](https://yongjhih.github.io/proxybro/covpages/)
[![Gitleaks](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml)
[![MCP Pages: Connect](https://img.shields.io/badge/MCP%20Pages-Connect-238636?logo=github&logoColor=white)](https://yongjhih.github.io/ai-proxy/dashboard#add-url=https%3A%2F%2Fyongjhih.github.io%2Fproxybro%2Fmcp.html)
[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#ライセンス)

> **モバイル・Web 開発者、QA、スクリプト、AI エージェント向けの HTTP/HTTPS・WebSocket・SSE デバッグプロキシ。ブラウザ App（日・英・繁體中文・韓 i18n 対応）、CLI/HTTP API、MCP サーバーを単一プロセスで提供します。**

🌐 **ドキュメント & ホスト版 App**：[https://yongjhih.github.io/proxybro/](https://yongjhih.github.io/proxybro/)  
🤖 **MCP Page**：[https://yongjhih.github.io/proxybro/mcp.html](https://yongjhih.github.io/proxybro/mcp.html)  
📊 **カバレッジレポート (`covpages`)**：[https://yongjhih.github.io/proxybro/covpages/](https://yongjhih.github.io/proxybro/covpages/)  
📐 **設計資料**：[目標と要件](docs/goals.md) · [アーキテクチャ](docs/architecture.md) · [プロダクト概要](PRODUCT.md) · [TODO](TODO.md)

---

## 主な特徴

- **通信を高速に可視化**：ローカルアプリ（`local:curl`、`local:Chrome`）、LAN 端末、USB 端末（`adb reverse`）の HTTP・HTTPS（初回起動時に自動生成するローカル CA で復号）・WebSocket・SSE トラフィックを一元記録します。
- **対象端末だけに通信を改変**：モック（ステータス・ヘッダー・ボディ・遅延・帯域制限・ネットワークエラー・再起動後も保持されるヒット数）、転送（`forwardTo`）、スキーム厳格一致のリクエストヘッダールール、ストリーム改変・注入・切断（TCP reset / WebSocket Close）を、同じ Wi-Fi 上の他端末に影響させず**特定の 1 台のみ**に適用できます。
- **3 系統の完全なパリティと 4 言語対応**：すべての機能とビューを **Web App**（`shadcn/ui` & Impeccable 準拠、`zh-TW` / `en` / `ja` / `ko` 対応）、**CLI / HTTP API**、**MCP**（`/mcp` フル権限、`/app/mcp` 読み取り専用＋App 表示連携）で統一提供し、低トークンなレシピと [`skills/proxybro`](skills/proxybro/SKILL.md) を備えます。
- **デフォルト安全と限界の明示**：デフォルトは `127.0.0.1:8888` のみ待受、LAN 端末からのローカルサービスへの SSRF 遮断、API キー＋ローカル App 限定の Passkey 承認、シークレットのクリック表示、ホスト版 App での `#view=`/`#key=` フラグメント専用運用（共有ストレージへ非保存）、および暗黙的な範囲拡大の拒否を徹底しています。

---

## パッケージ構成

単一 Node.js プロセス・単一ポート（`8888`）で動作する 8 パッケージ構成です（境界を越える import は自動テストで失敗します）：

| パッケージ | 役割 |
|---|---|
| `packages/core` | ゼロ依存・ブラウザ/Node 共用コア（型、4 言語ロケール、URL パターン一致、検索クエリ、デコーダー、レシピ、検証） |
| `packages/proxy` | HTTP/1.1 + HTTPS MITM プロキシ、WS/SSE 捕捉、モック/転送/ヘッダー/ストリームエンジン、帯域制御、SSRF 防止 |
| `packages/devices` | USB（`adb reverse`）トンネル管理、LAN 端末レジストリ、Passkey 承認状態 |
| `packages/server` | 単一 `:8888` マルチプレクサ、`~/.proxybro` 永続化、最大 50,000 件ストア、`/api/*`・`/mcp`・`/app/mcp` |
| `packages/client` | React 非依存の型安全 HTTP API・SSE・loopback ポート自動探索・WebAuthn Passkey・オフラインサンプル（CLI/Web/Mobile/e2e 共用） |
| `packages/cli` | `proxybro` CLI バイナリ |
| `packages/ui` | 再利用可能な React + Tailwind v4 + `shadcn/ui` (Base UI) UI、Vim、Shiki、4 言語 i18n、`HostBridge`（Web/Desktop/Mobile 共用） |
| `packages/web` | `@proxybro/ui` と `@proxybro/client` を束ねる薄い Vite シェル（ローカル `:8888`・GitHub Pages 版） |

---

## クイックスタート（開発）

```bash
npm install
npm run typecheck
npm test
npm run test:coverage
npm run mcp:doctor
```

---

## ライセンス

MIT
