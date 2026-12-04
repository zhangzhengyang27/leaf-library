## 问题

<!-- 这个 PR 解决什么？关联 Issue：# -->

## 方案

<!-- 关键取舍、边界、没做什么 -->

## 影响范围

- [ ] 主进程 / IPC 契约
- [ ] 数据库 / migration
- [ ] 渲染层 UI
- [ ] 导入 / 删除 / 备份链
- [ ] 文档 / 发布配置
- [ ] 仅测试 / 重构

## 验证

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`（动过加载链）
- [ ] 对应 e2e（动过导入/存储/删除链）

补充说明或截图：

## 提交前确认

- [ ] 没有提交密钥、个人路径、素材文件
- [ ] 用户可见变更已写入 CHANGELOG
- [ ] 数据库变更已加 migration 并更新 docs/DB_SCHEMA.md
- [ ] 新 IPC 通道已同步 preload 类型与入参校验
