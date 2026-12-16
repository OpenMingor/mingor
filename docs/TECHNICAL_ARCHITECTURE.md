# Mingor（OpenMingor）技术架构设计文档

> **版本**：v1.0 Baseline  
> **官方品牌 / 开源组织**：`Mingor` / `OpenMingor`（`https://github.com/OpenMingor`）  
> **目标平台**：macOS 13+ & Windows 10/11（双端一等公民）  
> **设计目标**：极低语音延迟（< 500ms 首音响应）、毫秒级混合电脑操控、低常驻内存、零 Python 外部环境依赖、商业级安全隔离、Open-Core 清晰扩展边界

---

## 1. 总体系统分层架构

Mingor 采用 **“Rust 原生桌面壳 + WebView 轻量动态 UI + 独立单二进制 TypeScript Agent Core（Sidecar）”** 的三层进程架构，兼顾原生系统性能、跨平台一致性、极速 AI/浏览器生态与普通用户双击即用体验。

```mermaid
flowchart TB
    subgraph UI["表现层: React 19 + TypeScript + WebGL2 (Tauri Multi-Window WebView)"]
        ORB["悬浮球窗口 (Fluid Orb Shader / 主题引擎)"]
        CMD["静默快捷弹窗 (文字 + 图片/截图输入)"]
        HUD["浮窗气泡 / 审批确认卡片 / 设置中心"]
        PIP["画中画虚拟小窗 (Screencast / WebRTC 渲染 + 接管交互)"]
    end

    subgraph SHELL["原生桌面壳与系统层: Tauri v2 (Rust)"]
        IPC["安全 IPC 网关 (Token 鉴权本地桥接)"]
        AUDIO["音频前端引擎 (CPAL + WebRTC AEC + Silero VAD + sherpa-onnx)"]
        KILL["硬件级急停线程 (Kill Switch: 双击 ESC / 剧烈晃动检测)"]
        subgraph PLAT["跨平台抽象层 (Rust Platform Traits)"]
            MAC["platform/macos (NSPanel / ScreenCaptureKit / AXUIElement / CGEvent)"]
            WIN["platform/windows (Win32 Overlay / DXGI / UI Automation / SendInput)"]
        end
    end

    subgraph CORE["智能体核心进程: Agent Core Sidecar (TypeScript / Bun 单二进制)"]
        DECISION["DecisionPlane 控制平面 (120ms 决策模型: Gemini Decision 2 / Jev / 优雅降级)"]
        ROUTER["Generative Plane & Steerable Loop (四级路由 / 可中途插话转向队列)"]
        TOKENOPT["Token Optimizer (上下文折叠 / Prompt Cache 分层 / 预算与死循环熔断)"]
        GUARD["Action Security Guard (三色策略 / Prompt Injection 防火墙 / 审计时间轴)"]
        EXEC["ExecutionRouter (Host Native / Virtual Stage / Auto 策略路由)"]
        subgraph DRIVERS["统一执行总线 (Unified Action Bus)"]
            D0["L0: MCP Client + OS Command + 确定性 Skill 回放"]
            D1["L1: Browser PiP Engine (复用系统 Chrome/Edge + 持久化隔离 Profile + CDP)"]
            D2["L2/L3: Native OS Control (目标窗口追踪 + 归一化坐标 + 剪枝 AX/UIA + 帧差截屏)"]
            D3["Sandbox Driver (可选 Docker/VM 虚拟桌面 / 主浏览器伴侣扩展接口)"]
        end
    end

    subgraph EXT["扩展层 (Open-Core 边界)"]
        EXTAPI["extensions-api (Auth / Cloud Gateway / Cloud Sandbox / Theme Store)"]
    end

    UI <-->|"Tauri IPC + 60fps State Stream"| SHELL
    SHELL <-->|"127.0.0.1 WS/NamedPipe + 256-bit Session Token"| CORE
    CORE --> DRIVERS
    D2 -->|"原生截帧/控件树/键鼠注入"| PLAT
    CORE -.->|"可选动态加载"| EXTAPI
```

### 核心选型决策理由

| 层级 | 选型 | 核心原因 |
| :--- | :--- | :--- |
| **桌面壳与底层** | **Tauri v2 (Rust)** | 常驻内存远低于 Electron（目标待机 < 80MB）；Rust FFI 原生对接 macOS/Windows 高速录屏与辅助功能 API；支持单文件原生签名与自动更新 |
| **本地语音前端** | **Rust + `sherpa-onnx` + WebRTC AEC** | 零 Python 依赖！C++/ONNX Runtime 静态或动态链接进 App，内嵌 Silero VAD、SenseVoice ASR、Kokoro TTS，开箱即用 |
| **UI 与动效层** | **React 19 + Tailwind + WebGL2 (GLSL)** | 多窗口管理方便（悬浮球、快捷弹窗、浮窗气泡、画中画小窗独立透明窗口），GLSL Shader 60fps GPU 渲染流动极光球 |
| **Agent 核心** | **TypeScript (Bun 编译单二进制 Sidecar)** | Playwright/CDP、MCP SDK、多模型流式适配（OpenAI/Anthropic/Gemini/Ollama）一等公民生态；可编译成无外部依赖的单可执行文件随安装包分发，且崩溃不会拖垮桌面壳 |

---

## 2. 跨平台抽象层设计（macOS & Windows 一等公民）

为彻底杜绝“先做 macOS 后跨 Windows 返工”，所有 OS 相关逻辑强制收口到 `apps/desktop/src-tauri/src/platform/` 下，由统一的 Rust Trait 定义契约，上层业务与 Agent Core 严禁感知具体操作系统。

### 2.1 核心 Trait 契约设计

```rust
// apps/desktop/src-tauri/src/platform/traits.rs

pub trait OverlayWindowController: Send + Sync {
    /// 配置悬浮球/浮窗：无边框、置顶、跨越全屏 Space、不抢占焦点
    fn configure_ambient_window(&self, window: &tauri::WebviewWindow) -> Result<()>;
    /// 动态切换非内容区域鼠标点击穿透
    fn set_click_through(&self, window: &tauri::WebviewWindow, enabled: bool) -> Result<()>;
}

pub trait ScreenCapturer: Send + Sync {
    /// 获取指定显示器（或上一活跃外部窗口所在屏）零拷贝缓存中的最新帧，附带显示拓扑与 DPI 缩放信息
    fn capture_display(&self, display_id: Option<DisplayId>, max_width: u32) -> Result<CapturedFrame>;
    /// 截取指定矩形区域（用于快捷弹窗框选截图）
    fn capture_region(&self, display_id: DisplayId, rect: NormalizedRect) -> Result<CapturedFrame>;
}

pub trait FocusTracker: Send + Sync {
    /// 持续追踪“除 Mingor 自身窗口外的最后一个外部活跃应用与窗口句柄”，防止操控时误抓 Mingor 自身焦点
    fn get_last_external_target(&self) -> Result<ExternalWindowRef>;
    /// 本机操控前精准恢复焦点至目标外部窗口
    fn restore_focus(&self, target: &ExternalWindowRef) -> Result<()>;
}

pub trait AccessibilityProvider: Send + Sync {
    /// 读取目标窗口精简后的语义控件树（坐标全部归一化为 DisplayNormalizedCoord）
    fn get_window_ui_tree(&self, target: &ExternalWindowRef, max_depth: u8) -> Result<UiTreeSnapshot>;
    /// 直接通过原生无障碍节点 ID 触发点击或设值（比模拟鼠标更准更快）
    fn invoke_node_action(&self, node_id: &str, action: NativeNodeAction) -> Result<()>;
}

pub trait InputController: Send + Sync {
    /// 所有坐标统一采用 { display_id, nx: 0.0..1.0, ny: 0.0..1.0 }，在驱动最后一毫秒按 DPI 还原，彻底消除多屏偏移
    fn move_mouse(&self, coord: DisplayNormalizedCoord) -> Result<()>;
    fn click(&self, coord: DisplayNormalizedCoord, button: MouseButton, count: u8) -> Result<()>;
    fn scroll(&self, coord: DisplayNormalizedCoord, dx: f64, dy: f64) -> Result<()>;
    fn type_text(&self, text: &str) -> Result<()>;
    fn key_combo(&self, modifiers: &[KeyModifier], key: KeyCode) -> Result<()>;
}

pub trait PrivacyMonitor: Send + Sync {
    /// 返回当前前台应用标识（Bundle ID / EXE 进程名 + 窗口标题）
    fn get_foreground_app(&self) -> Result<ForegroundAppInfo>;
    /// 检查当前是否命中用户隐私黑名单
    fn is_privacy_locked(&self, blacklist: &[PrivacyRule]) -> bool;
}

pub trait PermissionManager: Send + Sync {
    fn check_permissions(&self) -> PermissionStatus; // 麦克风、录屏、辅助功能
    fn open_system_permission_settings(&self, kind: PermissionKind) -> Result<()>;
}
```

### 2.2 双端原生能力映射与 CI 守门

* **macOS 实现**（`platform/macos/`）：
  * 窗口：`objc2` / `cocoa` 将窗口提升为 `NSPanel`（`NSWindowCollectionBehaviorCanJoinAllSpaces | FullScreenAuxiliary`），不抢焦点且覆盖全屏应用。
  * 截屏：`ScreenCaptureKit`（macOS 13+）维持低功耗按需帧捕获。
  * 控件树与输入：`AXUIElement` + `CGEvent`。
* **Windows 实现**（`platform/windows/`）：
  * 窗口：`windows-rs` 设置 `WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`。
  * 截屏：`DXGI Desktop Duplication`（`IDXGIOutputDuplication`）。
  * 控件树与输入：`UI Automation`（`IUIAutomation`）+ `SendInput`。
* **跨平台安全存储**：使用 `keyring` crate 统一对接 macOS Keychain 与 Windows Credential Manager。
* **双端 CI 硬门禁**：GitHub Actions 配置 `macos-14` 与 `windows-latest` 双矩阵，每次 PR 必须同时通过双端 `cargo check` / `cargo test` 及前端 TypeScript 严格检查。

---

## 3. 双轨极速语音与多模态输入架构

为实现 **自定义任意 LLM 下依然做到 300ms~600ms 体感响应**，设计双轨语音引擎，并在 Rust 音频层统一处理打断与回声消除。

### 3.1 音频前端流水线（Rust 本地常驻，零云端延迟）
1. **采集与回声消除**：通过 `cpal` 采集麦克风 16kHz PCM，结合 WebRTC APM（AEC 回声消除 + NS 降噪 + AGC 自动增益），确保 AI 正在语音播报时用户随时开口不会产生自激回声。
2. **毫秒级端点检测与打断（Silero VAD）**：
   * 在本地每 32ms 运行一次轻量 Silero VAD（CPU 占用 < 1%）。
   * 当 Agent 处于 `Speaking` 状态且连续检测到 120ms 人声时，**Rust 层直接瞬间掐断本地音频输出流**，并向 Agent Core 发送 `USER_BARGE_IN` 中断事件，实现真人级的即时打断。
3. **实时音频频谱广播**：每 16ms（60fps）计算音频振幅与低/中/高三段频谱能量，直推悬浮球 WebGL Shader 驱动极光流动。

### 3.2 双轨对话引擎

| 模式 | 适用配置 | 端到端首音延迟预算 | 数据流 |
| :--- | :--- | :--- | :--- |
| **轨道 A：原生实时多模态（Native Realtime）** | 用户配置 Gemini Multimodal Live / OpenAI Realtime API | **250ms ~ 450ms** | PCM 音频流 + 按需低帧率屏幕帧直连 WebSocket → 模型直出音频流 + Function Calling 工具调用 |
| **轨道 B：自定义 LLM 极速级联（Streaming Pipeline）** | 用户配置任意 LLM（Claude / DeepSeek / GPT / Ollama 等） | **450ms ~ 800ms** | 本地/云端流式 ASR（~120ms）→ 双脑流式 LLM 首句输出（~250ms）→ 句级切分流式 TTS 首包播放（~150ms） |

### 3.3 “双脑抢跑”优化策略（轨道 B 提速关键）
当用户下达复杂电脑操控指令（需要强模型多步思考，TTFT 可能需要 1.5s+）：
1. **Fast Brain（小模型或规则路由，~200ms）**先行判断意图并立刻给出简短自然口头反馈（如“好，我马上在小窗帮你查一下”），同时根据用户配置决定走语音还是浮窗文字气泡。
2. **Action Brain（强推理主脑）**在后台并发完成任务规划与工具执行，每完成关键里程碑再推送增量播报或浮窗进度更新。

### 3.4 静默快捷弹窗与输出解耦
* 无论输入来自 **语音转写** 还是 **快捷弹窗（文字 + 粘贴/拖拽/框选图片）**，统一封装为标准的 `UserTurnInput { inputChannel: 'voice' | 'text', text, attachments: ImageAttachment[] }` 送入 Agent Core。
* 输出层根据用户配置 `outputMode`（`smart_follow` | `voice_first` | `silent_hud`）决定路由：
  * 需要语音时：流式送入 TTS 播放器 + 可选同步浮窗字幕；
  * 静音模式时：直接走流式 SSE/WS 推送到浮窗 HUD 渲染 Markdown 卡片，完全不启动 TTS。

### 3.5 可中途插话转向的事件循环（Steerable Agent Loop）与麦克风触发模式
* **三档麦克风触发机制**：默认采用 `Push-to-Talk`（按住热键说话，彻底杜绝办公室同事聊天或电脑外放导致的误唤醒与隐私泄露）；支持切换 `Toggle`（单次点击开关）与 `Continuous`（佩戴耳机/独处时的全双工连续语音）。
* **可抢占转向队列（Steering Queue）**：Agent 执行循环不采用阻塞式串行等待，而是在每步工具边界轮询 `SteeringQueue`。若用户在任务执行中途开口补充或修正需求（如“改成明天下午的，顺便看下高铁”），由控制平面快速判定为“转向（Steer）”而非“取消（Abort）”，直接将新指令无缝注入当前状态机继续执行，避免暴力重头再来。

---

## 4. 双平面智能决策架构（Decision Control Plane + Generative Plane）

传统桌面 Agent 慢且贵，本质在于把**“做选择题（控制与安全决策）”**和**“写内容（生成与推理）”**全部交给缓慢昂贵的自回归生成模型。Mingor 引入 **双平面架构**，将高频封闭式决策剥离至专用的 **`DecisionPlane`（决策控制平面）**。

### 4.1 什么是 DecisionPlane？
基于新一代专用决策模型（如 **Google Gemini Decision 2 / Decisions API**、**TypeSafe Jev**、**Liquid d1**、**Fastino GLiDE** 等）：
* **机制**：单次前向传播（Single Prefill Pass），原生支持多模态输入（文本/图片/音频/PDF），一次并发评估 `1 ~ 1,000` 个封闭问题（`binary` 是/否、`choice` 2~255 选 1、`score` 量表打分），直接输出校准概率与置信度。
* **优势**：端到端延迟 **120ms ~ 170ms**、**0 输出 Token 计费**（输入极低价，如 \$0.10/1M Tokens）、**100% 确定结构零 JSON 解析报错**。

### 4.2 DecisionPlane 在 Mingor 中的 6 大核心落点
1. **`ExecutionRouter` 极速全局路由**：单次 120ms 并发判定是否需操控电脑、目标通道（`host` / `virtual_browser` / `mcp` / `chat`）、是否需附带截屏、模型难度阶梯及是否命中已有高频 Skill（最多 255 个本地 Skill 一步精准路由）。
2. **多模态安全与防注入审计（Security & Injection Firewall）**：在执行动作前将屏幕画面 + 动作参数 + **原始用户指令** 一起送审，150ms 并发检测：是否涉及支付转账、是否破坏性操作、是否出现验证码/扫码需人工接管、是否打开敏感隐私网页、以及**动作是否偏离原始用户意图（拦截 Indirect Prompt Injection）**。
3. **MCP 工具动态按需筛选**：面对数十上百个已挂载 MCP Server，150ms 并发相关性打分，仅把 Top-5 工具挂载进主脑上下文。
4. **剪枝 DOM / 控件树高速直选点击**：当页面剪枝后可交互节点 ≤ 255 个且子目标为明确点击时，直接转化为 `choice` 多选题；置信度 > `0.85` 时 150ms 直出 `node_id` 执行点击，低于阈值再回落至生成式主脑。
5. **步后状态验收与语义防死循环**：替代易误判的纯像素对比，150ms 并发判断“上步目标达成否 / 有无阻断弹窗 / 页面加载完否 / 需人类接管否”。
6. **语音语义打断判断（Semantic Barge-in）**：区分用户“嗯嗯/好的”附和（不打断播报）与“等等/不对”实质打断，并判定说话是否结束。

### 4.3 BYOK 厂商中立与优雅降级接口
为严守用户自定义 LLM（BYOK）承诺，绝不强绑单家服务商，`DecisionPlane` 定义中立接口并支持 3 种后端自动适配：

```typescript
export interface DecisionQuestion {
  id: string;
  type: 'binary' | 'choice' | 'score';
  prompt: string;
  options?: string[]; // choice 最多 255 项
}

export interface DecisionResult {
  id: string;
  winner: string | boolean | number;
  confidence: number; // 0.0 ~ 1.0 校准置信度
  probabilities?: Record<string, number>;
}

export interface DecisionPlaneProvider {
  readonly kind: 'native_decision_api' | 'llm_structured_fallback' | 'local_classifier';
  evaluate(input: MultimodalContext, questions: DecisionQuestion[]): Promise<DecisionResult[]>;
}
```
* **首选后端**：用户配置了 Gemini Decisions API / 同类决策模型 Key（或官方 Cloud Pro 免配置后端默认开启）→ 享受 120ms 与 \$0 输出费用。
* **通用 BYOK 自动降级**：若用户仅配置了普通 OpenAI / DeepSeek / Anthropic / Ollama Key → 自动合并问题并透明降级为 **Tier 1 快模型 + Strict JSON Schema**，零配置摩擦、100% 功能可用。

---

## 5. 统一执行总线（ExecutionRouter）与 4 层混合电脑操控栈

### 4.1 三模式执行路由器（`ExecutionRouter`）

`ExecutionRouter` 接收 Planner 发起的意图与工具需求，结合用户全局配置 `executionMode` 与单次覆盖指令（`/host`、`/virtual`）决定实际执行驱动：

```typescript
export type ExecutionMode = 'host_native' | 'virtual_stage' | 'auto';

export interface RouteDecision {
  target: 'host' | 'virtual_browser' | 'virtual_desktop';
  reason: string;
  requirePipVisible: boolean;
}
```

* **`host_native`**：强制在宿主机执行，优先走 L0（MCP/系统命令），其次 L2（AX/UIA 控件树），最后 L3（视觉定位）。
* **`virtual_stage`**：严格限制在画中画虚拟浏览器（及未来沙盒虚拟桌面）中执行；**任何尝试调用宿主机键鼠/文件系统破坏性工具的动作都会被策略层拦截**（只允许用户显式授权的下载/导出目录交互）。
* **`auto`（智能切换）**：
  * 涉及网页浏览、信息检索、跨站比价、填写 Web 表单、后台定时任务 → 自动路由至 `virtual_browser` 并平滑展开画中画小窗，**绝不抢占用户主屏鼠标**。
  * 明确提及当前屏幕内容（“帮我改一下屏幕上这个表格”）、本机原生软件（微信、Excel、Finder/资源管理器、本地 IDE）、或系统设置 → 自动路由至 `host`。

### 4.2 4 层混合操控栈（由快到慢，拒绝低效盲点）

1. **L0 协议与工具直连（10~100ms，最高优先级）**
   * 内置标准 **MCP Client（Model Context Protocol）**，支持 stdio / Streamable HTTP MCP Server。
   * 内置跨平台基础系统安全工具集（剪贴板读写、应用启动/聚焦、安全目录文件读写、Shell 受控执行）。
2. **L1 浏览器画中画引擎（100~300ms，Browser PiP Driver）**
   * **零下载优先复用系统浏览器**：优先通过 Playwright Core (`playwright-core`) 探测并拉起本机已安装的 Chrome 或 Edge（Win10/11 默认内置），**彻底省去 ~180MB Chromium 安装包体积**；仅在未检测到浏览器时才按需下载。
   * **持久化 AI 专属身份目录（Persistent Agent Profile）**：使用独立的长期持久化 `--user-data-dir` 启动隔离实例，用户只需对常用网站点一次“接管 → 扫码登录”，后续持久保留登录态；**严禁直接读取用户主浏览器的加密 Cookie 数据库**（既保护隐私又避免触发杀毒软件木马误报）。后续阶段可提供可选的官方主浏览器伴侣扩展（Companion Extension）以支持强企业内网 SSO 场景。
   * **结构化 DOM 操控**：提取页面精简后的 Accessibility Tree 并生成紧凑的元素编号映射（比纯视觉定位快 5~10 倍且零误点）。
   * **实时画中画推流**：通过 CDP `Page.startScreencast` 将实时 JPEG/WebP 帧推送到桌面 PiP 悬浮窗（动态帧率：操作中 15~24fps，静止时 0fps 零占用）。
   * **无缝人工接管（Take Over）**：当用户点击 PiP 窗口的“接管”按钮，PiP 窗口的鼠标点击、滚轮、键盘事件直接映射为 CDP `Input.dispatchMouseEvent` / `Input.dispatchKeyEvent` 注入后台浏览器；完成后点“交回”，Agent 读取最新 DOM 状态继续执行。
3. **L2 系统无障碍控件树（300~800ms，Native OS Driver）**
   * 调用 Rust `AccessibilityProvider` 抓取当前焦点窗口的精简 UI 树（过滤不可见/装饰节点，保留可交互控件名称、类型、值、坐标边界）。
   * 支持 **Set-of-Mark（SoM）混合模式**：在截帧副本上叠加极简编号标签发送给多模态模型，模型直接返回目标 `mark_id` 执行精准点击/输入。
   * **动作批处理（Action Batching）**：支持单次 Tool Call 合并执行连贯原子动作（如 `[focus_input, clear, type_text, press_enter]`），大幅减少 LLM 往返延迟。
4. **L3 纯视觉定位兜底（1~3s，Vision Grounding）**
   * 当目标软件为自绘 UI（Canvas、Electron 未开启无障碍、游戏、远程桌面）导致 L2 控件树为空时，自动降级到视觉眼模型（复用主脑多模态能力，或调用用户配置的专用轻量视觉定位模型如 UI-TARS / OmniParser 服务）。

---

## 6. 本地安全通信、防注入与杀软友好防护架构

### 6.1 跨进程安全防提权（关键安全设计）
由于 Agent Core Sidecar 具备强大的本地与浏览器操控能力，**必须防止本地恶意网页或其他进程擅自连接 Sidecar**：
* Sidecar 仅绑定环回地址 `127.0.0.1` 随机可用端口（或操作系统受限权限 Unix Domain Socket / Windows Named Pipe）。
* Tauri Rust 主进程在拉起 Sidecar 时，生成一个 **256-bit 一次性随机 Session Token**，仅通过子进程 `stdin` 一次性传入（不暴露在命令行参数中，防止 `ps aux` 窥探）。
* 所有 IPC/WS 连接首帧必须完成 HMAC/Token 鉴权，并严格校验 Origin。

### 6.2 三色权限闸门与间接提示词注入防御（Indirect Prompt Injection Defense）
桌面与浏览器 Agent 面临的最大真实攻击面是**恶意网页/邮件/PDF 中隐藏的间接提示词注入**（诱导 Agent 偏离原始目标删文件或窃取凭证）。架构采用三层纵深防御：
1. **不可信数据硬隔离（Untrusted Content Tagging）**：所有来自网页 DOM、屏幕 OCR、外部文档与第三方 MCP 的数据，严禁直接拼接为系统/用户指令，统一包裹在 `<untrusted_data source="...">` 边界内。
2. **原始意图对齐防火墙（DecisionPlane 独立审查）**：在 `packages/security-guard` 拦截中间件中，将**用户最原始指令**、**当前屏幕画面**与**待执行工具参数**送交 `DecisionPlane` 做独立一致性与危险定级（`READ_ONLY` 绿 / `MUTATING` 黄 / `FORBIDDEN` 红），任何偏离原始意图的越权跳转立即熔断。
3. **不可伪造的原始参数审批弹窗**：命中黄色动作挂起等待确认时，审批浮窗**禁止仅展示模型自述的“解释理由”**，必须醒目硬渲染真实的底层机械参数（如真实文件路径、完整 Shell 命令、目标域名/收件人），防止被注入模型用温和话术欺骗用户点确认。

### 6.3 独立线程硬件急停（Kill Switch）与杀毒软件白名单友好设计
* **按需挂载、待机零钩子（防误报键盘记录木马）**：严禁常驻挂载全局低级键盘钩子（如 Windows `WH_KEYBOARD_LL`）！全局唤醒使用操作系统标准安全的 `RegisterHotKey` / macOS Carbon/CG 快捷键 API；仅在 `Host Native Acting` 本机操控真正激活的短暂窗口期内动态挂载急停监听（检测 400ms 双击 `ESC` 或鼠标剧烈抢夺），任务结束立即卸载，彻底规避 Windows Defender / 360 / 火绒等安全软件误报。
* 一旦触发急停，Rust 层立刻将本地原子标志 `INPUT_INJECTION_LOCKED` 置为 `true`，直接丢弃所有在途键鼠事件并通知 Agent Core 终止任务链。

### 6.4 精瘦打包与双源镜像分发设计（面向大众与国内网络优化）
* **极致主包瘦身（目标 < 70MB）**：主安装包仅包含 Tauri 原生壳、Tree-shaken Sidecar（`playwright-core` 无浏览器二进制）及轻量 ~2MB Silero VAD；浏览器默认复用系统 Chrome/Edge，离线高精度 `sherpa-onnx` ASR/TTS 模型作为可选免费资源包在 App 内按需懒加载。
* **双源自动测速镜像**：所有可选本地语音包、主题包与自动更新清单同时部署海外 CDN（GitHub/Cloudflare）与国内高速镜像源，启动下载前自动测速优选，解决国内用户下载超时痛点。
* **商业级正版签名**：macOS 采用 Apple Developer ID 签名与公证（Notarization）；Windows 采用微软官方 **Azure Trusted Signing**（或 EV 证书）确保绕过 SmartScreen 拦截并建立杀软信誉。

---

## 7. 流动极光球主题引擎架构（Extensible Orb Theme System）

为支持默认高质量 **Fluid Orb Shader（流动极光球）** 以及未来皮肤扩展，前端构建独立的渲染引擎层 `packages/orb-engine`：

```typescript
export type OrbState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'acting'
  | 'waiting_approval'
  | 'privacy_locked';

export interface OrbSignalFrame {
  timestamp: number;
  state: OrbState;
  audioAmplitude: number;        // 0.0 ~ 1.0 实时音量包络
  bands: [number, number, number]; // 低/中/高频能量
  progress?: number;             // 0.0 ~ 1.0 执行进度光弧
  pointerOffset: [number, number]; // 相对球心的归一化鼠标偏移
  colorScheme: 'light' | 'dark';   // 桌面主题自适应
}

export interface OrbThemePlugin {
  id: string;
  name: string;
  rendererType: 'webgl2' | 'canvas2d' | 'rive';
  mount(container: HTMLElement, config: OrbThemeConfig): void;
  update(signal: OrbSignalFrame): void;
  resize(width: number, height: number, dpr: number): void;
  unmount(): void;
}
```

* **性能约束**：
  * 待机状态（`idle`）自动降帧至 30fps（GPU 占用 < 2%）；语音交互或执行态恢复 60fps。
  * 电池低电量模式或无硬件加速环境自动平滑回退到 `canvas2d` 极简皮肤。
* **默认皮肤 `aurora-fluid` 实现要点**：使用 WebGL2 Fragment Shader，结合 3D Simplex Noise 流体场、三色动态渐变调色板（随 `OrbState` 平滑插值过渡）、Fresnel 玻璃球边缘高光与 `audioAmplitude` 驱动的球体表面微弱有机形变。

---

## 8. Token 成本控制与极致节流架构（Token Economics Engine）

多模态语音与 Computer Use 的核心商业与体验瓶颈在于 Token 成本及上下文膨胀导致的推理延迟。Mingor 在 `packages/agent-core` 与底层驱动中原生构建 **7 层 Token 节流体系**，在保障任务成功率的同时将综合 Token 成本压低 **85% ~ 95%**。

### 7.1 七大工程节流机制

1. **事件驱动零空转（Zero-Idle & Frame Diff）**
   * **音频零空转**：Rust 层 Silero VAD 本地守门，无人声时 **0 Token** 发送；默认推荐本地 `sherpa-onnx`（ASR/TTS）转纯文本送 LLM，彻底规避高价持续音频流。
   * **视觉零空转与帧差去重**：禁止持续推送视频流；仅在屏幕相关提问或动作需视觉核验时按需抓帧。Rust `ScreenCapturer` 内置轻量感知哈希/像素帧差检测（`FrameDiff`），屏幕无实质变化时严禁重复上传图像。
2. **语义快照强剪枝（DOM / AX Pruning & Smart Cropping）**
   * Browser PiP 与 Native OS 驱动在本地对 DOM / AX / UIA 树进行强力剪枝：**仅保留当前视口内、可交互或承载核心语义文本的节点**，剥离全部样式/装饰容器，序列化为极紧凑行格式（如 `[12] btn "提交订单"`），将单页状态从 ~20,000 Token 压至 **400 ~ 1,200 Token**。
   * 确需视觉截帧时，默认下采样至长边 `1024px~1280px`（JPEG 75%），优先裁剪当前焦点窗口或目标局部区域（ROI），拒绝无脑上传 4K 多屏原图。
3. **上下文滑动窗口折叠器（`ContextCompactor`）**
   * 彻底消灭多步执行中的 $O(N^2)$ Token 滚雪球：所有早于 `currentStep - 1` 的历史步骤，自动**剥离全部历史图像附件与原始 DOM/控件树**，在本地折叠为单行结构化状态摘要（例如：`Step 3: Clicked [14] "Search" -> URL changed to /results`）。
4. **前缀固化 + Prompt Caching + MCP 工具按需加载**
   * 严格按 **“静态区（System Prompt + 精选工具 Schema）→ 半静态区（折叠任务摘要）→ 动态区（最新 1 帧状态 + 用户输入）”** 构造消息，确保 Anthropic / OpenAI / Gemini / DeepSeek 的 Prompt Caching 稳定命中（输入单价直降 75%~90%）。
   * **MCP Tool 动态路由（Lazy Tool Injection）**：当用户挂载大量 MCP Server 时，禁止一次性将数十上百个工具 Schema 塞入上下文；先由本地轻量检索/意图匹配筛选出当前任务最相关的 5~10 个工具按需挂载。
5. **四级阶梯路由与动作批处理（Tiered Routing & Action Batching）**
   * **Tier 0（本地确定性规则，0 Token / < 20ms）**：高频基础指令（打开指定应用、调节静音、切换模式、截图）直接由本地规则引擎命中执行，不经过 LLM。
   * **Tier 1（低价快模型）**：日常闲聊、意图路由、语音安抚、常规控件定位与简单填表，由低成本快模型处理（成本为旗舰模型的 1/10 ~ 1/30）。
   * **Tier 2（旗舰强模型）**：仅在复杂跨软件规划、异常反思重规划或高难度视觉理解时按需升级。
   * **Action Batching**：协议允许模型单次返回可确定连续执行的微动作批序列（如 `[focus, clear, type, enter]`），将多轮往返合并为 1 次调用。
6. **确定性技能缓存与局部自愈（Skill Caching & Self-Healing）**
   * 首次由 LLM 成功执行的高频多步任务，可沉淀为本地结构化确定性 Skill（基于语义节点选择器与 MCP 调用链）。后续同指令直接 **0 Token 确定性回放**；仅当某一步因界面改版失败时，自动局部唤醒 LLM 做单步定位自愈并更新 Skill。
7. **防死循环与预算熔断器（`LoopAndBudgetGuard`）**
   * 强制绑定于每个 Agent Execution Loop：一旦检测到**连续 3 步屏幕/DOM 状态无实质变化**，或达到用户设定的单任务 `maxSteps` / `maxTokenBudget` 阈值，立即挂起任务并提示用户决策，彻底杜绝失控死循环烧钱。

### 7.2 核心接口契约草案

```typescript
export type CostPreset = 'eco' | 'balanced' | 'performance';

export interface TokenBudgetPolicy {
  preset: CostPreset;
  maxStepsPerTask: number;          // 默认 15 步
  maxTokensPerTask: number;         // 默认 50_000 Token 熔断提醒
  maxImageDimensionPx: number;      // eco: 1024, balanced: 1280, performance: 1600
  keepRawVisualHistorySteps: number; // 强制 <= 1，历史旧图即时剥离
  enablePromptCaching: boolean;     // 默认 true
  enableLocalTier0Rules: boolean;   // 默认 true
  maxLoopStagnationSteps: number;   // 连续无变化步数上限，默认 3
}

export interface ContextCompactor {
  /** 剥离过旧步骤的图片与原始 DOM/AX 树，折叠为紧凑文本轨迹 */
  compact(turns: AgentStepRecord[], policy: TokenBudgetPolicy): ModelMessage[];
}
```

### 7.3 典型场景 Token 成本基准目标（以 6 步网页调研整理任务为例）
* **Eco / Balanced 模式**：单次任务总消耗控制在 **3,000 ~ 8,000 Token**（折算约 \$0.002 ~ \$0.01 / 次）。
* **高频 Skill 确定性回放**：单次任务总消耗 **0 ~ 500 Token**。

---

## 9. Open-Core 商业扩展边界设计（`packages/extensions-api`）

为了保证开源仓库 100% 干净、无闭源耦合，同时让未来商业版（Official / Pro / Enterprise）能够无缝叠加能力，开源 Core 仅定义标准扩展接口并在启动时按需发现注入：

```typescript
export interface MingorExtensionHost {
  registerAuthProvider?(provider: AuthProvider): void;           // 官方一键登录 / SSO
  registerModelGateway?(gateway: ManagedModelGateway): void;     // 官方零配置免 Key 云路由
  registerSandboxDriver?(driver: RemoteSandboxDriver): void;     // 云端并行虚拟小桌面
  registerThemeCatalog?(catalog: ThemeCatalogProvider): void;    // 官方动态皮肤商店
  registerPolicyProvider?(policy: EnterprisePolicyProvider): void; // 企业集中安全策略下发
}
```

* **单向依赖铁律**：开源 Core 对商业扩展零编译期依赖；未加载任何扩展时，产品即为 100% 完整可用的社区开源 BYOK 版本。
