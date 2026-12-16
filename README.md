# Mingor (OpenMingor)

**Your Ambient Desktop AI Copilot — Cross-Platform (macOS & Windows), BYOK-First, Voice + Silent Multimodal, Hybrid Computer Control.**

> **Mingor（明哥）** 是一款面向普通用户开箱即用、支持自定义 LLM（BYOK & Local-first）、跨 macOS 与 Windows 的多模态桌面 AI Agent。本仓库为 **OpenMingor**（`https://github.com/OpenMingor`）官方开源核心仓库，采用 **Apache-2.0** 协议开源。

---

## 核心特性

* **流动极光球与可扩展主题引擎（Fluid Orb Shader）**：默认采用 GPU 加速的 WebGL2 流动极光球常驻桌面，音频频谱与 Agent 状态实时驱动形变，内置多引擎主题协议（`.mingortheme`）支持自由换肤与低功耗矢量回退。
* **动静皆宜的双模输入输出**：
  * **语音交互**：本地 Silero VAD 毫秒级打断（Barge-in），默认 `Push-to-Talk` 防办公误触，支持中途语音插话转向（Steerable Loop）。
  * **静默快捷弹窗**：全局快捷键 50ms 唤起文字与图片/局部框选截图输入框。
  * **三档输出模式**：`智能跟随` / `语音播报优先` / `纯浮窗静音气泡`，办公室开会全程无声可用。
* **三种电脑操控模式自由切换（`ExecutionRouter`）**：
  * `Host Native`：本机原生软件极速操控（MCP 直连 + macOS `AXUIElement` / Windows `UI Automation` + 视觉兜底）。
  * `Virtual Stage`：画中画隔离浏览器（Browser PiP）后台干活不抢鼠标，支持一键**人工接管（Take Over）**扫码登录与交回续跑。
  * `Auto`：由 Agent 自动智能分流。
* **双平面架构与 7 层极致 Token 节流**：
  * 引入 120ms / \$0 输出费用的 **`DecisionPlane` 决策控制面**（原生适配 Gemini Decision 2 等决策模型，普通 LLM Key 自动优雅降级）。
  * 结合零空转语音、剪枝语义快照、上下文历史大图剥离（`ContextCompactor`）、Prompt Caching 分层与防死循环预算熔断，将常规任务 Token 成本压低 **85% ~ 95%**。
* **商业级安全护栏**：
  * 256-bit Session Token 本地 IPC 鉴权、系统原生钥匙串加密存储 Key；
  * `<untrusted_data>` 间接提示词注入隔离 + 不可伪造原始机械参数审批弹窗；
  * 仅在 `Acting` 期按需挂载双击 `ESC` 硬件急停（待机零键盘钩子，杀毒软件友好）。

---

## 仓库结构（Monorepo）

```text
mingor/
├── apps/
│   └── desktop/               # Tauri v2 (Rust 原生壳 + React 19 / WebGL2 多窗口 UI)
├── packages/
│   ├── shared/                # 跨进程 Zod 协议 Schema、配置类型、多屏归一化坐标定义
│   ├── orb-engine/            # 流动极光球主题渲染引擎 (WebGL2 Shader + Canvas2D 回退)
│   ├── agent-core/            # Agent Core Sidecar (双平面路由、Token 节流、状态机)
│   ├── security-guard/        # 三色动作策略中间件、防注入检查与审计时间轴
│   ├── drivers/               # ExecutionRouter、MCP、Host Native、Browser PiP 驱动
│   └── extensions-api/        # Open-Core 标准中立扩展接口（商业扩展物理隔离边界）
└── docs/                      # 完整产品设计、技术架构、组织治理、AI Coding 指南与路线图
```

---

## 正式设计文档

* [文档中心总索引](./docs/README.md)
* [产品设计文档（PRD）](./docs/PRODUCT_DESIGN.md)
* [技术架构设计文档](./docs/TECHNICAL_ARCHITECTURE.md)
* [OpenMingor 组织多仓与开源商业治理设计](./docs/ORG_AND_REPOS_DESIGN.md)
* [AI Coding 工程实施指南](./docs/AI_CODING_GUIDE.md)
* [分阶段研发路线图](./docs/ROADMAP.md)

---

## 快速开发启动

### 前置依赖
* **Rust** 1.82+（`rustc` / `cargo`）
* **Node.js** 22+ & **pnpm** 9+

### 安装依赖与检查
```bash
# 安装全仓依赖
pnpm install

# 运行全仓 TypeScript 严格类型检查与单元测试
pnpm -r typecheck
pnpm -r test

# 运行 Rust 桌面壳编译检查与单元测试
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml

# 启动桌面端开发模式（流动极光球 + 交互调试面板）
pnpm dev:desktop
```

---

## 开源协议与商标声明

* **源代码协议**：本项目源代码基于 **[Apache License 2.0](./LICENSE)** 开源（见 [NOTICE](./NOTICE)）。
* **贡献者协议（CLA）**：向本仓库提交 PR 需遵守 [CONTRIBUTING.md](./CONTRIBUTING.md) 中的 CLA 贡献者条款。
* **商标政策**：Apache-2.0 仅授权代码使用，**不授权 `Mingor`、`OpenMingor` 名称、官方 Logo 及官方品牌资产的商标权**，详见 [TRADEMARK.md](./TRADEMARK.md)。
* **安全披露**：发现安全漏洞请参照 [SECURITY.md](./SECURITY.md) 私密上报。
