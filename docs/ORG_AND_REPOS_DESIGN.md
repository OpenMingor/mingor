# OpenMingor GitHub 组织规划、公私仓分离与开源商业治理设计

> **正式 GitHub 组织**：`https://github.com/OpenMingor`  
> **官方商业品牌 / 桌面 App 名**：`Mingor`（中文亲切代称：**明哥**；商业版：`Mingor Pro` / `Mingor Cloud`）  
> **开源引擎名**：`OpenMingor`  
> **核心策略**：**Apache-2.0（开源核心）+ Open-Core（商业扩展闭源）+ CLA（贡献者协议）+ 独立商标权保护**

这份文档用于指导 **OpenMingor** 组织下的多仓库治理，从第一天就把**公开仓库、私有仓库、代码依赖边界、双版本发版流水线、品牌商标与法务治理**全部规范到位，避免后期商业化时发生“代码剥离困难、私有分支合并地狱、版权归属不清”等常见开源创业隐患。

---

## 1. OpenMingor 组织仓库全景规划

在 `https://github.com/OpenMingor` 组织下，按 **“公开开源生态”** 与 **“私有商业核心”** 两大阵营规划仓库，初期只需先建 **P0 必备仓**，随发展按需启用 P1/P2 仓：

### 1.1 公开仓库（Public — 增长引擎、信任基石与生态聚集地）

| 仓库名 | 优先级 | 开源协议 | 职责与内容边界 |
| :--- | :---: | :--- | :--- |
| **`OpenMingor/mingor`**（主仓库） | **P0** | Apache-2.0 + CLA | **核心桌面端 Monorepo**：Tauri v2 (Rust) 桌面壳、React/WebGL2 UI、Agent Core Sidecar、本机操控驱动、画中画浏览器驱动、MCP Client、`extensions-api` 接口规范、默认开源极光球皮肤。确保 100% 完整可编译、开箱好用 |
| **`OpenMingor/themes`** | P1 | Apache-2.0 / CC | **官方与社区皮肤主题库**：存放 `.mingortheme` 标准规范、Shader/Rive 皮肤开发模板及社区贡献的免费皮肤，拉动审美传播与社区活跃度 |
| **`OpenMingor/skills-and-mcp`** | P1 | Apache-2.0 | **精选桌面技能与 MCP 配置目录**：面向普通用户的常用自动化技能模板（如查机票、整理账单、日报助手）与安全验证过的 MCP 清单 |
| **`OpenMingor/docs`** | P1 | CC-BY-4.0 / MIT | **公开文档站**（Mintlify / VitePress / Docusaurus）：用户使用手册、隐私安全白皮书、BYOK 模型配置教程、插件/主题开发文档 |
| **`OpenMingor/.github`** | **P0** | Apache-2.0 | **组织级公开主页与治理模板**：GitHub Org Profile README、统一 Issue/PR 模板、`SECURITY.md`、行为准则、CLA 配置文件 |

### 1.2 私有仓库（Private — 商业护城河、云服务与官方发行）

| 仓库名 | 优先级 | 权限 | 职责与内容边界 |
| :--- | :---: | :--- | :--- |
| **`OpenMingor/mingor-pro`**（商业发行组装仓） | **P0** | Private | **官方商业/正版桌面端组装与签名发版仓**：引用公开主仓 Core，注入官方闭源扩展插件（一键登录、云端加速路由、限定 Pro 皮肤）、正式品牌视觉资产、macOS 公证与 Windows Azure Trusted Signing 配置及自动更新签名私钥引用（仅存 GitHub Secrets） |
| **`OpenMingor/mingor-cloud`** | P1 | Private | **云端后端服务**：用户账号与订阅计费（Stripe/微信/支付宝）、低延迟语音与多模态 LLM + DecisionPlane 统一路由网关（免 Key 订阅）、跨设备配置/技能同步服务 |
| **`OpenMingor/mingor-sandbox-infra`** | P2 | Private | **云端虚拟小桌面调度基础设施**：按需拉起/休眠的云端隔离 Linux/Chrome 沙盒容器集群、WebRTC 推流网关与计费计量 |
| **`OpenMingor/brand-assets`** | **P0** | Private | **官方核心品牌资产与设计源稿**：高精 Logo 矢量稿、商标注册文件、官网宣传视频、Pro 限定动态皮肤源文件（防止未授权商用） |
| **`OpenMingor/website`** | P1 | Private | **官网与下载落地页**：产品官网、定价页、账号控制台、更新日志与分发 CDN 配置 |

---

## 2. 公开主仓 Monorepo 目录设计（`OpenMingor/mingor`）

公开主仓在物理目录上就必须清晰隔离核心与扩展接口，确保代码极度整洁：

```text
mingor/
├── .github/
│   ├── workflows/
│   │   ├── ci-cross-platform.yml    # macOS + Windows 双端自动编译与单测
│   │   └── release-community.yml    # 社区开源版自动构建
│   └── PULL_REQUEST_TEMPLATE.md
├── apps/
│   └── desktop/                     # Tauri v2 桌面端应用
│       ├── src/                     # React 19 UI（悬浮球、快捷弹窗、浮窗HUD、画中画、设置）
│       └── src-tauri/               # Rust 原生桌面壳
│           └── src/
│               ├── platform/        # 严守跨平台 Trait 边界
│               │   ├── traits.rs
│               │   ├── macos/
│               │   └── windows/
│               ├── audio/           # CPAL + WebRTC AEC + Silero VAD + sherpa-onnx
│               ├── security/        # Kill Switch 急停线程 + Session Token IPC 鉴权
│               └── commands/        # 暴露给 WebView 的 Tauri Commands
├── packages/
│   ├── shared/                      # 跨端共享 TypeScript 类型、IPC 协议 Schema、配置校验 (Zod)
│   ├── orb-engine/                  # 流动极光球渲染引擎 + 默认开源主题包 (WebGL2/Canvas2D)
│   ├── agent-core/                  # Agent Sidecar 核心（双脑路由、流式语音调度、状态机、记忆）
│   ├── security-guard/              # 三色动作策略引擎（Action Guard）与审计日志模块
│   ├── drivers/                     # 统一执行总线驱动层
│   │   ├── router/                  # ExecutionRouter (Host / Virtual / Auto)
│   │   ├── mcp/                     # MCP Client 驱动
│   │   ├── host-native/             # 本机原生驱动（调用 Rust AX/UIA + SoM + Vision）
│   │   └── browser-pip/             # Playwright + CDP 画中画驱动 + 人工接管通道
│   └── extensions-api/              # 【关键边界】商业与第三方扩展标准接口（仅类型与注册钩子）
├── docs/                            # 架构与设计文档
├── LICENSE                          # Apache License 2.0
├── NOTICE                           # 版权声明与第三方致谢
├── TRADEMARK.md                     # 品牌与商标使用政策（代码开源，品牌专属）
├── CONTRIBUTING.md                  # 贡献指南（含 CLA 签署说明）
└── SECURITY.md                      # 负责任的安全漏洞披露指南
```

---

## 3. 公私仓协作模式：彻底避开“Fork 合并地狱”

很多 Open-Core 项目早期犯过的最大架构错误，是把公开仓 Fork 一份到私有仓直接改代码——结果 3 个月后冲突成山，再也同步不了。

**Mingor 必须采用“单向组合依赖（Composition over Forking）”模式：**

```mermaid
flowchart LR
    PUB["公开仓: OpenMingor/mingor (Apache-2.0)<br/>Core + UI + Drivers + extensions-api"]
    PRO_EXT["私有仓模块: commercial-extensions/<br/>Cloud Auth / Managed LLM / Pro Themes / Enterprise Policy"]
    PRO_BUILD["私有组装仓: OpenMingor/mingor-pro<br/>引用公开仓 Core + 注入私有扩展 + 官方签名证书"]

    PUB -->|"Git Submodule 或受控版本依赖<br/>(严格单向，公开仓零感知私有仓)"| PRO_BUILD
    PRO_EXT -->|"编译期静态注册实现 extensions-api"| PRO_BUILD
    PRO_BUILD -->|"CI/CD 自动签名公证"| REL["官方正式版安装包<br/>(macOS .dmg / Windows .msi)"]
    PUB -->|"独立 CI 构建"| COMM["社区纯开源版<br/>(Community Build)"]
```

### 运转铁律
1. **单向依赖**：公开仓里**永远不出现**任何付费判断 `if (isPro)` 业务逻辑、云端计费 URL、闭源密钥或私有 API 路径；只保留中立的 `extensions-api` 钩子。
2. **功能上浮清晰**：所有属于基础产品体验的迭代（更流畅的极光球、更快的本机操控、更好的浏览器画中画、更强的安全护栏）都在**公开仓**开发，社区和官方版同时受益。
3. **商业能力外挂**：凡涉及云账号、一键免 Key 托管模型、云端虚拟桌面、企业权限中心、限定商业皮肤的功能，全部在私有仓实现 `extensions-api` 接口，在构建官方发行版时打包合入。

---

## 4. 商业化开源治理落地清单（建仓 Day 1 执行）

### 4.1 协议与版权归属（Apache-2.0 + CLA）
* **主仓根目录放置标准 `LICENSE`（Apache-2.0）与 `NOTICE`**。
* **启用自动化 CLA 机器人**（推荐 GitHub App：`CLA Assistant` 或自托管 `contributor-assistant/github-action`）：
  * 任何外部开发者提交的第一个 PR 都会自动要求点击签署 CLA（授予项目组织对其贡献代码的非独占商业与再授权权利，同时保留作者署名权）。
  * **价值**：让你永远保有 100% 的商业策略弹性（未来无论是做企业双协议授权，还是局部调整新版本协议，均无法律障碍）。

### 4.2 品牌与商标保护（`TRADEMARK.md` 核心原则）
Apache-2.0 第 6 条明确规定**不授予商标使用权**。在 `TRADEMARK.md` 中清晰声明：
1. 允许任何人基于 Apache-2.0 修改、编译和分发源代码；
2. **禁止**未经书面授权，在修改后的二次分发版本或商业产品中继续使用官方品牌名、官方 Logo 或高度混淆的官方旗舰视觉标识；
3. 二次分发版须明确更名，并注明“基于 `OpenMingor` 开源核心构建，非 `Mingor` 官方出品”。

### 4.3 安全与仓库权限最小化
* 开启 GitHub Branch Protection：`main` 分支禁止直接 force push，必须通过 macOS + Windows 双端 CI 检查与 Code Review 才能合入。
* 开启 GitHub Secret Scanning 与 Push Protection，防止开发者误将测试用 LLM API Key 或签名证书提交到公开仓。
* 官方代码签名证书（Apple Developer ID Certificate、Windows EV/OV Code Signing Certificate）和自动更新私钥，**严禁进入任何仓库**，仅存于私有仓的受保护 GitHub Environment Secrets 中。

---

## 5. Mingor / OpenMingor 正式命名与全局标识规范

以下全局标识符已随 **OpenMingor** 组织创建正式锁定，全仓代码与配置严格保持一致：

| 项目 | 正式标准值 | 说明 |
| :--- | :--- | :--- |
| **GitHub Organization** | `https://github.com/OpenMingor` | 统一承载所有公开与私有仓 |
| **开源核心主仓库** | `https://github.com/OpenMingor/mingor` | Apache-2.0 + CLA 开源主仓 |
| **桌面应用显示名** | `Mingor` | macOS `.app` 与 Windows 开始菜单显示名（中文代称：明哥） |
| **系统唯一包标识（Bundle ID）** | `ai.mingor.desktop` | Tauri `identifier`、macOS Keychain Service Name、Windows AppUserModelID |
| **自定义协议唤醒（Deep Link）** | `mingor://` | 用于 OAuth 回调、一键安装技能包/主题包 |
| **主题包与技能包后缀** | `.mingortheme` / `.mingorskill` | 专属生态文件格式 |
| **本地配置目录** | `~/.mingor/` 或系统标准 AppData 目录 | 存放配置文件、审计日志、本地语音模型包 |
| **官方域名预留建议** | `mingor.ai` / `mingor.app` / `openmingor.dev` | 建议第一时间同步注册保护 |
