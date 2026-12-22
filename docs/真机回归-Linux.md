# Linux 真机回归（N4：桌面工具）

> 状态：**X11 核心链路已通过（Xvfb + openbox）；真实 GNOME/Wayland 桌面集成与部分原生能力待补测**  
> 执行日期：2026-12-22  
> 环境：Ubuntu 22.04 系用户态（kernel 6.6.95）、Linux VM（2 核 / 4 GB）、Node v22.24.0、pnpm 9.12.3、Electron 44.9.1、Xvfb `:99.0` + openbox、无 root 解包本地工具。  
> 探针：`scripts/_probes/linux-probe.mjs`；日志 `linux-probe.log` / `linux-probe-libsecret.log`；结果 `linux-probe-result.json` / `linux-probe-result-libsecret.json`；截图 `shots-linux/`。

## 1. 测试环境

- 图形会话：Xvfb `DISPLAY=:99.0` + openbox（X11；非 GNOME 完整桌面）。
- 系统工具：`xdotool`、`xprop`、`gio`、`import` 为系统自带；`wmctrl 1.07`、`pactl 15.99.1`、`playerctl v2.4.1`、`gnome-keyring-daemon 40.0-3ubuntu2`、`libsecret`/`libgck`/`libgcr` 从 Ubuntu jammy 官方 `.deb` 用 `dpkg-deb -x` 解包到 `/home/user/local-tools`（不改系统 root）。
- 密钥环场景：
  - 场景 A（无密钥环）：默认会话 DBus，无 `org.freedesktop.secrets`，Chromium 后端降级为 `basic_text`。
  - 场景 B（gnome-keyring）：独立 `dbus-daemon`（`/tmp/leaf-keyring-test/bus`）+ `gnome-keyring-daemon --unlock --components=secrets --foreground`，使用独立 `HOME/XDG_DATA_HOME/XDG_RUNTIME_DIR`，登录钥匙串注册 `org.freedesktop.secrets`；探针以 Electron 二进制直启并传 `--password-store=gnome-libsecret`（Playwright Electron loader 会注入 `--password-store=basic`，会绕过 libsecret，详见探针脚本与 `linux-keyring-sanity.mjs`）。
- 源码：`F:\publish\leaf-library-naive-ui` 分支 `feat/frond-merge` HEAD `03c0612` 的 `git archive` 解压副本，`pnpm install --frozen-lockfile`，`pnpm build` 通过后运行 `out/main/index.js`。

## 2. 自动探针结果

| 场景 | `safeStorage` 后端 | 结果 | 日志/结果文件 |
| --- | --- | --- | --- |
| 无密钥环 | `basic_text`，`isEncryptionAvailable=false` | **34/34 PASS** | `scripts/_probes/linux-probe.log`、`linux-probe-result.json` |
| gnome-keyring | `gnome_libsecret`，`isEncryptionAvailable=true` | **34/34 PASS** | `scripts/_probes/linux-probe-libsecret.log`、`linux-probe-result-libsecret.json` |

覆盖项（两轮均通过）：
- 平台识别 linux；首屏渲染、完成 onboarding 后 Hub 正常，两轮均无 renderer console error；
- 无密钥环：`photos.lockSetPassword` 抛出「当前系统不支持安全存储（Keychain/DPAPI），无法启用密码锁」，`lockIsEnabled()===false`，重启后仍保持未启用（不静默降级明文）；
- gnome-keyring：设置密码锁成功、`lockVerify` 校验通过、**重启后仍启用且可解密校验**；
- 窗口切换：`wmctrl` 枚举与激活成功；缺少 `wmctrl` 时返回可操作安装提示；
- 进程管理：`ps` 枚举含 pid/cpu 字段；拒绝结束 pid=1（受保护）；拒绝结束 Leaf 自身进程；可结束探针 `sleep` 子进程并确认退出；
- 浏览器标签（CDP）：VM 上 agent Chromium 9222 端口 1 个标签被列出并激活成功；无 CDP 端口时返回明确远程调试提示；
- 文件索引：utilityProcess + FTS5 建库，索引并检索到 `alpha-unique-needle.txt`；
- 菜单栏：Linux 明确返回不支持（不崩溃）；
- 应用扫描/启动：扫描到探针 `.desktop`（`Leaf Probe App`），执行后 marker 文件生成；
- 回收站（freedesktop `.trashinfo`）：列出条目与 `deletedAt`；恢复到原路径；拒绝恢复 `/etc/passwd` 等回收站外路径；永久删除条目；清空回收站；
- 系统命令：16 个命令 id 可用；`xdotool` 显示桌面成功；`playerctl` 可执行并返回 `No players found` 或明确结果；非法 id 明确报错；缺少 `playerctl` 给安装提示；缺少 `pactl/amixer` 给明确错误；
- 专注护盾：Linux `supported=true`；`xmessage` 命中屏蔽清单后弹出全屏遮罩（`shots-linux/shield.png` 显示「「xmessage」在专注屏蔽清单中」与「放行 60 秒（Esc）」）；`temporaryAllow()` 后命中清除；
- 剪贴板：文本 `add` / `list` 成功。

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
  5. `getConfig().supported` 增加 `isLinux()`。
- 验证：配置屏蔽 `xmessage` 后弹出遮罩，`currentInfo()` 返回 `{appName:'xmessage', pattern:'xmessage', kind:'app'}`，放行后清除。

## 4. Linux 打包产物冒烟

- 构建：`pnpm exec electron-builder --linux dir --x64`（electron-builder 26.15.3），产物 `dist/linux-unpacked/leaf-library`（219 MB，`resources/app.asar` 约 281 MB，含 `app.asar.unpacked`、`plugins`、`frond-plugins`、`extension`）。
- 启动前校验：`app.asar/package.json` 为有效 JSON（name `leaf-library`、version `1.1.0`、main `./out/main/index.js`）。
- 打包产物探针：`LEAF_PROBE_PACKAGED=1 node scripts/_probes/linux-probe.mjs`，**34/34 PASS**（无密钥环 `basic_text` 降级；启动/onboarding、wmctrl、进程保护、CDP、文件索引、菜单栏提示、应用扫描与 `gio launch`、回收站、系统命令/缺失提示、专注护盾、剪贴板、重启往返、两轮无 console error）。日志 `scripts/_probes/linux-probe-packaged.log`、结果 `linux-probe-result-packaged.json`、截图 `shots-linux-packaged/`。
- 打包缺陷修复：Linux 打包版启动时报 `Could not load the "sharp" module using the linux-x64 runtime` / `libvips-cpp.so.8.18.7: cannot open shared object file`。原因是 sharp 0.35 的 Linux 后端把 `libvips-cpp.so` 放在 `@img/sharp-libvips-linux-x64`，`smartUnpack` 只会自动解包 `.node` 不会解包 `.so`，asar 内共享库无法 dlopen。已在 `electron-builder.yml` 的 `asarUnpack` 增加 `node_modules/@img/**`，重新打包后探针全通过（运行时有 `SharpElectronLinux` 兼容警告但不影响启动与 34 项链路）。
- 打包备注：首次尝试把构建 stdout 重定向到项目根目录 `package-linux.log`，因 electron-builder 默认把项目根文件纳入 asar 且打包期间日志持续追加，导致 asar 内 `package.json` 偏移错位（表现为 `Unexpected token '•'`）。后续把构建日志重定向到项目外 `/tmp/leaf-package-linux*.log` 并清理根目录临时日志后正常；发布构建请避免在项目根留下正在写入的日志文件。

## 5. 覆盖矩阵与边界

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| `.desktop` 扫描与 `gio launch` | 已实测 | 探针 marker 验证 |
| wmctrl 窗口枚举/激活 | 已实测（X11） | Wayland 下 wmctrl 不可用，应显示提示 |
| ps 进程枚举/保护/结束 | 已实测 | 含自身与 pid=1 保护 |
| CDP 浏览器标签 | 已实测（有/无端口分支） | VM 上用 agent Chromium 9222 验证 |
| 回收站 `.trashinfo` 列表/恢复/删除/清空 | 已实测 | 含路径越界拒绝 |
| 系统命令 16 项 | 部分实测 | `xdotool` 显示桌面、`playerctl` 无播放器返回、缺失工具提示；音量/媒体键/锁屏/休眠等真实效果需桌面会话人工确认 |
| 专注护盾 | 已实测（X11） | 依赖 `xdotool`/`xprop` |
| safeStorage | 已实测（无密钥环 & gnome-keyring） | KWallet 未实测（代码走 Chromium 选择后端，预期同理） |
| 文件索引 utilityProcess + FTS5 | 已实测 | 检索命中 |
| 剪贴板历史文本 | 已实测 | 图片/HTML/RTF/OCR/Paste-as/粘贴直达未在 Linux 实测 |
| 菜单栏 | 明确不支持 | `MenuBarService` Linux 返回不支持；是否做 AT-SPI 另立决策 |
| Wayland（GNOME） | **未实测** | `wmctrl`/`xdotool` 在 Wayland 下不可用；`ForegroundTracker` 静默跳过；需真实 Wayland 会话记录降级表现 |
| 系统托盘 / 迷你番茄钟 / 全局快捷键 / 文本扩展 uiohook | **未实测** | Xvfb 无托盘/输入服务上下文，仅验证应用启动不崩溃 |
| 3D 预览 WebGL / OCR / pasteBack | **未实测** | 无 GPU/桌面集成环境；需真实桌面补测 |
| 真实 GNOME / KWallet 桌面集成 | **未实测** | 当前用 Xvfb + openbox + 独立 gnome-keyring D-Bus |

## 6. 复现命令

```bash
# Xvfb 会话（若尚未运行）
export DISPLAY=:99.0
# 无密钥环
export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/dbus-session-bus
cd /home/user/leaf-linux
node scripts/_probes/linux-probe.mjs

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

1. 在真实 Ubuntu 22.04/24.04 GNOME（X11 与 Wayland 各一轮）上运行同一探针，重点记录 `wmctrl`/`xdotool` 在 Wayland 的降级提示、托盘、全局快捷键、`uiohook-napi` 与 `pasteBack`。
2. 在 GNOME Keyring 与 KWallet 两种后端分别验证密码锁/AI Key/MCP 凭据重启往返。
3. 用真实 GPU 或 llvmpipe 验证 3D 预览 WebGL 与 OCR/Paste-as 链路。
4. 若需要 Linux 菜单栏全局搜索，另立决策评估 AT-SPI/DBus 方案，不在本批直接实现。