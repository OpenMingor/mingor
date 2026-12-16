# Mingor（OpenMingor）AI Coding 工程实施指南

> **定位**：本指南是面向 AI 编程助手（Antigravity、Codex、Claude Code、Cursor 等）与人类开发者的**最高工程执行规范**。正式建仓后，可将第 1~3 节精简同步至根目录 `AGENTS.md`，确保每次 AI 编码会话自动遵守架构红线与质量门禁。

---

## 1. 不可违背的 11 条工程红线（AI 必读）

任何 AI 生成或修改的代码，只要违反以下任一条，**一律拒绝合入**：

1. **【跨平台隔离红线】**：严禁在 `apps/desktop/src/`、`packages/agent-core/`、`packages/drivers/` 或 Rust 通用业务模块中散落操作系统分支判断（如到处写 `if (process.platform === 'darwin')` 或零散 `#[cfg(target_os)]`）。一切 OS 原生差异必须封装在 `apps/desktop/src-tauri/src/platform/{macos,windows}/` 下并实现统一 Trait。
2. **【零 Python 运行时依赖红线】**：客户端核心功能（包括 VAD、ASR、TTS、截屏、控件树、浏览器操控）**禁止强依赖本地 Python 环境**。本地语音推理必须基于 `sherpa-onnx`（Rust/C++ 绑定）或标准 HTTP 外部服务解耦。
3. **【安全护栏不可绕过红线】**：任何驱动（Host Native / Browser PiP / MCP / Shell）执行前，必须统一经过 `packages/security-guard` 的三色策略中间件；任何本机键鼠注入必须检查 Rust 层 `INPUT_INJECTION_LOCKED` 急停原子锁。
4. **【本地 IPC 必须鉴权红线】**：Agent Core Sidecar 严禁监听 `0.0.0.0` 或无鉴权端口。必须仅绑定 `127.0.0.1`（或受限权限 Socket/Pipe）且首帧强制校验由父进程通过 `stdin` 注入的 256-bit Session Token。
5. **【密钥零明文落盘红线】**：所有 LLM / 语音 API Key 必须通过 Rust `keyring` 存入系统原生安全存储（Keychain / Credential Manager），严禁写入 JSON/YAML 配置文件、日志或控制台输出。
6. **【Open-Core 边界红线】**：公开主仓内严禁出现付费判断逻辑、订阅计费代码、私有 API 域名或闭源密钥；所有未来商业扩展点必须通过 `packages/extensions-api` 的中立接口暴露。
7. **【契约先行红线】**：任何跨进程消息（UI ↔ Rust ↔ Sidecar）与配置项变更，必须先修改 `packages/shared` 中的 Zod Schema 与 Rust 对应结构体，再改两端实现，禁止手写未校验的裸 JSON。
8. **【禁止假实现与跳过验证红线】**：不得用 `TODO` 占位或硬编码 Mock 假装完成功能；未运行的测试或编译命令绝不能宣称通过。
9. **【Token 节流与防膨胀红线】**：严禁向 LLM 传递未经剪枝的原始全量 DOM/AX 树；严禁在无用户语音/交互时持续推送音视频流；历史上下文中严禁保留超过 1 步的旧图片与旧 DOM 树；所有多步 Agent 执行循环必须强制挂载 `LoopAndBudgetGuard` 防死循环与预算熔断。
10. **【防间接提示词注入与真实参数审批红线】**：所有网页 DOM、屏幕 OCR、外部文件与第三方 MCP 返回内容，必须严格包裹在 `<untrusted_data>` 边界内，严禁拼作可信指令；黄色敏感动作审批弹窗必须硬渲染不可伪造的原始机械参数（真实路径/完整命令/目标域名），严禁仅展示模型润色后的理由文本。
11. **【杀软友好与隐私最小侵入红线】**：严禁在待机态常驻挂载低级全局键盘钩子（如 Windows `WH_KEYBOARD_LL`），急停监听仅在 `Acting` 操控窗口期按需挂载、结束即卸载；严禁读取用户主浏览器（Chrome/Edge/Safari）的加密 Cookie 数据库；所有屏幕/键鼠操作必须采用多屏归一化坐标 `DisplayNormalizedCoord` 并通过 `FocusTracker` 隔离 Mingor 自身焦点。

---

## 2. 推荐开发环境与标准工具链

| 工具 | 推荐版本 | 用途 |
| :--- | :--- | :--- |
| **Rust Toolchain** | stable (1.82+) | Tauri v2 桌面壳、原生系统驱动与音频引擎 |
| **Node.js + pnpm** | Node 22 LTS + pnpm 9+ | Monorepo 依赖管理、前端 React/Vite 构建 |
| **Bun** | 1.2+ | 编译 Agent Core Sidecar 为单二进制可执行文件 |
| **Tauri CLI** | v2 (`@tauri-apps/cli`) | 双端开发调试与安装包打包 |
| **Playwright Core** | latest | Browser PiP 驱动（CDP 控制与画中画推流） |

### 统一校验命令（每个 Task 完成后必跑）
```bash
# 1. 前端与全仓 TypeScript 严格类型检查
pnpm -r typecheck

# 2. 代码格式与静态检查
pnpm -r lint
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings

# 3. 单元测试（含 MockPlatform 跨端逻辑测试）
pnpm -r test
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

---

## 3. AI Coding 标准 5 步实施工作流

每次驱动 AI 实施一个功能点，严格按以下节奏推进，避免一次性改动过大导致失控：

1. **Step 1 — 锁定上下文（Scope Lock）**：只让 AI 加载 `PRODUCT_DESIGN.md`、`TECHNICAL_ARCHITECTURE.md` 相关章节及本次 Ticket 涉及的包目录，明确告知“本轮只改哪些目录，禁止动哪些目录”。
2. **Step 2 — 契约先行（Contract First）**：先在 `packages/shared`（TS + Zod）或 `platform/traits.rs`（Rust）提交接口与消息协议变更，确认类型清晰无歧义。
3. **Step 3 — 小步实现（Incremental Build）**：按单职责拆分模块，每完成一个核心文件即跑 `typecheck` / `cargo check`。
4. **Step 4 — 跨平台自检（Cross-Platform Sanity）**：
   * 在 macOS 本机开发时，对 Windows 侧驱动至少确保 `platform/windows/` 的结构体与 Trait 签名同步更新（可用 `cargo check` 配合条件编译测试或推到 PR 触发 GitHub Actions Windows Runner 验证）。
   * 业务逻辑测试统一注入 `MockPlatform`，保证无 GUI 环境下的 CI 100% 可测。
5. **Step 5 — 按 DoD 验收并提交（Verify & Commit）**：逐条核对下方 Task 清单的验收标准（DoD），每个重要步骤完成后及时提交**纯英文**、结构化的原子 Commit（严格遵循 Conventional Commits，如 `feat(orb): implement aurora fluid shader`、`feat(platform-win): add UIA tree provider`），保证公开开源仓库的提交历史符合国际社区标准。

---

## 4. 原子化 AI Coding 实施任务清单（Phase 1 ~ Phase 3）

每个任务都设计为 **独立可交付、范围明确、可直接喂给 AI Coding 助手执行** 的原子单元。

### Phase 1：跨平台骨架、极光球主题引擎、双模交互与自定义 LLM

| Ticket | 任务名称 | 核心涉及模块 | 交付物与验收标准（DoD） |
| :--- | :--- | :--- | :--- |
| **T1.1** | Monorepo 脚手架与双端 CI | 根目录、`apps/desktop`、`packages/*`、`.github/workflows/` | 搭建 pnpm + Tauri v2 + Bun Sidecar 骨架；配置 `macos-14` + `windows-latest` 双端编译 CI 且绿灯通过 |
| **T1.2** | 跨平台 Trait 层、焦点追踪与安全 IPC 底座 | `src-tauri/src/platform/`、`security/`、`packages/shared` | 完成所有核心 Rust Trait 骨架（含 `FocusTracker` 上一外部活跃窗口追踪与 `DisplayNormalizedCoord` 多屏归一化坐标）、`keyring` 安全存储、256-bit Session Token 注入与 Sidecar 鉴权握手单测通过 |
| **T1.3** | 悬浮球透明置顶窗口（双端实机 Spike） | `platform/macos/window.rs`、`platform/windows/window.rs` | 悬浮球无边框透明置顶、边缘拖拽磁吸、非内容区域点击穿透；macOS 覆盖全屏 Space，Windows 须在实机/虚拟机实测通过 WebView2 透明无闪烁与不抢焦点（`WS_EX_NOACTIVATE`） |
| **T1.4** | 流动极光球主题引擎（Fluid Orb Shader） | `packages/orb-engine` | 实现 `OrbThemePlugin` 接口与 60fps `OrbSignalFrame` 通道；完成默认旗舰皮肤 `aurora-fluid`（WebGL2 GLSL）+ 省电皮肤 `minimal-halo`（Canvas2D），支持 6 种状态平滑过渡与设置页实时换肤 |
| **T1.5** | 静默快捷弹窗与浮窗气泡 HUD | `apps/desktop/src/windows/command-bar/`、`hud/` | 全局热键 50ms 内弹出文字输入框，支持粘贴/拖拽图片与一键局部框选截图；实现浮窗流式 Markdown 气泡与输出模式切换（`smart_follow` / `voice_first` / `silent_hud`） |
| **T1.6** | 自定义 LLM、`DecisionPlane` 决策面与设置中心 | `packages/agent-core/src/{llm,decision}/`、`apps/desktop/src/windows/settings/` | 支持国内外主流模型预设（DeepSeek/Qwen/GLM/Kimi/Ollama/OpenAI/Anthropic/Gemini/OpenRouter）统一流式适配；落地中立 `DecisionPlaneProvider`（原生支持 Gemini Decision 2 等决策 API + 普通快模型 Structured Output 自动降级）；支持 0-Key 首次体验沙盒与系统安全存储 Key |
| **T1.7** | 双轨语音引擎、三档触发与可转向执行循环 | `src-tauri/src/audio/`、`packages/agent-core/src/{voice,loop}/` | Rust 层跑通 CPAL 采集 + WebRTC AEC + Silero VAD 本地打断 + 实时频谱推送极光球；落地三档触发模式（默认 `Push-to-Talk` 防误触）；实现可中途插话转向的 `Steerable Agent Loop`；打通级联与原生 Realtime 双轨切换 |
| **T1.8** | Token 节流引擎与预算熔断底座 | `packages/agent-core/src/token-opt/`、`packages/shared` | 实现 `ContextCompactor`（自动剥离过旧截图/DOM）、Prompt Caching 静态前缀分层、`LoopAndBudgetGuard` 死循环与单任务预算熔断、实时 Token/费用统计及设置页 Eco/Balanced/Performance 三档切换 |

### Phase 2：统一执行路由、本机原生极速操控、MCP 与安全护栏

| Ticket | 任务名称 | 核心涉及模块 | 交付物与验收标准（DoD） |
| :--- | :--- | :--- | :--- |
| **T2.1** | `ExecutionRouter` 与 3 模式配置框架 | `packages/drivers/router/`、`packages/shared` | 落地 `host_native` / `virtual_stage` / `auto` 策略路由接口、单次指令覆盖（`/host`、`/virtual`）及设置界面 3 选项单选控制 |
| **T2.2** | 安全护栏、防注入防火墙与按需急停 | `packages/security-guard/`、`src-tauri/src/security/kill_switch.rs` | 实现 `<untrusted_data>` 隔离、基于 `DecisionPlane` 的原始意图对齐防注入审计、硬渲染真实机械参数的琥珀色审批卡片、以及仅在 `Acting` 期动态挂载的双击 `ESC` 急停（待机零键盘钩子）与审计时间轴 |
| **T2.3** | 隐私黑名单监控 | `platform/{macos,windows}/privacy.rs` | 实时检测前台应用（内置常见密码管理器列表 + 用户自定义），命中时立即切断截屏与视觉读取，悬浮球进入 `privacy_locked` 态 |
| **T2.4** | L0 MCP Client 与受控系统工具 | `packages/drivers/mcp/` | 完整接入 MCP（stdio / Streamable HTTP），支持用户在设置页可视化增删 MCP Server，打通基础文件/剪贴板/应用打开等毫秒级工具 |
| **T2.5** | L2/L3 本机原生操控（双端） | `platform/{macos,windows}/{capture,accessibility,input}.rs`、`packages/drivers/host-native/` | 实现 macOS（ScreenCaptureKit + AXUIElement + CGEvent）与 Windows（DXGI + UIA + SendInput）高速截帧（含帧差去重与局部缩放）、强剪枝控件树提取、Set-of-Mark 标号混合定位、动作批处理与纯视觉兜底 |
| **T2.6** | Tier 0 本地极速指令与 MCP 工具动态路由 | `packages/agent-core/src/routing/`、`packages/drivers/mcp/` | 实现高频基础指令本地确定性拦截（0 Token/<20ms 打开应用/静音/切模式/截图）；实现 MCP 工具按需检索挂载（避免全量工具 Schema 撑爆上下文） |

### Phase 3：画中画虚拟小窗与全自动切换闭环

| Ticket | 任务名称 | 核心涉及模块 | 交付物与验收标准（DoD） |
| :--- | :--- | :--- | :--- |
| **T3.1** | Browser PiP 后台引擎（系统浏览器复用 + CDP） | `packages/drivers/browser-pip/` | 优先探测并复用本机 Chrome/Edge 启动持久化 AI 专属 Profile（免反复登录、省 ~180MB 包体、不读主库 Cookie）；实现精简 DOM 语义树编号提取、DecisionPlane 高置信按钮直选、以及动态帧率 `Page.startScreencast` 推流 |
| **T3.2** | 桌面画中画小窗与“一键接管” | `apps/desktop/src/windows/pip-stage/` | 悬浮球侧边平滑展开 PiP 悬浮窗渲染实时画面；实现“人工接管（Take Over）”将小窗键鼠事件精准注入 CDP，支持扫码登录/验证后一键“交回 Agent”无缝续跑 |
| **T3.3** | `Auto` 智能路由调优与端到端闭环 | `packages/drivers/router/`、`packages/agent-core/` | 完善意图分类器（网页/后台多步 → Virtual PiP，本地软件/当前屏幕 → Host Native），跑通 10 个以上典型真实办公场景端到端自动化验证（单次 6 步任务均值控制在 8,000 Token 内） |
| **T3.4** | 高频技能录制与确定性自愈回放（Skill Caching） | `packages/agent-core/src/skills/`、`packages/drivers/` | 支持将成功执行的任务沉淀为本地结构化确定性 Skill；二次触发实现近 0 Token 极速回放，单步定位失败时自动局部唤醒 LLM 自愈并更新节点选择器 |

---

## 5. 给 AI 编程助手下发任务的标准 Prompt 模板

每次开启新会话让 AI 执行上述 Ticket 时，可直接套用此模板：

```text
请先阅读 docs/AI_CODING_GUIDE.md 和 docs/TECHNICAL_ARCHITECTURE.md 的相关章节。
本轮任务为【T1.4 流动极光球主题引擎】：
1. 严格遵守 AI_CODING_GUIDE.md 中的 11 条红线，本轮仅允许修改 packages/shared 和 packages/orb-engine。
2. 先给出接口与文件变更计划，确认无跨层污染后再编码。
3. 完成后执行 pnpm -r typecheck 和 pnpm -r test，并将实际输出与验收结论汇报给我。
```
