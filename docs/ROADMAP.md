# Mingor（OpenMingor）分阶段研发路线图与商业化演进规划

> **官方品牌 / 开源组织**：`Mingor` / `OpenMingor`（`https://github.com/OpenMingor`）  
> **核心节奏**：每个 Phase 都产出**可演示、可实测、具备独立用户价值**的里程碑版本，拒绝长期黑盒开发。

---

## 1. 全景里程碑总览

```mermaid
flowchart LR
    P1["Phase 1 (v0.1 Alpha)<br/>悬浮极光球 + 双模输入输出<br/>+ 自定义 LLM + 极速语音"]
    P2["Phase 2 (v0.2 Public Launch)<br/>本机原生极速操控 + MCP<br/>+ 三色安全护栏与急停"]
    P3["Phase 3 (v0.5 Beta)<br/>画中画虚拟浏览器 PiP<br/>+ 一键接管 + 三模式自动切换"]
    P4["Phase 4 (v1.0 Official & Pro)<br/>内置本地离线语音 + 签名分发<br/>+ Mingor Cloud 商业化上线"]

    P1 --> P2 --> P3 --> P4
```

---

## 2. 分阶段详细规划

### Phase 1：双模桌面交互底座与流动极光球（v0.1 Internal Alpha）
* **核心目标**：验证“颜值 + 极速响应 + 办公静默可用”的第一印象。
* **核心交付**：
  * macOS & Windows 跨平台透明置顶悬浮球（默认 `Aurora Fluid` WebGL2 流动极光球 + `Minimal Halo` 省电主题，支持设置页一键换肤）。
  * 全局快捷键静默弹出文字/图片输入框（支持粘贴截图与局部框选）。
  * 输出模式自由切换：`智能跟随` / `语音播报` / `纯浮窗静音气泡`。
  * 自定义 LLM 路由（国内外直连模型预设 + 0-Key 首次体验沙盒）+ 可选 `DecisionPlane` 控制平面（原生适配 Gemini Decision 2 等 120ms 决策模型 + 普通快模型自动降级）+ 系统钥匙串安全存储。
  * 双轨语音链路（默认 Push-to-Talk 防误触 + Realtime 直连 / 级联双轨 + 本地 Silero VAD 毫秒级打断 + 中途插话转向 `Steerable Loop`）。
  * 内置 Token 节流底座（`ContextCompactor` 上下文折叠、Prompt Caching 分层、`LoopAndBudgetGuard` 预算熔断、Eco/Balanced/Performance 三档开关与实时用量面板）。
* **阶段验证指标（SLA）**：
  * 主安装包体积控制在 **< 70MB**，悬浮球待机常驻内存 < 90MB，GPU 占用 < 3%；
  * 本地 VAD 语音打断停播延迟 < 150ms，`DecisionPlane` 路由与安全审查延迟 < 170ms；
  * 快捷文字弹窗唤起耗时 < 80ms。

### Phase 2：本机原生极速操控、MCP 与安全护栏（v0.2 首次开源公开发布）
* **核心目标**：打通“说/打一句话就能飞快操控本机软件”，配齐商业级安全机制，适合在 GitHub / X / 即刻 / Product Hunt 做第一波高热度公开演示。
* **核心交付**：
  * 落地统一 `ExecutionRouter` 与 3 模式配置 UI（本阶段激活 `Host Native`，预留 `Virtual Stage` 与 `Auto` 扩展位）。
  * 接入标准 MCP Client，支持可视化挂载本地与云端 MCP 工具（L0 毫秒级直控）。
  * 双端本机原生控制驱动：macOS（ScreenCaptureKit + AXUIElement + CGEvent）与 Windows（DXGI + UIA + SendInput），支持 Set-of-Mark 混合定位与纯视觉兜底。
  * 安全铁三角：三色动作权限与琥珀色审批浮窗 + 双击 `ESC` 硬件级急停 + 隐私应用黑名单自动断屏 + 操作审计时间轴。
* **阶段验证指标（SLA）**：
  * L0（MCP/系统命令）动作执行延迟 < 150ms；
  * L2（原生控件树提取 + 动作注入）本地端耗时 < 200ms（不含云端 LLM 推理时间）；
  * 双击 `ESC` 急停拦截成功率 100%，响应 < 30ms；
  * 剪枝后单窗口语义控件树控制在 400 ~ 1,200 Token，常规本地操作支持 Tier 0 零 Token 命中与帧差去重。

### Phase 3：画中画虚拟小窗与三模式自动切换（v0.5 Public Beta）
* **核心目标**：解决传统桌面 Agent “抢占鼠标键盘”的最大痛点，形成完整差异化壁垒。
* **核心交付**：
  * Browser PiP 隔离浏览器引擎（Playwright + CDP 精简 DOM 操控 + 动态帧率实时画中画推流）。
  * 桌面画中画小窗 UI + **“一键人工接管（Take Over）/ 交回 Agent”** 无缝接力（完美解决扫码登录、验证码与人工付款确认）。
  * 全面启用用户配置的 3 种执行模式：`本机原生` / `虚拟小窗` / `Agent 自动切换`。
  * 上线高频任务 **Skill Caching（确定性录制与自愈回放）**，重复性办公流程实现近 0 Token 极速复现。
  * 开放 `.mingortheme` 皮肤包与社区技能模板规范，启动公开 `OpenMingor/themes` 与 `OpenMingor/skills-and-mcp` 生态仓库。
* **阶段验证指标（SLA）**：
  * 6 步典型网页调研整理任务在 Balanced 模式下控制在 **3,000 ~ 8,000 Token**；沉淀为 Skill 后二次回放控制在 **0 ~ 500 Token**。

### Phase 4：面向普通用户开箱即用打磨与商业化启航（v1.0 Official & Cloud Pro）
* **核心目标**：抹平最后一道配置门槛，让非技术普通用户 3 分钟上手，正式启动 Open-Core 商业闭环。
* **核心交付**：
  * **内置免费本地语音包（`sherpa-onnx`）**：App 内一键下载轻量离线 VAD/ASR/TTS 模型包，不配云端语音 Key 也能极速对话。
  * **3 步极简 Onboarding 引导**（权限检测面板 + 模型连通性一键测试 + 场景预设）+ 官方代码签名、macOS 公证与静默自动更新。
  * **可选本地容器虚拟桌面插件**：为进阶用户提供基于 Docker / 轻量 VM 的完整 Linux 沙盒小桌面驱动。
  * **商业化层上线（私有仓独立发布）**：
    1. **Cloud 免配置订阅**：一键登录即享低延迟语音与顶配多模态路由，彻底免除 API Key 配置门槛；
    2. **云端并行虚拟小桌面（Cloud Sandbox）**：不耗本地资源，支持后台并行与关机续跑多任务；
    3. **官方限定动态主题商城 & 跨设备技能云同步**；
    4. **Enterprise 企业安全插件**：SSO 登录、集中安全策略下发与合规审计。

---

## 3. 关键技术风险与应对预案

| 风险项 | 影响程度 | 应对策略 |
| :--- | :---: | :--- |
| **macOS 辅助功能 / 录屏权限引导流失** | 高 | Onboarding 设计可视化权限向导与一键直达系统偏好设置；未授予本机操控权限前，仍可 100% 正常使用对话、MCP 与虚拟浏览器画中画，不阻塞首次体验 |
| **Windows 高 DPI 多屏缩放与点击焦点抢夺** | 高 | Rust 层强制使用 `FocusTracker` 记录最后外部活跃窗口防止误操作 Mingor 自身；所有坐标采用 `{ display_id, nx, ny }` 归一化协议在最底层按 DPI 换算，Phase 1 早期即在 Windows 实机/虚拟机完成透明悬浮窗 Spike 验证 |
| **恶意网页间接提示词注入（Indirect Prompt Injection）** | 高 | 所有网页 DOM / 屏幕文本强制包裹 `<untrusted_data>` 边界；`DecisionPlane` 独立审查待执行动作与用户原始意图的一致性；黄色审批弹窗强制渲染不可伪造的原始机械参数（真实路径/命令/域名） |
| **Windows Defender / 杀毒软件误报木马** | 高 | 待机态严禁常驻低级键盘钩子（`WH_KEYBOARD_LL`），急停仅在 `Acting` 短暂窗口动态挂载；严禁读取用户主浏览器 Cookie 数据库；发布采用 Apple Notarization + 微软 Azure Trusted Signing 代码签名并提交杀软白名单备案 |
| **安装包过大与国内用户模型下载失败** | 中 | 浏览器优先复用系统 Chrome/Edge（省 ~180MB），本地高精度 `sherpa-onnx` 语音包采用 App 内按需懒加载 + 海外/国内双 CDN 自动测速镜像；主安装包严控 < 70MB |
| **网页登录态反复验证与反爬拦截** | 中 | 采用持久化 AI 专属浏览器 Profile（一次“接管扫码”长期保活），不对抗 CAPTCHA，通过画中画小窗 **“一键人工接管”** 让用户 3 秒接力后自动续跑；后续可选主浏览器伴侣扩展支持强内网 SSO |
| **复杂任务 Token 消耗过大** | 中 | 坚持 L0（MCP）→ L1（精简 DOM 树）→ L2（精简 AX 树）优先策略，仅在必要时传低分辨率压缩截帧；通过“快脑 + 主脑”分级路由大幅压低日常交互成本 |
| **不同 LLM 视觉/工具调用能力差异大** | 中 | 在 `agent-core` 维护轻量级模型能力档案（Capability Registry），对弱工具调用模型自动启用更严格的结构化约束与单步校验，并在设置页提供推荐模型搭配提示 |
