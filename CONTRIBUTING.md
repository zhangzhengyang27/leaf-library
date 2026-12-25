# 参与 Leaf 开发

感谢愿意一起把 Leaf 做得更可靠。Leaf 是本地优先的素材库桌面应用（Electron + Vue + SQLite），欢迎 Issue、文档修正和代码 PR。

## 开始之前

- 先搜一遍 [Issues](https://github.com/zhangzhengyang27/leaf-library/issues)，避免重复。
- 安全漏洞不要开公开 Issue，按 [SECURITY.md](SECURITY.md) 私下报告。
- 大功能先开 Issue 对齐范围；小修复可以直接提 PR。

## 本地开发

要求 Node.js 22+、pnpm 10+。

```bash
pnpm install
pnpm dev
```

提交前至少跑：

```bash
pnpm lint
pnpm typecheck
pnpm test
```

动过主进程/渲染层加载链再加 `pnpm build`；动过导入/存储/删除链再加对应 e2e。完整命令见 [AGENTS.md](AGENTS.md)。

## 分支与提交

- 从 `main` 切分支：`feat/xxx`、`fix/xxx`、`docs/xxx`。
- 一个 PR 只做一件事；不要混入格式化全仓或无关重排。
- 提交信息用祈使句，写清「为什么」而不只是「改了什么」。
- 不提交 `out/`、`dist/`、`coverage/`、数据库、密钥、个人素材。

## 代码约定

- TypeScript 严格模式；渲染层不直接碰 Node/DB，走 preload 契约。
- 新增 IPC 通道必须同时更新 `src/preload/index.ts` 与 `index.d.ts`，并做入参校验。
- 数据库结构变更先加 migration，再更新 `docs/DB_SCHEMA.md`。
- 用户可见行为变更写进 `CHANGELOG.md`。
- UI 文案用中文、面向用户，不暴露堆栈和内部路径。

## PR 检查清单

- [ ] 说明问题、方案和影响范围
- [ ] 附复现步骤或截图（UI 改动）
- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test` 通过
- [ ] 新增/修改行为有测试，或说明为何不需要
- [ ] 没有提交密钥、个人路径、素材文件
- [ ] 文档与代码一致（命令、快捷键、schema）

## 许可证

提交即表示同意以 [MIT License](LICENSE) 授权你的贡献。
