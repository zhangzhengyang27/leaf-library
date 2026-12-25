# Linux 真机回归（N4：桌面工具）

> 状态：**X11（Xvfb + openbox）核心链路与 N4 扩展链路全部通过；Wayland（weston headless）完成基础兼容验证与显式降级；真实 GNOME 桌面与 KWallet 真机仍待补测**
> 执行日期：2026-12-22
> 环境：Ubuntu 22.04 系用户态（kernel 6.6.95）、Linux VM（2 核 / 4 GB）、Node v22.24.0、pnpm 9.12.3、Electron 44.9.1、Xvfb `:99.0` + openbox（X11）与 weston 9.0.0 headless（Wayland）、无 root 解包本地工具。
> 探针：`linux-probe.mjs`、`linux-extra-probe.mjs`、`linux-tray-probe.mjs`、`linux-model3d-probe.mjs`、`linux-wayland-probe.mjs`；脚本、日志/结果 JSON 位于 `scripts/_probes/`，截图位于 `shots-linux*/`。

## 1. 测试环境

- 图形会话：
  - X11：Xvfb `DISPLAY=:99.0` + openbox（非 GNOME 完整桌面）。
  - Wayland：weston 9.0.0 headless 后端 + kiosk-shell（从 Ubuntu jammy 官方 `.deb` 解包到 `/tmp/weston-root`，不改系统 root），应用以 `--ozone-platform=wayland`、无 `DISPLAY` 启动。
- 系统工具：`xdotool`、`xprop`、`gio`、`import` 为系统自带；`wmctrl 1.07`、`pactl 15.99.1`、`playerctl v2.4.1`、`gnome-keyring-daemon 40.0-3ubuntu2`、`libsecret`/`libgck`/`libgcr` 从 Ubuntu jammy 官方 `.deb` 用 `dpkg-deb -x` 解包到 `/home/user/local-tools`（不改系统 root）。
- 托盘与外部输入目标：`stalonetray` 从 Ubuntu jammy 官方 `.deb` 解包到 `/tmp/stalonetray-root`，作为 XEmbed 托盘宿主；文本扩展外部目标用系统 `/usr/bin/python3` 的 Tkinter 窗口（沿用探针脚本内嵌的 `tk-target.py`）。OCR 语言包 `eng.traineddata` 预置到探针 userData 的 `tessdata/`（避免 VM 访问外部 CDN 超时）。
- 密钥环场景：
  - 场景 A（无密钥环）：默认会话 DBus，无 `org.freedesktop.secrets`，Chromium 后端降级为 `basic_text`。
  - 场景 B（gnome-keyring）：独立 `dbus-daemon`（`/tmp/leaf-keyring-test/bus`）+ `gnome-keyring-daemon --unlock --components=secrets --foreground`，使用独立 `HOME/XDG_DATA_HOME/XDG_RUNTIME_DIR`，登录钥匙串注册 `org.freedesktop.secrets`；探针以 Electron 二进制直启并传 `--password-store=gnome-libsecret`（Playwright Electron loader 会注入 `--password-store=basic`，会绕过 libsecret，详见探针脚本与 `linux-keyring-sanity.mjs`）。
- 源码：`F:\publish\leaf-library-naive-ui` 分支 `feat/frond-merge` 的 `pnpm build` 产物（开发态运行 `out/main/index.js`）；末尾修复同步后在 VM 重新执行 `pnpm build` 与 `electron-builder --linux dir` 重新生成打包产物。

## 2. 自动探针结果

| 场景 | 探针 | 结果 | 日志/结果文件 |
| --- | --- | --- | --- |
| X11 无密钥环 | `linux-probe.mjs` | **34/34 PASS** | `linux-probe.log`、`linux-probe-result.json` |
| X11 gnome-keyring（`gnome_libsecret`） | `linux-probe.mjs` | **34/34 PASS** | `linux-probe-libsecret.log`、`linux-probe-result-libsecret.json` |
| X11 扩展能力（全局键/启动器/文本扩展/迷你窗/剪贴板 OCR/二维码/粘贴直达） | `linux-extra-probe.mjs` | **24/24 PASS** | `linux-extra-probe.log`、`linux-extra-result.json` |
| X11 系统托盘（stalonetray XEmbed + GTK 菜单） | `linux-tray-probe.mjs` | **7/7 PASS** | `linux-tray-probe.log`、`linux-tray-result.json` |
| X11 3D WebGL（SwiftShader 软渲染） | `linux-model3d-probe.mjs` | **6/6 PASS** | `linux-model3d-probe.log`、`shots-linux-model3d/` |
| Wayland headless（weston + kiosk-shell） | `linux-wayland-probe.mjs` | **12/12 PASS** | `linux-wayland-probe.log`、`linux-wayland-result.json` |
| X11 打包产物（本轮最新修复后） | `LEAF_PROBE_PACKAGED=1 linux-probe.mjs` | **34/34 PASS** | `linux-probe-packaged-final.log`、`linux-probe-result-packaged.json` |

### 2.1 X11 核心链路（`linux-probe.mjs`，两轮均通过）

- 无密钥环：`safeStorage` 为 `basic_text`、`isEncryptionAvailable=false`；`photos.lockSetPassword` 抛出「当前系统不支持安全存储（Keychain/DPAPI），无法启用密码锁」，`lockIsEnabled()===false`，重启后仍保持未启用（不静默降级明文）。
- gnome-keyring：`safeStorage` 为 `gnome_libsecret`、`isEncryptionAvailable=true`；设置密码锁成功、`lockVerify` 校验通过、**重启后仍启用且可解密校验**。
- 平台识别 linux；首屏渲染、完成 onboarding 后 Hub 正常，两轮均无 renderer console error。
- 窗口切换：`wmctrl` 枚举与激活成功；缺少 `wmctrl` 时返回可操作安装提示。
- 进程管理：`ps` 枚举含 pid/cpu 字段；拒绝结束 pid=1（受保护）；拒绝结束 Leaf 自身进程；可结束探针 `sleep` 子进程并确认退出。
- 浏览器标签（CDP）：VM 上 agent Chromium 9222 端口 1 个标签被列出并激活成功；无 CDP 端口时返回明确远程调试提示。
- 文件索引：utilityProcess + FTS5 建库，索引并检索到 `alpha-unique-needle.txt`。
- 菜单栏：Linux 明确返回不支持（不崩溃）。
- 应用扫描/启动：扫描到探针 `.desktop`（`Leaf Probe App`），执行后 marker 文件生成。
- 回收站（freedesktop `.trashinfo`）：列出条目与 `deletedAt`；恢复到原路径；拒绝恢复 `/etc/passwd` 等回收站外路径；永久删除条目；清空回收站。
- 系统命令：16 个命令 id 可用；`xdotool` 显示桌面成功；`playerctl` 可执行并返回 `No players found` 或明确结果；非法 id 明确报错；缺少 `playerctl` 给安装提示；缺少 `pactl/amixer` 给明确错误。
- 专注护盾：X11 `supported=true`；`xmessage` 命中屏蔽清单后弹出全屏遮罩（`shots-linux/shield.png` 显示「「xmessage」在专注屏蔽清单中」与「放行 60 秒（Esc）」）；`temporaryAllow()` 后命中清除。
- 剪贴板：文本 `add` / `list` 成功。

### 2.2 X11 扩展能力（`linux-extra-probe.mjs`，24/24）

- 全局快捷键：启动器改为 `Ctrl+Alt+F9` 后 `globalShortcut.isRegistered('Ctrl+Alt+F9')===true`、`Alt+Space` 未注册；启动器窗口显示、隐藏、再次切换显示均正常；搜索面板快捷键保存并注册成功；主进程 `webContents.send('app:openCommandPalette')` 事件送达主窗口（仅主窗收到，未被隐藏辅助窗截走）。
- 文本扩展：初始无触发词不订阅钩子；添加 `;brt` / `;lpc` 触发词后 uiohook 可用并订阅，`setConfig({enabled:false/true})` 往返退订/重订阅；`uiohook` 探测收到 `xdotool` 注入按键；Tk 外部窗口键入 `hello` 触发词展开为 `HELLO-2026-12-22-OK `；`{cursor}` 占位在 Linux 多位左移后输入 `X` 得到 `ABXCD `。
- 迷你番茄钟：`miniShow` 后窗口可见、透明置顶、尺寸 256×150，渲染 `🍅 专注 🍅 01:00 保持节奏 暂停 跳过`；`miniHide` / `miniToggle` 显隐正确（`shots-linux-extra/mini-timer.png`）。
- 剪贴板：富文本 `text/html` 入池与 Paste-as 回写保留 flavor；图片入池生成缩略图；离线 OCR 识别 `HELLO LEAF 2026` 并可检索；二维码解码回写 `https://leaf.example/qr-2026`；非二维码图片返回明确「未识别到二维码」；从启动器粘贴直达隐藏启动器后 `Ctrl+V` 写入外部 Tk 窗口成功；非法条目 id 返回「条目不存在」。
- 本轮渲染无 console error。

### 2.3 X11 托盘（`linux-tray-probe.mjs`，7/7）

- `stalonetray` XEmbed 宿主启动（96×32 @ +1500+20），应用 32×32 Electron 托盘子窗嵌入成功（`shots-linux-extra/tray-root.png`）。
- 右键托盘图标弹出 165×387 GTK 菜单（`tray-menu.png`）；点击「显示迷你悬浮窗」后菜单复选框勾选且迷你窗显示；再次点击取消勾选并隐藏迷你窗（`tray-menu2.png`）；渲染无 console error。

### 2.4 X11 3D WebGL（`linux-model3d-probe.mjs`，6/6）

- 启动参数 `--no-sandbox --enable-unsafe-swiftshader --disable-dev-shm-usage`（不传 `--disable-gpu`），使用 SwiftShader 软渲染。
- 带贴图 GLB、Draco+贴图 GLB、Meshopt+贴图 GLB、PLY、3MF、3DS 六种样本全部无错误卡，网格统计/贴图标记/Canvas 断言通过，截图见 `shots-linux-model3d/`（`model3d-textured-glb.png`、`model3d-textured-draco-glb.png`、`model3d-textured-meshopt-glb.png`、`model3d-ply.png`、`model3d-3mf.png`、`model3d-3ds.png`）。
- `getGPUFeatureStatus()` 在无 DRM 的 VM 报 `webgl: disabled_off`，但截图确认 SwiftShader 实际渲染出棋盘纹理模型与网格；真实 GPU 驱动待真机确认。

### 2.5 Wayland headless（`linux-wayland-probe.mjs`，12/12）

- weston 9.0.0 headless + kiosk-shell 启动，应用以 `--ozone-platform=wayland`（不设 `DISPLAY`）原生启动并创建主窗口，主界面渲染正常（`shots-linux-wayland/main.png`）。
- `safeStorage` 在 headless 无密钥环 DBus 下报告 `basic_text` / `available=false`（允许降级，未阻断启动）。
- Wayland 下能力显式降级：专注护盾 `supported=false`；文本扩展 `supported=false`、`hookAvailable=false`、`listening=false`，添加触发词片段不崩溃、不加载 X11 `uiohook`；启动器窗口可显示；迷你番茄钟可显示（`mini-timer.png`）；手动护盾遮罩可显示（`shield.png`）；窗口列表枚举正常；无 console error。
- 说明：该探针验证的是 Wayland 协议路径与降级契约，不等同于 GNOME/Mutter 完整桌面（托盘 StatusNotifier/AppIndicator、全局快捷键 portal、KWallet 仍待真实桌面补测）。

## 3. 本轮修复的 Linux 专项缺陷

### 3.1 `.desktop` 启动误交给办公套件

- 现象：`ApplicationsService.launchApplicationPath` 在 Linux 走 `shell.openPath(appPath)` 返回 `{ok:true}`，但实际被 `xdg-open` 交给 **LibreOffice Writer** 打开 `.desktop` 文本，应用未启动。
- 修复：`src/main/frond/services/system/ApplicationsService.ts` Linux 分支改为 `execFile('gio', ['launch', appPath])`（`launchLinuxDesktopFile`）；`gio` 缺失返回「未找到命令 gio，请先安装 glib2.0-bin（或对应发行版的 GLib 工具包）后再试」，失败返回 stderr 详情；其他平台保持 `shell.openPath`。

### 3.2 Linux 专注护盾前台应用检测未实现

- 现象：文件头注释声明 Windows/Linux 提供应用名检测，但 `frontmostAppName()` 只有 macOS/Windows 分支，`getConfig().supported` 仅 `isMac() || isWin()`，Linux 上护盾形同虚设。
- 修复：`src/main/frond/services/FocusShieldService.ts` 新增 `linuxFrontmostAppName()`：
  1. `xdotool getactivewindow` 取活动窗口 id；
  2. `xdotool getwindowpid` → `/proc/<pid>/comm` 取进程名；
  3. 对未设置 `_NET_WM_PID` 的窗口（如 `xmessage`）回退 `xprop -id <win> WM_CLASS` 取实例名；
  4. 最后回退 `xdotool getwindowname`；
  5. `getConfig().supported` 在 Linux 上仅在存在可用 X11 会话时返回 `true`（`isMac() || isWin() || (isLinux() && hasLinuxX11Session())`），Wayland/无 `DISPLAY` 时明确 `supported=false`，番茄钟设置页禁用开关并提示当前会话不支持。
- 验证：配置屏蔽 `xmessage` 后弹出遮罩，`currentInfo()` 返回 `{appName:'xmessage', pattern:'xmessage', kind:'app'}`，放行后清除。

### 3.3 文本扩展 `{cursor}` 在 Linux 只左移一格

- 现象：`buildLeftArrowPlan('linux', count)` 只追加一个 `Left`，忽略 `count`；片段含 `{cursor}` 且光标后有多字符时输入位置落在占位前错位。
- 修复：`src/main/frond/modules/textExpansion.ts` Linux 分支按 `count` 循环追加 `n` 个 `Left`；`expansion.test.ts` 断言 `Left` 数量为 2；X11 Tk 真机验证 `AB{cursor}CD` 展开后输入 `X` 得 `ABXCD `。

### 3.4 全局快捷键事件可能送到隐藏辅助窗

- 现象：`src/main/modules/globalShortcuts.ts` 原用 `BrowserWindow.getAllWindows()[0]` 定位主窗；启动器窗口创建后即使隐藏也可能排在首位，截走 `app:openCommandPalette` 事件。
- 修复：`showMainWindow()` 改用 `findMainAppWindow()`（排除 launcher/shield/note/mini-timer/plugin 窗）；`globalShortcuts.test.ts` 新增只向主窗发送事件的断言；X11 探针验证搜索全局键事件只送达主窗一次。

### 3.5 托盘菜单迷你悬浮窗复选框不刷新

- 现象：首次点击托盘「显示迷你悬浮窗」时 `MiniTimerWindowManager` 以 `show:false` 创建窗口，`ready-to-show` 异步 `showInactive()`；`refreshTrayMenu()` 随即读取 `isVisible()` 仍为 false，导致托盘菜单复选框一直未勾选，第二次点击也无法取消勾选。
- 修复：`MiniTimerWindowManager` 新增 `setMiniTimerVisibilityListener(listener)`，在 `ready-to-show`/`did-finish-load` 兜底/`show`/`hide`/`closed` 及显隐函数内通知可见性；`tray.ts` 在 `createTray()` 订阅刷新托盘菜单、`removeTray()` 取消订阅。托盘探针 7/7 验证勾选/取消勾选与迷你窗显隐一致。

### 3.6 Wayland 下 uiohook 触发 `XOpenDisplay` 失败并终止进程

- 现象：`uiohook-napi` 在 Linux 仅支持 X11/XRecord；Wayland 无 `DISPLAY` 时原生库 `xrecord_start ... XOpenDisplay failure!` 直接使 Electron 主进程退出（文本扩展新增触发词即复现）。
- 修复：`src/main/utils/platform.ts` 新增 `isLinuxWaylandSession()` / `hasLinuxX11Session()`（`XDG_SESSION_TYPE=wayland` 或仅 Wayland 无 `DISPLAY` 均视为无 X11）；`globalKeys.ts` 在 Linux 无 X11 会话时跳过加载 uiohook 并标记 `available=false`；`textExpansion.ts` 的 `supported`、`hookAvailable`、`listening` 同步为 `false`；`FocusShieldService.poll()` 在 Wayland 直接收起遮罩不轮询；`PomodoroPage.vue` 禁用护盾开关并展示说明。
- 验证：Wayland 探针 12/12 通过，新增触发词片段不再崩溃；X11 探针 `linux-extra-probe.mjs` 24/24 保持 uiohook 可用。

### 3.7 Wayland 下隐藏创建的迷你窗/护盾窗不触发 `ready-to-show`

- 现象：重新构建的 Wayland 探针显示 `miniShown=true` / `shieldShown=true`，但窗口已加载 `mini-timer.html` / `shield.html` 却停在 `visible=false`；weston headless 下隐藏窗口不触发 `ready-to-show`，仅依赖该事件会永不显示。
- 修复：`MiniTimerWindowManager` 与 `ShieldWindowManager` 增加 `desiredVisible` 状态与 `reveal*Window()` 统一兜底：`ready-to-show`、`did-finish-load`+50ms、900ms 定时器三者谁先到谁显示，且 `hide`/`close`/`dispose` 时清除兜底定时器并复位，避免用户已隐藏后被延迟重新显示。
- 验证：Wayland 探针迷你窗与护盾窗均可见（截图 `shots-linux-wayland/mini-timer.png`、`shield.png`）；X11 扩展探针与主探针保持通过。

## 4. Linux 打包产物冒烟

- 构建：最新修复同步后在 VM 执行 `pnpm build` + `pnpm exec electron-builder --linux dir`（electron-builder 26.15.3，日志 `/tmp/leaf-package-linux-final.log`），产物 `dist/linux-unpacked/leaf-library`（219 MB，含 `app.asar`、`app.asar.unpacked`、`plugins`、`frond-plugins`、`extension`）。
- 启动前校验：`app.asar/package.json` 为有效 JSON（name `leaf-library`、version `1.1.0`、main `./out/main/index.js`）。
- 打包产物探针：`LEAF_PROBE_PACKAGED=1 node scripts/_probes/linux-probe.mjs`，**34/34 PASS**（无密钥环 `basic_text` 降级；启动/onboarding、wmctrl、进程保护、CDP、文件索引、菜单栏提示、应用扫描与 `gio launch`、回收站、系统命令/缺失提示、专注护盾、剪贴板、重启往返、两轮无 console error）。日志 `scripts/_probes/linux-probe-packaged-final.log`、结果 `linux-probe-result-packaged.json`、截图 `shots-linux-packaged/`。该打包轮次已包含 X11 扩展修复、Wayland 降级与隐藏窗显示兜底；扩展/托盘/3D/Wayland 专项探针针对开发态 `out/main/index.js` 执行（同为最新构建产物）。
- 打包缺陷修复：Linux 打包版启动时报 `Could not load the "sharp" module using the linux-x64 runtime` / `libvips-cpp.so.8.18.7: cannot open shared object file`。原因是 sharp 0.35 的 Linux 后端把 `libvips-cpp.so` 放在 `@img/sharp-libvips-linux-x64`，`smartUnpack` 只会自动解包 `.node` 不会解包 `.so`，asar 内共享库无法 dlopen。已在 `electron-builder.yml` 的 `asarUnpack` 增加 `node_modules/@img/**`，重新打包后探针全通过（运行时有 `SharpElectronLinux` 兼容警告但不影响启动与 34 项链路）。
- 打包备注：首次尝试把构建 stdout 重定向到项目根目录 `package-linux.log`，因 electron-builder 默认把项目根文件纳入 asar 且打包期间日志持续追加，导致 asar 内 `package.json` 偏移错位（表现为 `Unexpected token '•'`）。后续把构建日志重定向到项目外 `/tmp/leaf-package-linux*.log` 并清理根目录临时日志后正常；发布构建请避免在项目根留下正在写入的日志文件。

## 5. 覆盖矩阵与边界

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| `.desktop` 扫描与 `gio launch` | 已实测 | 探针 marker 验证 |
| wmctrl 窗口枚举/激活 | 已实测（X11） | Wayland 下 wmctrl 不可用，返回安装/降级提示 |
| ps 进程枚举/保护/结束 | 已实测 | 含自身与 pid=1 保护 |
| CDP 浏览器标签 | 已实测（有/无端口分支） | VM 上用 agent Chromium 9222 验证 |
| 回收站 `.trashinfo` 列表/恢复/删除/清空 | 已实测 | 含路径越界拒绝 |
| 系统命令 16 项 | 部分实测 | `xdotool` 显示桌面、`playerctl` 无播放器返回、缺失工具提示；音量/媒体键/锁屏/休眠等真实效果需桌面会话人工确认 |
| 全局快捷键（启动器 / 命令面板） | 已实测（X11） | `globalShortcut.isRegistered`、启动器显隐、主窗命令面板事件均通过；Xvnc 下 XTEST 不触发 Electron 全局键回调属环境限制。Wayland headless 可注册但原生 GNOME portal 行为待真机 |
| 系统托盘 | 已实测（X11 + stalonetray） | 32×32 图标嵌入与 GTK 右键菜单通过，迷你窗复选框勾选/取消同步；GNOME AppIndicator/Wayland 真机待测 |
| 迷你番茄钟悬浮窗 | 已实测（X11 & Wayland headless） | 256×150 透明置顶、倒计时/暂停/跳过、显隐切换；X11 截图 `shots-linux-extra/mini-timer.png`，Wayland `shots-linux-wayland/mini-timer.png` |
| 文本扩展（uiohook + xdotool） | 已实测（X11） | 触发词订阅/退订重订阅、uiohook 探测、Tk 外部窗口展开、`{cursor}` 多位左移；Wayland 显式降级 `supported=false`、不加载 uiohook |
| 专注护盾 | 已实测（X11） | 依赖 `xdotool`/`xprop`；Wayland `supported=false`，设置页禁用并提示 |
| safeStorage | 已实测（无密钥环 & gnome-keyring） | `basic_text` 降级与 `gnome_libsecret` 重启往返；Wayland headless 为 `basic_text`；KWallet 未实测（代码走 Chromium 选择后端，预期同理） |
| 文件索引 utilityProcess + FTS5 | 已实测 | 检索命中 |
| 剪贴板历史与扩展 | 已实测（X11） | 文本、`text/html` 富文本入池与 Paste-as flavor、图片缩略图、离线 OCR、二维码解码回写、粘贴直达、非法 id 错误；Wayland 原生剪贴板待真机 |
| 3D 预览 WebGL | 已实测（X11 SwiftShader） | textured GLB / Draco / Meshopt / PLY / 3MF / 3DS 六种样本渲染正常；真实 GPU 驱动待真机 |
| 菜单栏 | 明确不支持 | `MenuBarService` Linux 返回不支持；是否做 AT-SPI 另立决策 |
| Wayland 兼容 | 已实测（weston headless） | 原生 `--ozone-platform=wayland` 启动、主界面/启动器/迷你窗/护盾渲染与能力显式降级 12/12；真实 GNOME Wayland（全局键 portal、托盘 indicator、KWallet）仍待真机 |
| 真实 GNOME / KWallet 桌面集成 | 未实测 | 当前用 Xvfb + openbox + 独立 gnome-keyring D-Bus；无 KDE KWallet 服务 |

## 6. 复现命令

```bash
export DISPLAY=:99.0
export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/dbus-session-bus
cd /home/user/leaf-linux

# 主链路（开发态）
node scripts/_probes/linux-probe.mjs

# 扩展链路 / 托盘 / 3D WebGL（X11）
node scripts/_probes/linux-extra-probe.mjs
STALONETRAY_BIN=/tmp/stalonetray-root/usr/bin/stalonetray node scripts/_probes/linux-tray-probe.mjs
node scripts/_probes/linux-model3d-probe.mjs

# Wayland headless（weston 9 + kiosk-shell，需先按探针约定解包 /tmp/weston-root）
WESTON_BIN=/tmp/weston-root/usr/bin/weston node scripts/_probes/linux-wayland-probe.mjs

# 打包产物主链路
LEAF_PROBE_PACKAGED=1 node scripts/_probes/linux-probe.mjs

# gnome-keyring（独立 D-Bus 会话，见第 1 节环境说明）
export LD_LIBRARY_PATH=/home/user/local-tools/usr/lib/x86_64-linux-gnu
export XDG_DATA_DIRS=/home/user/local-tools/usr/share:/usr/share
export HOME=/tmp/leaf-keyring-test/home
export XDG_DATA_HOME=/tmp/leaf-keyring-test/data
export XDG_RUNTIME_DIR=/tmp/leaf-keyring-test/run
export DBUS_SESSION_BUS_ADDRESS=unix:path=/tmp/leaf-keyring-test/bus
export LEAF_PROBE_LIBSECRET=1
node scripts/_probes/linux-probe.mjs
```

## 7. 后续执行建议

1. 在真实 Ubuntu 22.04/24.04 GNOME（X11 与 Wayland 各一轮）复跑同一组探针，重点核对 Wayland 下全局快捷键 portal、托盘 AppIndicator、原生剪贴板与真实 GPU WebGL。
2. 在 GNOME Keyring 与 KWallet 两种后端分别验证密码锁/AI Key/MCP 凭据重启往返（当前 KWallet 无服务可测）。
3. uiohook-napi 仅支持 X11；若要求 Wayland 原生文本扩展，需另立决策评估 libei / xdg-desktop-portal RemoteDesktop，不在本批直接实现。
4. 若需要 Linux 菜单栏全局搜索，另立决策评估 AT-SPI/DBus 方案。
5. macOS（N3）真机回归已按用户 2026-12-22 指示暂缓，待有带 Touch ID 的 Mac 真机后再继续。