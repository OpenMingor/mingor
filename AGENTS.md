# AGENTS.md — Mingor (OpenMingor) AI Coding 工程宪法

任何在本仓库工作的 AI 编程助手与开发者必须严格遵守以下规范。完整背景见 `docs/AI_CODING_GUIDE.md` 与 `docs/TECHNICAL_ARCHITECTURE.md`。

## 不可违背的 11 条工程红线

1. **跨平台隔离红线**：严禁在 `apps/desktop/src/`、`packages/*` 或 Rust 通用业务中散落 OS 分支判断。一切 macOS / Windows 差异必须收口在 `apps/desktop/src-tauri/src/platform/{macos,windows}/` 并实现 `platform/traits.rs` 统一契约。
2. **零 Python 运行时依赖红线**：核心功能（VAD、ASR、TTS、截屏、控件树、浏览器操控）禁止强依赖本地 Python 环境。
3. **安全护栏不可绕过红线**：一切执行驱动调用前必须经由 `packages/security-guard` 三色策略中间件；一切本机键鼠注入前必须检查 Rust 层 `INPUT_INJECTION_LOCKED` 急停锁。
4. **本地 IPC 必须鉴权红线**：Agent Core Sidecar 严禁监听 `0.0.0.0` 或无鉴权端口，必须仅绑定 `127.0.0.1` 且首帧强校验父进程经 `stdin` 注入的 256-bit Session Token。
5. **密钥零明文落盘红线**：所有 API Key 严禁明文写入普通配置文件或日志；默认收口在跨平台 `SecretProtectionProvider` 的权限隔离加密凭证库 `credentials.vault`（Windows 使用系统原生 DPAPI `CryptProtectData`、macOS 使用 `0600` 设备绑定 AES-256-GCM，免系统密码框打扰），并保留可选系统原生钥匙串模式。
6. **Open-Core 边界红线**：本公开主仓内严禁出现付费判断、订阅计费代码、私有 API 域名或闭源密钥；一切商业扩展点只通过 `packages/extensions-api` 中立接口暴露。
7. **契约先行红线**：任何跨进程消息与配置变更，必须先更新 `packages/shared` 的 Zod Schema 及 Rust 对应结构体，再修改两端实现。
8. **禁止假实现与跳过验证红线**：禁止用 `TODO` 或假数据宣称完成；未实际运行编译与测试前绝不宣称通过。
9. **Token 节流与防膨胀红线**：严禁向 LLM 传递未剪枝的全量 DOM/AX 树；严禁空闲态持续推音视频流；历史上下文严禁保留超过 1 步旧图与旧 DOM；所有多步循环必须绑定 `LoopAndBudgetGuard`。
10. **防间接提示词注入与真实参数审批红线**：一切外部网页/屏幕/文件/第三方 MCP 内容必须包裹在 `<untrusted_data>` 边界内；黄色审批弹窗必须硬渲染不可伪造的原始机械参数（真实路径/完整命令/目标域名）。
11. **杀软友好与隐私最小侵入红线**：严禁待机常驻低级全局键盘钩子（`WH_KEYBOARD_LL`），急停仅在 `Acting` 窗口期按需挂载；严禁读取用户主浏览器加密 Cookie 数据库；所有屏幕/点击坐标必须使用 `DisplayNormalizedCoord` 并通过 `FocusTracker` 隔离 Mingor 自身焦点。

## Git 提交规范（国际开源标准）

- 每个重要功能步骤或里程碑通过校验后，必须及时执行原子化 `git commit`。
- 所有 Commit Message 必须使用**纯英文**，严格遵循 [Conventional Commits](https://www.conventionalcommits.org/) 格式（`<type>(<scope>): <imperative summary>`，例如 `feat(orb): add WebGL2 fluid aurora shader`、`fix(security): harden untrusted_data tag escaping`、`docs(arch): add DecisionPlane control plane design`）。

## 提交前必跑校验命令

```bash
pnpm -r typecheck
pnpm -r test
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```
