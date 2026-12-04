# MCP 接入指南（Claude / Cursor / 其他客户端）

更新日期：2026-12-04  
适用版本：1.1.x

Leaf 通过本地 MCP（Model Context Protocol）服务把素材库暴露给 AI 客户端。服务只监听 `127.0.0.1`，随机端口，所有请求都要带本地 token；未解锁的密码锁库会拒绝工具调用。

## 1. 启动服务并拿到连接信息

1. 打开 Leaf → 设置 → 剪藏 / 外部接入（不同版本页签名可能略有差异）。
2. 确认本地服务已启动，复制：
   - 端口（如 `43127`）
   - Token（可点“显示”，也可重新生成）
3. MCP 端点固定为：

```
http://127.0.0.1:<端口>/mcp
```

请求头：

```
x-leaf-token: <你的 token>
Content-Type: application/json
```

服务配置落盘在用户数据目录 `clip-server.json`；token 用系统密钥环加密，换机后需要重新配对。

## 2. Claude Desktop

在 Claude Desktop 的 MCP 配置里加入一个 HTTP server（不同客户端版本字段名可能是 `mcpServers` / `servers`）：

```json
{
  "mcpServers": {
    "leaf": {
      "type": "http",
      "url": "http://127.0.0.1:43127/mcp",
      "headers": {
        "x-leaf-token": "把设置页的 token 粘到这里"
      }
    }
  }
}
```

重启客户端后，让它列出工具，应能看到 `leaf_photos_search` 等 11 个工具。

## 3. Cursor

Cursor 的 MCP 配置同样支持 HTTP server：

```json
{
  "mcpServers": {
    "leaf": {
      "url": "http://127.0.0.1:43127/mcp",
      "headers": { "x-leaf-token": "<token>" }
    }
  }
}
```

若客户端只支持命令式 stdio，可用一个本地转发脚本把 stdio 转到上面的 HTTP 端点；不要在本机以外暴露端口。

## 4. 可用工具

| 工具 | 作用 | 读/写 |
| --- | --- | --- |
| `leaf_photos_search` | 按关键词/类型检索，返回摘要列表 | 读 |
| `leaf_photo_detail` | 按 id 取详情（标签、评分、描述、尺寸、来源） | 读 |
| `leaf_library_stats` | 库统计（数量、类型分布等） | 读 |
| `leaf_get_image` | 返回缩略图（默认）或原图内容；原图上限 8MB | 读 |
| `leaf_list_tags` | 列出库内标签，可按前缀过滤 | 读 |
| `leaf_add_tags` | 给指定素材加标签 | 写 |
| `leaf_remove_tags` | 从指定素材移除标签 | 写 |
| `leaf_set_rating` | 设置评分 0–5 | 写 |
| `leaf_update_description` | 更新单条描述（空串清除） | 写 |
| `leaf_import_paths` | 导入本机路径（单次上限 200） | 写 |
| `leaf_add_bookmark` | 新增网址书签 | 写 |

当前没有文件夹/智能夹 CRUD、移动/删除、导出、标注工具；这些在路线图。写操作没有 dry-run 与 scoped token，执行前请让 Agent 先列出将影响的素材 id，确认后再调用。

### 4.1 资源与提示

服务同时实现 MCP resources / prompts，客户端支持时会自动出现：

| 类型 | 名称 | 内容 |
| --- | --- | --- |
| resource | `leaf://library/stats` | 库统计 JSON |
| resource | `leaf://library/tags` | 标签列表 JSON（最多 1000） |
| resource template | `leaf://photo/{id}` | 单素材完整元数据 JSON |
| prompt | `library_overview` | 先读统计与标签，再给 3 条整理建议 |
| prompt | `find_and_tag` | 按关键词检索、看图后补标签/描述（写入前先确认） |

## 5. 示例提示

只读整理：

```text
用 leaf_photos_search 找出 kind=image 且关键词“logo”的素材，
再用 leaf_photo_detail 汇总它们的标签和尺寸，按用途分组，不要修改任何数据。
```

批量加标签（先确认）：

```text
先搜索文件名含“2026-客户A”的图片，把 id、文件名、当前标签列成表；
我确认后，再对这些 id 调用 leaf_add_tags 添加“客户A”“已交付”。
```

看图工作流：

```text
用 leaf_photos_search 找“海报”相关图片，取前 3 张的缩略图（leaf_get_image, size=thumb），
比较主色和构图，给出设计参考，不要上传原图。
```

## 6. 权限与安全

- 服务只绑定本机回环地址，并校验 `Origin`/`Host`，防 DNS rebinding。
- token 等同于本机素材库的写权限；不要贴到公开仓库、截图或聊天记录。
- 怀疑泄漏时在设置页“重新生成 Token”，旧 token 立即失效。
- 密码锁启用且未解锁时，MCP `tools/call` 统一拒绝；`initialize`/`ping`/`tools/list` 仍可用。
- 最小权限 token（只读/写标签/导入/整理）、过期时间、审计与撤销仍在路线图；在此之前建议只在本机可信客户端里配置。

## 7. 故障排查

| 现象 | 排查 |
| --- | --- |
| 客户端连不上 | 确认 Leaf 正在运行、端口没变、URL 带 `/mcp` |
| 401/403 | token 不匹配、被重新生成，或库处于锁定状态 |
| 工具列表为空 | 客户端不支持 Streamable HTTP；换支持 HTTP 的版本或用转发脚本 |
| `leaf_get_image` 报错 | 素材断链/缩略图失败；先在库体检里处理 |
| 写入没生效 | 检查返回的 `isError`；确认素材 id 属于当前库 |
