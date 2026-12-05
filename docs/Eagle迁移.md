# Eagle 迁移（`.library` / `.eaglepack`）

Leaf 不要求用户先导出成通用格式：设置 → 备份 → **Eagle 迁移**可以直接读 Eagle 的库目录，
也可以把整库打包成 `.eaglepack` 带走。

## 能带走什么

| 维度 | 导入 | 导出 | 说明 |
| --- | --- | --- | --- |
| 原图/视频/音频 | ✅ | ✅（可选） | 导出关闭「打包原图」时只出清单，体积小、不可直接回导 |
| 文件夹层级 | ✅ | ✅ | Eagle 多文件夹归属只取第一个；Leaf 一张素材只属于一个文件夹 |
| 标签 | ✅ | ✅ | 同名标签复用，大小写不敏感 |
| 评分 | ✅ | ✅ | Eagle `star` 0–5 |
| 来源 URL / 描述 | ✅ | ✅ | Eagle `url` / `description` |
| 标注 | ✅（Leaf 扩展） | ✅（Leaf 扩展） | Eagle 只存纯文本 `annotation`；Leaf 额外写 `leafAnnotations` 保留区域框与时间点 |
| 智能夹/标签组 | ❌ | ❌ | Eagle 规则表达式与 Leaf 智能夹不是同一套，避免“看起来导入了但规则不对” |

## 导入

1. 设置 → 备份 → Eagle 迁移 →「导入 Eagle 库…」选 `.library` 目录；
   或「导入 eaglepack…」选 zip 包。
2. 重复策略：
   - **重复跳过**（默认）：同一路径已在库中时保留 Leaf 现有元数据；
   - **重复项回填元数据**：只更新标签/评分/描述/URL，不移动素材所在文件夹。
3. 完成后报告：新导入、更新、跳过、缺原图、结构异常、新建文件夹、标注数量。

实现口径：

- 读 `<library>/metadata.json` 的 `folders`（嵌套 `children` 或扁平 `parent` 都支持）与 `tags`；
- 读 `images/<id>.info/metadata.json`，原图按 `name.ext` 找，找不到时在同目录按扩展名兜底；
- 损坏条目进 `invalid`，不阻断整库；`isDeleted: true` 的条目跳过；
- 单次导入没有硬截断；1000 条夹具实测全部入库、文件夹归属与标签不丢（`EagleTransfer.test.ts`）。

## 导出

设置 → 备份 → Eagle 迁移 →「导出 eaglepack…」。包结构：

```
metadata.json                         # folders / tags / applicationVersion
images/<photoId>.info/metadata.json   # 单条元数据（含 leafAnnotations）
images/<photoId>.info/<name>.<ext>    # 原图（可选）
```

写的是 store-only zip（不压缩），不额外引压缩依赖；导出后立即 stat 校验非空。
缺原图的素材跳过并在报告里计数，不生成断链包。

## 边界

- Eagle 的智能夹、标签组、调色板、字体预览缓存不迁移；这些属于应用私有规则/缓存。
- Eagle 的 `annotation` 是纯文本，Leaf 导入时并入描述；Leaf 自己导出的区域框走
  `leafAnnotations`，Eagle 客户端会忽略这个未知字段，但重新导回 Leaf 可还原。
- 不做 Eagle 插件 API 兼容（那是另一套运行时，见 `docs/插件开发.md`）。

## 验证

```bash
pnpm exec vitest run src/main/services/__tests__/EagleTransfer.test.ts
```

覆盖：嵌套/扁平文件夹、缺原图、5 条导入映射、重复跳过、eaglepack 往返、1000 条导入、
不打包原图时只出清单。
