# Mingor（OpenMingor）正式设计与实施文档中心

> **官方品牌与开源组织**：
> * **官方桌面产品品牌**：**Mingor**（中文亲切代称：**明哥**；寓意：*Ming 明 + Orb 流动极光球*）
> * **开源引擎与 GitHub 组织**：**OpenMingor**（`https://github.com/OpenMingor`）
> * **商业与开源双轨策略**：开源核心采用 Apache-2.0 + CLA（`OpenMingor/mingor`），官方签名发行版、云端加速路由与企业级能力通过独立私有仓（`OpenMingor/mingor-pro` 等）解耦组装，详见 [ORG_AND_REPOS_DESIGN.md](./ORG_AND_REPOS_DESIGN.md)。

## 项目定位一句话

**Mingor**（由 **OpenMingor** 开源核心驱动）是一款面向普通用户开箱即用、支持自定义 LLM（BYOK & Local-first）、跨 macOS 与 Windows 的**多模态桌面 AI Agent**：以可换肤的**流动极光球（Fluid Orb）**常驻桌面，支持**实时语音对话 + 静默办公快捷键文字/图片指挥**、**语音/浮窗文本双模输出**，并可由用户自由配置 **本机原生操控 / 画中画虚拟小窗 / Agent 自动切换** 三种电脑执行模式。

## 文档导航

| 文档 | 核心内容 | 适用对象 |
| :--- | :--- | :--- |
| [PRODUCT_DESIGN.md](./PRODUCT_DESIGN.md) | 完整产品设计文档（PRD）：用户画像、三态交互矩阵、输入/输出/执行配置体系、流动极光球主题规范、安全与隐私体验 | 产品、设计、前端、全员 |
| [TECHNICAL_ARCHITECTURE.md](./TECHNICAL_ARCHITECTURE.md) | 完整技术架构文档：Tauri v2 + Rust 跨平台抽象层、双轨极速语音链路、4 层混合电脑操控栈、画中画虚拟小窗、插件扩展接口 | 架构师、Rust/TS 工程师、AI Coding |
| [ORG_AND_REPOS_DESIGN.md](./ORG_AND_REPOS_DESIGN.md) | GitHub 组织与多仓设计：公开仓 vs 私有商业仓物理边界、单向依赖架构、Apache-2.0 + Open-Core + CLA + 商标治理方案、双版本构建流 | 创始人、技术负责人、法务/开源治理 |
| [AI_CODING_GUIDE.md](./AI_CODING_GUIDE.md) | AI Coding 工程实施圣经：架构红线、目录规范、接口先行工作流、原子化 Task 拆解、验收标准（DoD）与上下文加载规范 | AI 编程助手（Antigravity / Codex / Cursor 等）与开发者 |
| [ROADMAP.md](./ROADMAP.md) | 分阶段研发路线图：Phase 1 ~ Phase 4 里程碑交付物、性能指标预算、商业化对齐节点与风险应对 | 创始人、项目管理、社区贡献者 |

## 核心设计共识速览

1. **双端一等公民**：macOS 与 Windows 从 Day 1 通过 Rust Trait 平台抽象层同步设计，配合双端 CI 防止后期跨端返工。
2. **办公全天候可用**：语音（可随时打断）与静默快捷键弹窗（文字 + 粘贴/框选图片）双模输入；语音播报、浮窗文本气泡、智能跟随三种输出自由配置。
3. **三种操控模式可配**：`Host Native`（本机原生）、`Virtual Stage`（画中画虚拟浏览器/小桌面）、`Auto`（Agent 自动分流）。
4. **视觉可扩展**：默认采用 GPU 加速的 **Fluid Orb Shader（流动极光球）**，通过统一状态信号协议支持未来无限主题与皮肤扩展。
5. **开箱即用 + 商业化受限开源**：零 Python 运行时依赖打包分发；开源核心采用 **Apache-2.0 + CLA + 商标保护**，商业云服务与企业级能力通过独立私有仓与 `extensions-api` 解耦。
6. **极致 Token 节流与双平面决策架构**：引入 **Decision Control Plane（120ms / \$0 输出费用的决策控制面，原生适配 Gemini Decision 2 / Jev 等并支持 BYOK 自动降级）+ 7 层 Token 节流体系**，将常规任务成本压低 85%~95%，同时实现毫秒级多模态安全与防提示词注入审查。
7. **商业级工程健壮性**：从架构期提前消解焦点抢夺、多屏高 DPI 偏移、杀毒软件误报、间接提示词注入、浏览器登录态保活、主安装包瘦身（< 70MB）与国内外双源下载加速等真实落地暗坑。
