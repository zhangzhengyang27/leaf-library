# MCP 接入指南（Claude / Cursor / ChatGPT）

更新日期：2026-12-21  
适用版本：1.1.x

Leaf 通过本地 MCP（Model Context Protocol）服务把素材库暴露给 AI 客户端。服务只监听 `127.0.0.1`，随机端口，所有请求都要带本地 token；未解锁的密码锁库会拒绝工具调用。

> 设置页「MCP 工具」现在分成两个分区：
> - **本地 MCP 服务端（Leaf）**：供外部客户端连接本机 `/mcp`，管理主 Token、最小权限 Token 与鉴权审计。
> - **外部 MCP 客户端（连接工具服务器）**：让胶囊启动器接入外部 MCP 服务器（stdio / HTTP），工具调用默认逐次人工审批。

## 1. 启动服务并拿到连接信息

1. 打开 Leaf → 设置 → **MCP 工具** → 「本地 MCP 服务端（Leaf）」。
2. 确认本地服务已启动，复制：
   - 端口（如 `43127`）
   - 主 Token（可点“显示”，也可重新生成）
3. 若只需让某个 Agent 做只读检索或加标签，建议在「MCP 最小权限 Token」中按需发新 Token（勾选 read / 写标签 / 导入 / 整理，设置 7/30/90 天或永久），明文只在创建时显示一次，可随时撤销。
4. 「鉴权与来源」显示成功连接的来源与最近鉴权失败/封禁记录（内存审计，重启清空）。
5. MCP 端点固定为：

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

重启客户端后，让它列出工具，应能看到 `leaf_photos_search` 等 25 个工具。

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

## 4. ChatGPT

ChatGPT 的 MCP 接入走“自定义 Connector”，与 Claude/Cursor 的关键差异是：**Connector 运行在云端，不能访问你电脑上的 `127.0.0.1`**。因此需要一条只指向 Leaf MCP 端口的 HTTPS 隧道，且必须保留 token 校验。

1. 先在 Leaf 里启动 MCP 服务，记下端口与 token。
2. 用 Cloudflare Tunnel（或同等工具）把本机端口临时映射出去：

```bash
cloudflared tunnel --url http://127.0.0.1:43127
```

3. 把输出的 `https://<随机子域>.trycloudflare.com/mcp` 填到 ChatGPT：
   - 设置 → Connectors → 高级/开发者模式 → 新建 Connector；
   - 名称填 `Leaf`，URL 填隧道地址 + `/mcp`；
   - 若界面支持自定义请求头，添加 `x-leaf-token: <token>`。
4. 若客户端只支持 OAuth/无鉴权、不能加自定义头，不要直接把端口暴露公网；在本机加一层反向代理注入 `x-leaf-token`，或改用 Claude Desktop / Cursor 的本地 HTTP 配置。
5. 让 ChatGPT 列出工具，确认能看到 `leaf_photos_search` 等 25 个工具；先跑只读提示，确认返回的是自己的库。

安全边界：

- 隧道是临时公网入口，**用完立即停止**；不要把 `trycloudflare.com` 地址或 token 发到公开渠道。
- 不要用 `--no-tls-verify`、不要关 Leaf 的 Origin/Host 校验来“图省事”。
- ChatGPT 侧看到的仍是本机库的写权限；写操作前先让它列出 id 并人工确认。

## 5. 可用工具

| 工具                      | 作用                                               | 读/写 |
| ------------------------- | -------------------------------------------------- | ----- |
| `leaf_photos_search`      | 按关键词/类型检索，返回摘要列表                    | 读    |
| `leaf_photo_detail`       | 按 id 取详情（标签、评分、描述、尺寸、来源）       | 读    |
| `leaf_library_stats`      | 库统计（数量、类型分布等）                         | 读    |
| `leaf_get_image`          | 返回缩略图（默认）或原图内容；原图上限 8MB         | 读    |
| `leaf_list_tags`          | 列出库内标签，可按前缀过滤                         | 读    |
| `leaf_list_folders`       | 列出文件夹（层级路径、素材数）                     | 读    |
| `leaf_list_smart_albums`  | 列出智能收藏夹与规则                               | 读    |
| `leaf_list_annotations`   | 读取单条素材的批注/区域框/时间点                   | 读    |
| `leaf_create_smart_album` | 新建智能收藏夹（规则为对象或 JSON 字符串）         | 写    |
| `leaf_update_smart_album` | 改智能收藏夹名称/规则                              | 写    |
| `leaf_delete_smart_album` | 删除智能收藏夹                                     | 写    |
| `leaf_create_annotation`  | 给素材加区域/时间点批注（像素坐标，最小 10×10）    | 写    |
| `leaf_delete_annotation`  | 删除单条批注                                       | 写    || `leaf_export_manifest`    | 导出 CSV 清单（文件名/文件夹/标签/评分/描述/来源） | 读    |
| `leaf_list_undo`          | 查看最近可撤销的写操作                             | 读    |
| `leaf_add_tags`           | 给指定素材加标签                                   | 写    |
| `leaf_remove_tags`        | 从指定素材移除标签                                 | 写    |
| `leaf_set_rating`         | 设置评分 0–5                                       | 写    |
| `leaf_update_description` | 更新单条描述（空串清除）                           | 写    |
| `leaf_import_paths`       | 导入本机路径（单次上限 200）                       | 写    |
| `leaf_add_bookmark`       | 新增网址书签                                       | 写    |
| `leaf_create_folder`      | 创建文件夹（可指定父级）                           | 写    |
| `leaf_move_to_folder`     | 批量归组/移出到未分组                              | 写    |
| `leaf_delete_photos`      | 批量移入回收站（软删除，可恢复）                   | 写    |
| `leaf_undo`               | 撤销最近一次归组或移入回收站                       | 写    |

所有写工具都接受 `dryRun: true`，只返回将影响的条数与目标，不写库；`tools/list` 同时带 `readOnlyHint` / `destructiveHint`，客户端可先提示再执行。每次 `tools/call` 会写一行 `mcp-audit.jsonl`（用户数据目录，超过 5MB 轮转），只记工具名、参数形状与计数，不记描述/路径/CSV 正文。

I-10 起支持多 token：主 token 全权；设置页可创建带 scope、过期时间、可撤销的从 token（见第 7 节）。多客户端场景建议给每个 Agent 单独发只读或最小写权限 token，写操作前先 `dryRun`、执行后需要时调用 `leaf_undo`。

### 5.1 资源与提示

服务同时实现 MCP resources / prompts，客户端支持时会自动出现：

| 类型              | 名称                   | 内容                                            |
| ----------------- | ---------------------- | ----------------------------------------------- |
| resource          | `leaf://library/stats` | 库统计 JSON                                     |
| resource          | `leaf://library/tags`  | 标签列表 JSON（最多 1000）                      |
| resource template | `leaf://photo/{id}`    | 单素材完整元数据 JSON                           |
| prompt            | `library_overview`     | 先读统计与标签，再给 3 条整理建议               |
| prompt            | `find_and_tag`         | 按关键词检索、看图后补标签/描述（写入前先确认） |

## 6. 示例提示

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

## 7. 权限与安全

- 服务只绑定本机回环地址，并校验 `Origin`/`Host`，防 DNS rebinding。
- 主 token 等同于本机素材库的写权限；不要贴到公开仓库、截图或聊天记录。
- 怀疑泄漏时在设置页“重新生成 Token”，旧 token 立即失效。
- 密码锁启用且未解锁时，MCP `tools/call` 统一拒绝；`initialize`/`ping`/`tools/list` 仍可用。
- **I-10 最小权限 Token**：设置页「剪藏 → MCP 最小权限 Token」可按 Agent 创建独立 token，scope 为 `read` / `write`（标签、评分、描述、书签）/ `import`（按路径导入、网页剪藏）/ `organize`（建夹、移动、删除进回收站、撤销）；可设 7/30/90 天或永久，随时撤销。服务端只落 SHA256，明文只在创建时显示一次；`tools/list` 会按 scope 隐藏无权工具，越权调用返回 `PERMISSION_DENIED` 并写入审计。
- 每次 `tools/call`（含失败/越权）写入 `mcp-audit.jsonl`，记录 token 名称/ID、工具、耗时、参数形状与结果摘要；不记描述、路径、标签或 CSV 正文。写操作仍建议先 `dryRun`，需要时用 `leaf_undo` 回滚最近一次归组/删除。
- 主 token 仍拥有全部权限；不要把任何 token 或隧道地址发到公开渠道，也不要在本机以外直接暴露端口。

## 8. 故障排查

| 现象                  | 排查                                                         |
| --------------------- | ------------------------------------------------------------ |
| 客户端连不上          | 确认 Leaf 正在运行、端口没变、URL 带 `/mcp`                  |
| 401/403               | token 不匹配、被重新生成，或库处于锁定状态                   |
| 工具列表为空          | 客户端不支持 Streamable HTTP；换支持 HTTP 的版本或用转发脚本 |
| `leaf_get_image` 报错 | 素材断链/缩略图失败；先在库体检里处理                        |
| 写入没生效            | 检查返回的 `isError`；确认素材 id 属于当前库                 |

## 9. 三客户端验证清单

改完配置后按同一套顺序跑一遍，任何一步失败都先回到上一节排查：

| 步骤        | Claude Desktop                     | Cursor                  | ChatGPT                |
| ----------- | ---------------------------------- | ----------------------- | ---------------------- |
| 1. 连接     | 重启后 MCP 状态为 connected        | Settings → MCP 显示绿色 | Connector 状态为 ready |
| 2. 列工具   | 25 个 `leaf_*` 工具                | 同左                    | 同左                   |
| 3. 只读检索 | `leaf_photos_search` 返回本库素材  | 同左                    | 同左                   |
| 4. 取详情   | `leaf_photo_detail` 字段完整       | 同左                    | 同左                   |
| 5. 缩略图   | `leaf_get_image` 返回图片          | 同左                    | 同左                   |
| 6. 写后读   | `leaf_add_tags` 后详情能看到新标签 | 同左                    | 同左                   |
| 7. 错误鉴权 | 改错 token 返回 401/403            | 同左                    | 同左                   |
| 8. 锁定库   | 锁屏后 `tools/call` 被拒           | 同左                    | 同左                   |

记录方式：每条客户端留一张“工具列表 + 一次检索结果”的截图；ChatGPT 另存隧道域名与关闭时间，避免误留公网入口。

> 说明：Claude Desktop / Cursor 走本机 HTTP；ChatGPT 走临时 HTTPS 隧道。三者的工具能力相同，差异只在连接方式与鉴权头是否可配。
