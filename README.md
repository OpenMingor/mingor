<div align="center">

# Mingor

**Your Ambient Desktop AI Companion — Frameless 3D Sprite, Real-Time Voice & Silent Office Mode, Hybrid Computer Control, BYOK & Local-First.**

[![Cross-Platform CI](https://github.com/OpenMingor/mingor/actions/workflows/ci-cross-platform.yml/badge.svg)](https://github.com/OpenMingor/mingor/actions/workflows/ci-cross-platform.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-111319.svg)](#quick-start)
[![Built with Tauri v2](https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24c8db.svg)](https://v2.tauri.app/)
[![Zero Python Runtime](https://img.shields.io/badge/Python%20Runtime-Zero%20Dependency-34d399.svg)](#architecture)

**English** · [简体中文](./README.zh-CN.md)

</div>

<br />

![Mingor — Mist Wisp 3D Companion States & Obsidian Nebula Workspace](./docs/assets/mingor-companion-states.jpg)

---

## What is Mingor?

**Mingor** (built by **[OpenMingor](https://github.com/OpenMingor)**) is an open-source, cross-platform desktop AI agent designed to live quietly on your macOS or Windows desktop.

Instead of trapping AI inside another browser tab, Mingor floats as a lightweight **3D expressive companion** with zero Python runtime dependency. Talk to it naturally with real-time voice, summon a silent Raycast-style command bar in the office (`Cmd/Ctrl + Shift + Space`), attach screenshots, and let it operate either your native apps or an isolated Picture-in-Picture virtual browser—powered by **your own LLM API key or local Ollama**.

---

## Highlights

### 1. Frameless 3D Expressive Companion (`< 1% CPU`)
- **Zero boxy chrome**: Floats directly on your desktop. Hover to reveal a minimal 5-icon micro dock; click to talk, drag with spring inertia, double-click for quick commands, or right-click to switch forms, mute, or lock privacy.
- **6 Distinct Live States**:
  | State | Visual Expression |
  | :--- | :--- |
  | **Idle** | Gentle breathing hover, natural blinking, autonomous gaze drift |
  | **Listening** | Curious head tilt + live 3-band acoustic ripples driven by native Rust audio |
  | **Thinking** | Glowing 4-point star eyes (`✦ ✦`) + 3D intersecting orbital ring |
  | **Acting** | Electric-cyan scanner visor + outer precision progress dial |
  | **Approval** | Warm amber rim light + alert eyes paired with raw parameter approval card |
  | **Privacy Locked / Sleep** | Dimmed matte state + peaceful closed eyes (`︶ ︶`) |
- **5 Built-in Forms**: **Mist Wisp** *(default)*, **Obsidian Sprite**, **Celadon Spirit**, **Minimal Halo** *(silent corporate mode)*, and **Aurora Fluid** *(WebGL2)* — extensible via `@mingor/orb-engine`.

### 2. Voice-First or Completely Silent — Your Call
- **Native Rust Audio (`cpal`)**: Cross-platform CoreAudio (macOS) & WASAPI (Windows) capture with zero Python or browser permission hacks, millisecond barge-in interruption, and `Push-to-Talk` (`Alt + Space`) by default to prevent office misfires.
- **Silent Multimodal Command Bar**: Press `Cmd/Ctrl + Shift + Space` to type instructions, paste/drop screenshots, and override routing per turn with `/host`, `/virtual`, or `/auto`.
- **3 Output Modes**: `Smart Follow` *(voice in → voice out, text in → HUD out)*, `Voice First`, or `Silent HUD` *(100% quiet desktop bubble)*.

### 3. Hybrid Computer Control (`ExecutionRouter`)
Choose how Mingor interacts with your machine—and switch anytime:
- **`Auto` *(Recommended)***: Intelligently routes web research to the isolated virtual browser and desktop tasks to native apps.
- **`Host Native`**: Direct desktop automation via MCP tools, macOS Accessibility / Windows UI Automation, and vision fallback.
- **`Virtual Stage (Browser PiP)`**: Runs a separate Picture-in-Picture browser (reusing your system Chrome/Edge without stealing your main mouse cursor), complete with one-click **Take Over** for QR login/captchas and **0-Token Skill Caching** for repeatable workflows.

### 4. Bring Your Own Model (BYOK, Local & Full Custom)
No vendor lock-in. Connect your preferred provider or run 100% locally:

| Category | Supported Providers |
| :--- | :--- |
| **Global** | OpenAI, Anthropic Claude, Google Gemini, OpenRouter |
| **China Direct** | DeepSeek, Qwen (DashScope), Zhipu GLM, Moonshot Kimi, SiliconFlow |
| **Local (Keyless)** | Ollama (`http://127.0.0.1:11434/v1`) |
| **Full Custom** | Selectable protocol (`OpenAI-compatible` / `Anthropic` / `Gemini`), custom `Base URL`, custom `Model ID`, optional API key |

### 5. Obsidian Nebula Control Center & Token Cost Guard
![Mingor — Obsidian Nebula Companion Studio & Hover Interactions](./docs/assets/mingor-obsidian-studio.jpg)

- **Multi-Layer Token Optimization**: Tier-0 deterministic local rules (`< 20ms`, `0` tokens), optional **DecisionPlane** fast routing & firewall, pruned DOM snapshots (`≤ 255` interactive nodes), sliding single-frame visual history (`ContextCompactor`), Prompt Caching, and `LoopAndBudgetGuard` presets (`Eco` / `Balanced` / `Performance`).
- **Live Companion Studio**: Preview all 4 primary forms and drag-test all 6 animated states right inside Settings.

### 6. Security & Privacy by Design
- **OS-Native Secret Storage**: API keys live exclusively in macOS Keychain / Windows Credential Manager—never written to plaintext config files or logs.
- **256-bit Authenticated Local IPC**: The Agent Core sidecar binds strictly to `127.0.0.1` and verifies a one-time 256-bit session token injected over `stdin`.
- **Prompt Injection Defense**: All external webpage, screen, file, and third-party MCP content is wrapped inside escaped `<untrusted_data>` boundaries.
- **Unforgeable Approval Cards**: Mutating or high-risk actions pause execution and display the exact raw mechanical parameters (file paths, commands, domains) for explicit `Approve` / `Deny`.
- **Antivirus-Friendly Kill Switch**: Zero idle global keyhooks; double-`ESC` hardware stop is armed strictly during active execution windows. Built-in privacy app blacklist pauses perception automatically when password managers or sensitive apps are focused.

---

## Architecture

```text
┌───────────────────────────────────────────────────────────────────────────┐
│  Desktop Shell (Tauri v2 + Rust + React 19)                               │
│  ├── Frameless 3D Companion Window (Canvas3D / WebGL2, <1% CPU)           │
│  ├── Silent Command Bar · Virtual Browser PiP · Obsidian Settings         │
│  ├── Platform Trait Layer (platform/{macos,windows}/)                     │
│  ├── Native Audio Engine (cpal) · OS Keychain · On-Demand 2×ESC KillSwitch│
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ 127.0.0.1 HTTP/SSE (256-bit stdin token)
┌───────────────────────────────▼───────────────────────────────────────────┐
│  Agent Core Sidecar (Node.js single-file esbuild bundle)                  │
│  ├── DecisionPlane & Unified LLM Client (OpenAI / Anthropic / Gemini)     │
│  ├── AutonomousAgentLoop · ContextCompactor · SkillCacheEngine            │
│  ├── ActionSecurityGuard · ApprovalGate · AuditTimeline                   │
│  └── ExecutionRouter ──► Tier-0 Rules │ MCP (stdio) │ Native │ Browser PiP│
└───────────────────────────────────────────────────────────────────────────┘
```

### Workspace Layout

```text
mingor/
├── apps/
│   └── desktop/             # Tauri v2 desktop app (Rust core + React 19 UI)
├── packages/
│   ├── shared/              # Cross-process Zod schemas, provider presets, voice chunking
│   ├── orb-engine/          # 3D expressive companion renderer & pluggable theme registry
│   ├── agent-core/          # Authenticated sidecar, LLM adapters, DecisionPlane, agent loop
│   ├── drivers/             # ExecutionRouter, Tier-0 engine, MCP client, Browser PiP driver
│   ├── security-guard/      # Risk policy guard, <untrusted_data> wrapper, approval & audit
│   └── extensions-api/      # Neutral extension points for third-party / enterprise modules
└── docs/                    # Architecture, product specs, and roadmap
```

---

## Quick Start

### Prerequisites
- **Rust** `1.82+` (`rustc` & `cargo`)
- **Node.js** `22+`
- **pnpm** `9+` (workspace uses `pnpm 11`)

### Run Locally

```bash
# 1. Clone the repository
git clone https://github.com/OpenMingor/mingor.git
cd mingor

# 2. Install workspace dependencies
pnpm install

# 3. Launch the desktop app in development mode
#    (automatically builds the agent-core sidecar bundle and Vite frontend)
pnpm dev:desktop
```

### Verify All Packages & Native Core

```bash
pnpm -r typecheck
pnpm -r test
pnpm --filter @mingor/desktop build
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

---

## Documentation

- [Documentation Index](./docs/README.md)
- [Technical Architecture](./docs/TECHNICAL_ARCHITECTURE.md)
- [Product Specification](./docs/PRODUCT_DESIGN.md)
- [Roadmap](./docs/ROADMAP.md)
- [Contributing Guide & CLA](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)

---

## License & Trademarks

- **Code License**: Licensed under the **[Apache License 2.0](./LICENSE)** (see [NOTICE](./NOTICE)).
- **Contributions**: Pull requests are subject to the Contributor License Agreement outlined in [CONTRIBUTING.md](./CONTRIBUTING.md).
- **Trademarks**: Apache-2.0 grants rights to the source code only and does not grant rights to the **Mingor** or **OpenMingor** names, logos, or brand assets. See [TRADEMARK.md](./TRADEMARK.md) for details.
