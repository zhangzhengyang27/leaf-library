# 启动器插件开发指南

面向 Leaf 启动器（Frond 合并后的完整插件运行时）的第三方插件作者。本文说明插件运行模型、包结构、上手路径与 Raycast 兼容边界；更细的宿主实现与每轮验证记录见 [`COMPONENTS.md`](./COMPONENTS.md)。

事实来源（与代码不一致时以代码为准）：

- 协议与清单清洗：`src/shared/frond/pluginProtocol.ts`、`src/shared/frond/wire/plugins.ts`
- 受控桥与声明式渲染：`src/preload/plugin.ts`
- 窗口/导航/受控能力：`src/main/frond/windows/PluginWindowManager.ts`
- 安装、市场、开发热重载：`src/main/frond/services/{PluginRegistryService,PluginMarketService,PluginDevService}.ts`
- 开发包：`packages/frond-plugin-sdk`、`packages/frond-raycast-api`、`packages/frond-plugin-cli`
- 内置示例：`resources/frond-plugins/`（22 个随包播种的插件）

---

## 1. 运行模型

- 插件是包含 `plugin.json` 的目录；内置插件来自 `resources/frond-plugins/`，用户插件安装在 `userData/launcher-plugins/<pluginId>/`。
- 插件窗口启用 `sandbox` + `contextIsolation`、关闭 `nodeIntegration`；页面只能使用专用 preload（`src/preload/plugin.ts`）暴露的 `window.launcherApi` 与 `window.frondPluginHooks`。
- 页面通过受控 IPC `frond:plugapi:*` 获取上下文、读写插件命名空间数据、提交列表/搜索条目、发起网络与系统打开请求；权限按清单声明校验（未声明敏感能力会被拒绝）。
- 导航被限制在 `plugin://<pluginId>/` 与清单声明的本地 `devServer` 前缀（仅 `http://127.0.0.1` / `http://localhost`，去尾斜杠）。

两种编写形态（可共存）：

- **声明式 / HTML 自绘**：页面调用 `window.launcherApi.renderList(items)`，由宿主原生渲染列表；也可自行绘制页面。
- **React / Raycast 风格**：使用 `frond-plugin-sdk` 把 React 组件树序列化为视图协议；或使用 `frond-raycast-api` 做 `@raycast/api` 形状适配。

`window.launcherApi` 主要成员（详见 `src/preload/plugin.ts`）：

| 分组         | 成员                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 生命周期钩子 | `onEnter` / `onReady` / `onLeave` / `onShow` / `onHide` / `onSubInputChange` / `onCallback` / `onAction`；页面侧 `frondPluginHooks.emit` |
| 声明式视图   | `renderList(items, opts?)`（支持 `push` 视图栈）、`popView()`、`clearList()`、`renderView(view)`                                         |
| 搜索与输入   | `submitSearchItems(items)`、`setSubInput(placeholder)`、`getContext()`                                                                   |
| 交互反馈     | `showHud(title)`、`notify(body)`、`alert(input)`、`close()`                                                                              |
| 数据与偏好   | `db.*`（按插件隔离的 KV）、`preferences.*`（仅返回清单声明的偏好）                                                                       |
| 系统能力     | `readText()` / `copyText()`、`openPath()`、`openUrl()`、`fetch()`、`schedule.*`                                                          |

---

## 2. 快速上手（CLI + 热重载）

```bash
pnpm plugin init "My Tool" --author yourname   # 生成 ./my-tool：plugin.json + index.html + README.md
pnpm plugin pack ./my-tool                     # zip + sha256 + index-entry.json
pnpm plugin publish ./my-tool --index ./my-index.json --download https://.../my-tool.zip
```

开发调试：启动 Leaf → **插件中心 → 启动器插件 → 导入目录…** 选择脚手目录；修改文件后选中插件点击 **重载开发插件**。CLI 的完整说明与发布规则见 [`packages/frond-plugin-cli/README.md`](../packages/frond-plugin-cli/README.md)。

---

## 3. React SDK 与 Raycast 兼容层

- `packages/frond-plugin-sdk`：通过 `react-reconciler` 将组件树序列化为视图协议，导出 `start` / `render` / `List` / `Detail` / `ActionPanel` / `Form` / `useNavigation` 及平台能力封装。入口 `start(element)` 会自动包一层导航根；运行时依赖宿主注入的 `window.launcherApi` 与 `onCallback` 桥。
- `packages/frond-raycast-api`：把 Raycast 组件形态（`List` 的 `items` / `actions` / `accessories` 对象数组、`Form.Submit`、`EmptyView` 等）适配为 SDK 协议；目标是把按 Raycast 文档写法的插件形态迁移到 Leaf，而不是直接运行商店扩展。

两包由根命令 `pnpm build:packages` 编译到各自的 `dist/`（`dist/` 不提交）；`pnpm typecheck`、`pnpm build` 与 `pnpm test` 的全局 setup 都会先重建，保证测试针对最新产物。

---

## 4. 兼容性契约（`frond-raycast-api` 对 Raycast API 的支持边界）

> 以下能力当前**不可用**：SDK 首次调用时 `console.warn` 一次（不抛错、不阻断渲染）。清单由 `packages/frond-raycast-api/__tests__/raycast-api.test.ts` 与源码 `notSupported(...)` 双向钉住——新增降级必须同步本节，接上宿主后也要删掉对应条目。

| 能力                            | 现状与原因                                                |
| ------------------------------- | --------------------------------------------------------- |
| `getSelectedText`               | 需要模拟复制并可能污染剪贴板历史，当前返回空串            |
| `Action.<name>`（部分具名动作） | 无对应宿主动作；请用 `Action.Push` 或自定义 `action` 表达 |
| `List.Section.actions`          | 分组级动作宿主协议暂无                                    |
| `List.searchBarPlaceholder`     | 胶囊占位文案由宿主控制                                    |
| `Detail` 富组件子元素           | 详情区仅支持 Markdown 文本（`markdown` prop）             |
| `Form.Tags`                     | 降级为单行文本输入                                        |
| `Alert.enableInput`             | 原生模态框无输入框，按无输入呈现                          |

其余常用面（`List` / `Detail` / `Form` / `ActionPanel` / `getPreferenceValues` / `Toast` / `LocalStorage` / `Cache` / `Clipboard` / `Alert` / `open` / `environment`）均已接到宿主能力。

---

## 5. 安装、市场与开发模式

- **安装来源**：内置播种、本地目录、本地 zip、远程索引 HTTPS zip。远程安装与更新执行 20MB 上限、SSRF 公网校验、SHA-256 校验与 staging 原子替换；索引条目校验复用 `packages/frond-plugin-cli/lib/pluginRelease.mjs`（与主进程同口径）。
- **远程索引**：用户可配置 HTTPS 索引；`download` 只接受 HTTPS 直链，条目需合法 `id`、`name` 与 64 位十六进制 `sha256`。缓存 6 小时，拉取失败保留上次结果。
- **更新**：仅当索引版本确实高于已装版本才标可更新；新版本声明新增权限时标记 `blocked`，需用户手动确认。
- **开发插件**：`PluginDevService` 以原地加载方式登记开发目录，`fs.watch` 300ms 防抖自动重载，也可在插件中心手动「重载开发插件」；「移除」只解除跟踪、不卸载本体。

---

## 6. 相关文档

- 组件与宿主实现：[`COMPONENTS.md`](./COMPONENTS.md)
- 架构决策：[`DECISIONS.md`](./DECISIONS.md)（Decision-038 记录 CLI/SDK/Raycast 兼容层迁入）
- CLI 使用说明：[`packages/frond-plugin-cli/README.md`](../packages/frond-plugin-cli/README.md)
