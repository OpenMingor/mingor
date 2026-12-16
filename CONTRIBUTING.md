# Contributing to Mingor (OpenMingor)

欢迎参与 **OpenMingor**（`https://github.com/OpenMingor/mingor`）开源社区共建！

## 1. 工程规范与架构红线
提交代码前，请务必阅读 [AGENTS.md](./AGENTS.md) 与 [docs/AI_CODING_GUIDE.md](./docs/AI_CODING_GUIDE.md)，严格遵守 11 条工程红线（跨平台 Trait 隔离、安全护栏、防提示词注入、Token 节流与杀软友好原则）。

## 2. 贡献者许可协议（CLA）
为了保障 OpenMingor 社区的可持续发展与合法商业再授权弹性，向本仓库提交首个 Pull Request 时，贡献者需确认同意 **OpenMingor CLA（Contributor License Agreement）**：
* 您保留对自己所提交代码的原始著作权与署名权；
* 您授予 OpenMingor 永久、全球、非独占、免版税的版权与专利再授权许可，允许 OpenMingor 在 Apache-2.0 开源版及官方商业版中合法使用与分发该贡献。

## 3. 提交前本地校验
请使用 [Conventional Commits](https://www.conventionalcommits.org/) 提交信息规范（如 `feat(orb): ...`、`fix(platform-win): ...`），并在提 PR 前确保以下命令全部通过：

```bash
pnpm -r typecheck
pnpm -r test
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

所有 PR 必须同时通过 GitHub Actions 的 **macOS + Windows 双端 CI 检查** 后方可合并。
