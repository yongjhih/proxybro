# proxybro

[English](README.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[![Coverage](https://yongjhih.github.io/proxybro/covpages/badge.svg)](https://yongjhih.github.io/proxybro/covpages/)
[![Gitleaks](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/yongjhih/proxybro/actions/workflows/gitleaks.yml)
[![MCP Pages: Connect](https://img.shields.io/badge/MCP%20Pages-Connect-238636?logo=github&logoColor=white)](https://yongjhih.github.io/ai-proxy/dashboard#add-url=https%3A%2F%2Fyongjhih.github.io%2Fproxybro%2Fmcp.html)
[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#라이선스)

> **모바일·웹 개발자, QA, 자동화 스크립트 및 AI 에이전트를 위한 HTTP/HTTPS, WebSocket, SSE 디버깅 프록시 — 브라우저 App(중·영·일·한 i18n 지원), CLI/HTTP API, MCP 서버를 단일 프로세스로 제공합니다.**

🌐 **문서 & 호스팅 App**: [https://yongjhih.github.io/proxybro/](https://yongjhih.github.io/proxybro/)  
🤖 **MCP Page**: [https://yongjhih.github.io/proxybro/mcp.html](https://yongjhih.github.io/proxybro/mcp.html)  
📊 **커버리지 리포트 (`covpages`)**: [https://yongjhih.github.io/proxybro/covpages/](https://yongjhih.github.io/proxybro/covpages/)  
📐 **문서**: [목표 및 요구사항](docs/goals.md) · [아키텍처](docs/architecture.md) · [제품 컨텍스트](PRODUCT.md) · [TODO](TODO.md)

---

## 핵심 기능

- **모든 네트워크 트래픽을 빠르게 확인**: 로컬 앱(`local:curl`, `local:Chrome`), LAN 기기, USB 기기(`adb reverse`)의 HTTP, HTTPS(최초 실행 시 자동 생성되는 로컬 CA로 복호화), WebSocket, SSE 트래픽을 한곳에서 조회합니다.
- **테스트 기기 하나에만 정밀 적용**: Mock(상태 코드, 헤더, 바디, 지연, 대역폭 제한, 네트워크 오류, 재시작 후에도 유지되는 히트 카운트), 포워딩(`forwardTo`), 스킴 구분 요청 헤더 규칙, 스트림 메시지 변조/주입 및 연결 종료(TCP reset / WebSocket Close)를 같은 Wi-Fi의 동료 기기에 영향 없이 **특정 기기 하나**에만 적용할 수 있습니다.
- **3가지 인터페이스 동등성 & 4개 국어 i18n**: 모든 화면과 작업을 **Web App**(`shadcn/ui` & Impeccable 준수, `zh-TW` / `en` / `ja` / `ko` 지원), **CLI / HTTP API**, **MCP**(`/mcp` 전체 권한, `/app/mcp` 읽기 전용 + App 뷰 제어)에서 동일하게 제공하며, 저토큰 레시피와 [`skills/proxybro`](skills/proxybro/SKILL.md)를 포함합니다.
- **기본 보안 & 투명한 한계 고지**: 기본 `127.0.0.1:8888` 바인딩, 원격 기기의 로컬 서비스 SSRF 차단, API 키 및 로컬 App 전용 Passkey 기기 승인, 민감 정보 클릭 시 표시, 호스팅 App에서 `#view=`/`#key=` 프래그먼트 전용 전달(공유 스토리지 미저장), 그리고 의도치 않은 범위 확대를 방지하는 명시적 거부 정책을 따릅니다.

---

## 패키지 구조

단일 Node.js 프로세스·단일 포트(`8888`) 기반의 8개 npm workspace 패키지 구조입니다(경계 위반 import는 자동 테스트에서 실패합니다):

| 패키지 | 역할 |
|---|---|
| `packages/core` | 무의존성·브라우저/Node 공용 코어(타입, 4개 국어 로케일, URL 패턴 매처, 쿼리 파서, 디코더, 레시피, 검증기) |
| `packages/proxy` | HTTP/1.1 + HTTPS MITM 프록시, WS/SSE 캡처, Mock/포워드/헤더/스트림 엔진, 스로틀링, SSRF 가드 |
| `packages/devices` | USB(`adb reverse`) 터널 관리, LAN 기기 레지스트리, Passkey 승인 상태 |
| `packages/server` | 통합 `:8888` 멀티플렉서, `~/.proxybro` 영속 저장소, 최대 50,000건 링 버퍼, `/api/*`, `/mcp`, `/app/mcp` |
| `packages/client` | React 무의존성 타입 안전 HTTP API, SSE, loopback 포트 탐색, WebAuthn Passkey 및 오프라인 샘플(CLI/Web/Mobile/e2e 공용) |
| `packages/cli` | `proxybro` CLI 실행 파일 |
| `packages/ui` | 재사용 가능한 React + Tailwind v4 + `shadcn/ui` (Base UI) UI, Vim, Shiki, 4개 국어 i18n, `HostBridge`(Web/Desktop/Mobile 공용) |
| `packages/web` | `@proxybro/ui`와 `@proxybro/client`를 연결하는 얇은 Vite 셸(로컬 `:8888` 및 GitHub Pages용) |

---

## 빠른 시작 (개발)

```bash
npm install
npm run typecheck
npm test
npm run test:coverage
npm run mcp:doctor
```

---

## 라이선스

MIT
