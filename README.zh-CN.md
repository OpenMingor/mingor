<div align="center">

# Mingor（明哥）

**常驻桌面的开源多模态 AI 伴侣 — 无底框 3D 表情灵体 · 实时语音与办公静默双模 · 混合电脑操控 · 自定义模型（BYOK & 本地优先）**

[![Cross-Platform CI](https://github.com/OpenMingor/mingor/actions/workflows/ci-cross-platform.yml/badge.svg)](https://github.com/OpenMingor/mingor/actions/workflows/ci-cross-platform.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-111319.svg)](#快速上手)
[![Built with Tauri v2](https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24c8db.svg)](https://v2.tauri.app/)
[![Zero Python Runtime](https://img.shields.io/badge/Python%20依赖-零运行时依赖-34d399.svg)](#技术架构)

[English](./README.md) · **简体中文**

</div>

<br />

![Mingor — 云墨小幽灵 6 态表情与深空黑曜工作区](./docs/assets/mingor-companion-states.jpg)

---

## Mingor 是什么？

**Mingor（中文亲切代称：明哥）** 是由 **[OpenMingor](https://github.com/OpenMingor)** 打造的跨平台开源桌面 AI Agent，原生支持 **macOS 与 Windows**，零 Python 运行时依赖。

与困在浏览器标签页里的传统聊天框不同，Mingor 以一颗轻量化、无窗口边框的 **3D 表情灵体** 静静悬浮在你的桌面上：既可以随时语音对话、毫秒打断，也可以在安静的办公室里一键呼出快捷图文指挥窗（`Cmd/Ctrl + Shift + Space`）；既可以直接操控你的本机软件，也能在画中画虚拟浏览器中后台干活绝不抢你鼠标——完全由**你自己的大模型 API Key 或本地 Ollama** 驱动。

---

## 核心亮点

### 1. 无底框 3D 表情灵体（`< 1% CPU`）
- **平时零边框打扰**：纯灵体直接悬浮在桌面，仅在鼠标悬停时浮现极简 5 图标微胶囊 Dock；单击开关语音、拖拽带弹性惯性移动、双击呼出指令窗、右键一键切换形态 / 静音 / 隐私休眠。
- **6 大实时动态表情**：
  | 运行状态 | 灵体视觉表现 |
  | :--- | :--- |
  | **待机 (Idle)** | 轻盈悬浮呼吸、自然随机眨眼、视线自主漫游 |
  | **聆听 (Listening)** | 侧身歪头倾听 + 随原生 Rust 麦克风 3 频段频谱实时扩散声波弧 |
  | **思考 (Thinking)** | 双眼化作闪烁四芒星（`✦ ✦`）+ 3D 前后遮挡极光星轨轻旋 |
  | **执行 (Acting)** | 切换电青色未来扫屏护目镜（Visor）+ 外圈精密进度刻度盘 |
  | **高危审批 (Approval)** | 通体过渡为暖琥珀琉璃警示光 + 警觉眼神，联动原始参数审批卡片 |
  | **隐私暂停 / 休眠** | 柔和降暗 + 乖巧闭眼打盹（`︶ ︶`），直观传达暂停感知 |
- **内置 5 套可热切换形态**：**云墨小幽灵（Mist Wisp，默认）**、**黑曜灵珠（Obsidian Sprite）**、**青瓷琉璃灵（Celadon Spirit）**、**极简商务光环（Minimal Halo）** 以及 **WebGL2 流动极光球（Aurora Fluid）**，并支持通过 `@mingor/orb-engine` 无限扩展皮肤。

### 2. 语音与静默办公，动静皆宜
- **原生 Rust 音频引擎（`cpal`）**：跨 macOS CoreAudio / Windows WASAPI 原生采集，告别 WebView 麦克风权限限制，支持毫秒级语音打断（Barge-in），默认 `按住说话 (Alt + Space)` 实现办公零误触。
- **静默图文指挥窗**：按下 `Cmd/Ctrl + Shift + Space` 随时打字、粘贴或拖拽截图，并支持 `/host`、`/virtual`、`/auto` 单次路由覆盖。
- **三档输出模式**：`智能跟随`（语音问语音答，打字问浮窗答）、`语音优先`、`纯浮窗静音`（办公室全程无声可用）。

### 3. 三种电脑操控模式自由切换（`ExecutionRouter`）
- **`自动切换 (Auto)`**：网页查资料自动走虚拟小窗，本地软件与系统操作自动走原生操控。
- **`仅本机原生 (Host Native)`**：通过 MCP、macOS Accessibility / Windows UI Automation 与视觉兜底直接操控桌面软件。
- **`仅虚拟小窗 (Virtual Stage PiP)`**：复用系统 Chrome/Edge 拉起隔离画中画浏览器，后台运行绝不抢占你主屏鼠标；支持一键 **人工接管（Take Over）** 完成扫码登录/验证码，以及高频流程 **0-Token 技能缓存回放**。

### 4. 自定义模型生态（BYOK · 本地免 Key · 全自定义）

| 分类 | 内置预设服务商 |
| :--- | :--- |
| **国内直连** | DeepSeek、通义千问 (Qwen)、智谱 GLM、Moonshot Kimi、硅基流动 (SiliconFlow) |
| **国际主流** | OpenAI、Anthropic Claude、Google Gemini、OpenRouter |
| **本地隐私（免 Key）** | Ollama（`http://127.0.0.1:11434/v1`） |
| **完全自定义** | 自由选择协议（`OpenAI 兼容` / `Anthropic` / `Gemini`）、任意 `Base URL`、`Model ID` 与可选 API Key |

### 5. 深空黑曜星云控台与极致 Token 节流
![Mingor — 深空黑曜星云设置中心与桌面悬停交互](./docs/assets/mingor-obsidian-studio.jpg)

- **多层 Token 节流架构**：Tier 0 本地确定性极速规则（`< 20ms`，`0` Token）、可选 **DecisionPlane** 高速决策路由、DOM 语义强剪枝（`≤ 255` 交互节点）、历史视觉单帧滑动剥离（`ContextCompactor`）、Prompt Caching 与三档预算熔断（`Eco` / `Balanced` / `Performance`）。
- **实时灵体试玩台**：在设置中心直接预览全部形态，并可按住拖拽旋转、一键试玩 6 种状态动画。

### 6. 原生级安全与隐私护栏
- **密钥零明文落盘**：所有 API Key 仅保存在 macOS Keychain / Windows Credential Manager，绝不写入配置文件或日志。
- **256-bit 本地鉴权 IPC**：Agent Core Sidecar 严格仅绑定 `127.0.0.1`，通过父进程经 `stdin` 注入的一次性 256-bit Token 鉴权。
- **防间接提示词注入**：所有外部网页、屏幕、文件与第三方 MCP 返回内容自动包裹在防逃逸的 `<untrusted_data>` 边界内。
- **不可伪造原始参数审批**：写/删/执行命令等高危动作自动暂停，硬渲染真实路径、完整命令与目标域名，由用户明确点击 `Approve` / `Deny`。
- **杀软友好急停与隐私黑名单**：待机零全局键盘钩子，仅在 `Acting` 期按需挂载双击 `ESC` 硬件急停；切入密码管理器等敏感应用时自动闭眼暂停感知。

---

## 技术架构

```text
┌───────────────────────────────────────────────────────────────────────────┐
│  桌面原生壳 (Tauri v2 + Rust + React 19)                                   │
│  ├── 无底框 3D 表情灵体窗口 (Canvas3D / WebGL2, <1% CPU)                   │
│  ├── 静默快捷指令窗 · 画中画虚拟小窗 · 深空黑曜设置中心                      │
│  ├── 跨平台 Trait 隔离层 (platform/{macos,windows}/)                       │
│  ├── 原生音频引擎 (cpal) · 系统钥匙串 · 按需 2×ESC 急停锁                   │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ 127.0.0.1 HTTP/SSE (256-bit stdin 鉴权)
┌───────────────────────────────▼───────────────────────────────────────────┐
│  Agent Core Sidecar (Node.js 单文件 esbuild 打包产物)                      │
│  ├── DecisionPlane 控制面 & 多协议统一 LLM 客户端                           │
│  ├── AutonomousAgentLoop · ContextCompactor · SkillCacheEngine            │
│  ├── ActionSecurityGuard · ApprovalGate · AuditTimeline                   │
│  └── ExecutionRouter ──► Tier-0 规则 │ MCP (stdio) │ 本机原生 │ 虚拟小窗   │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 快速上手

### 环境要求
- **Rust** `1.82+`（`rustc` / `cargo`）
- **Node.js** `22+`
- **pnpm** `9+`（仓库默认使用 `pnpm 11`）

### 本地开发运行

```bash
# 1. 克隆仓库
git clone https://github.com/OpenMingor/mingor.git
cd mingor

# 2. 安装全仓依赖
pnpm install

# 3. 启动桌面端开发模式（自动打包 agent-core sidecar 并启动 Vite 与 Tauri）
pnpm dev:desktop
```

### 全仓编译与单测校验

```bash
pnpm -r typecheck
pnpm -r test
pnpm --filter @mingor/desktop build
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

---

## 文档导航

- [文档总索引](./docs/README.md)
- [技术架构设计](./docs/TECHNICAL_ARCHITECTURE.md)
- [产品设计说明](./docs/PRODUCT_DESIGN.md)
- [研发路线图](./docs/ROADMAP.md)
- [贡献指南与 CLA](./CONTRIBUTING.md)
- [安全漏洞披露政策](./SECURITY.md)

---

## 开源协议与商标说明

- **源代码协议**：基于 **[Apache License 2.0](./LICENSE)** 开源（见 [NOTICE](./NOTICE)）。
- **贡献者协议**：向本仓库提交 PR 需遵守 [CONTRIBUTING.md](./CONTRIBUTING.md) 中的 CLA 条款。
- **商标声明**：Apache-2.0 仅授权源代码使用，不授权 **Mingor** 与 **OpenMingor** 名称、Logo 及品牌资产的商标权，详见 [TRADEMARK.md](./TRADEMARK.md)。
