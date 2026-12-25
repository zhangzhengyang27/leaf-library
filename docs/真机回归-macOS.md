# macOS 真机回归（N3：Keychain / Touch ID）

> 状态：**待执行（阻塞于 macOS + Touch ID 真机）**  
> 准备日期：2026-12-22  
> 范围：`safeStorage`（Keychain）加密落盘、Touch ID 解锁、macOS 打包/签名冷启动。  
> 当前环境为 Windows 11 与 Linux Xvfb，没有 macOS 设备；本文件先固化检查表与可执行探针，拿到 Mac 后按此执行并回填结果。

## 1. 代码与打包前置核对（已完成）

| 项 | 结论 | 依据 |
| --- | --- | --- |
| Keychain 接入 | 使用 Electron `safeStorage`（macOS 后端为 Keychain） | `src/main/services/PhotosLockService.ts`、`FolderLockService.ts`、`deepseekConfig.ts`、`BackupEncryption.ts`、`ClipServer.ts`、`src/main/frond/services/mcp/store.ts` |
| 外部 MCP 凭据 | `mcp.servers` / `mcp.confirmedServers` 写入 `enc:v1:` + `safeStorage` 密文，读取兼容旧明文 | `src/main/frond/services/mcp/store.ts` |
| 密码锁 fail-closed | `safeStorage.isEncryptionAvailable()===false` 时设置密码锁直接报错「当前系统不支持安全存储（Keychain/DPAPI），无法启用密码锁」 | `PhotosLockService.ts`（Linux 无密钥环已实测同口径） |
| Touch ID 平台门禁 | 仅 `darwin`；`systemPreferences.canPromptTouchID()` 判定硬件/可用性，`promptTouchID()` 成功后只调用 `lockUnlockWithTouchId()` 放行会话 | `src/main/modules/touchId.ts`、`src/shared/touchId.ts` |
| Touch ID 不存密码 | 密码只经 `safeStorage.encryptString` 存偏好；Touch ID 成功不读取/不回写明文 | `PhotosLockService.ts`、`touchId.ts` |
| 开关联动 | 设/改密码 `lockSetPassword` 删除 `photos.lock.touchid.enabled.v1`；移除密码 `lockClear` 同步删除密码与开关 | `PhotosLockService.ts` |
| 打包配置 | `hardenedRuntime: true`、`entitlementsInherit: build/entitlements.mac.plist`、`extendInfo` 已声明相机/屏幕/麦克风/文稿/下载目录用途；Touch ID 经 LocalAuthentication 不需 `NSFaceIDUsageDescription`（Face ID 才需要） | `electron-builder.yml`、`build/entitlements.mac.plist` |
| 自动化探针 | 新增 `scripts/_probes/macos-probe.mjs`（非交互默认；`LEAF_PROBE_TOUCHID_TOUCH=1` 开启人工指纹交互） | 本轮 |

## 2. 真机环境记录（执行时填写）

| 字段 | 值 |
| --- | --- |
| macOS 版本 / Build | 待填（`sw_vers`） |
| 芯片 / 架构 | 待填（`uname -m`：arm64 / x86_64） |
| 设备型号与 Touch ID | 待填（内建/外接键盘、是否有 Touch ID） |
| Electron / 应用版本 | 待填（探针 `SYS` 输出） |
| 构建方式 | 开发构建 `pnpm build` / 打包 `pnpm build:mac`（dmg） |
| 签名方式 | 待填（`codesign -dv --verbose=2 <exec>`；Developer ID / 本地未签名） |
| Keychain 登录状态 | 待填（登录钥匙串已解锁 / 锁屏状态测试） |

## 3. 自动探针

```bash
cd <repo>
pnpm install --frozen-lockfile
pnpm build
node scripts/_probes/macos-probe.mjs
# 需要真机触摸指纹时：
LEAF_PROBE_TOUCHID_TOUCH=1 node scripts/_probes/macos-probe.mjs
# 打包产物（先 pnpm build:mac，再指向应用内可执行文件）：
LEAF_PROBE_EXECUTABLE="/Applications/Leaf 素材库.app/Contents/MacOS/Leaf 素材库" \
  node scripts/_probes/macos-probe.mjs
```

探针写入 `scripts/_probes/macos-probe-result.json` 与 `scripts/_probes/shots-macos/`（`main.png`、`lock-screen-touchid.png`、`restarted.png`），并打印系统信息、`codesign` 摘要与 `SUMMARY x/y PASS`。

自动断言覆盖：
- 平台 darwin、macOS 版本/架构/应用版本记录；
- `safeStorage.isEncryptionAvailable()===true`、`encryptString`/`decryptString` 往返密文不出现明文；
- 密码锁设置成功、`userData` 全目录扫描不到密码明文、正确/错误密码校验；
- 重新载入后进入锁屏、Touch ID 解锁按钮在 `available` 时显示、密码回退解锁；
- 开启/关闭 Touch ID 状态机；无 Touch ID 硬件时返回结构化错误；
- 修改密码后 Touch ID 开关自动清零、新密码可校验；
- 关闭应用重启后：Keychain 仍可用、密码锁仍启用、原密码可解密校验、Touch ID 开关状态持久化；
- 两轮渲染无 console error。

## 4. 人工检查表（自动探针未覆盖）

### 4.1 Keychain / `safeStorage`
- [ ] 干净 `userData` 首启 `isEncryptionAvailable()===true`；若登录钥匙串被锁定，应用给出安全存储不可用提示且密码锁不静默降级明文。
- [ ] AI Provider Key（设置 › AI）保存后，磁盘配置文件中为密文/`safeStorage` 产物，重启后仍可用于请求；日志/导出不含明文 Key。
- [ ] 剪藏 / 本地 MCP 主 Token（设置 › MCP 工具）落盘为 `safeStorage` 密文，重启后剪藏与 API 鉴权正常；最小权限 Token 只存 SHA-256 哈希。
- [ ] 外部 MCP 服务器 `env`/`headers` 保存后 `leaf-app.db` 中为 `enc:v1:` 密文，重启后能连接；界面不回显明文；读取旧版明文配置可平滑迁移（首次保存转为密文）。
- [ ] 开启自动备份并设置备份密码，生成 `.leafbak` 非明文/不可直接读取；恢复时输入正确密码可还原，错误密码明确失败。
- [ ] 损坏密文 fail-safe：在临时 Profile 中把密码锁/外部 MCP 的密文列改为非法 base64 或截断密文，重启后不崩溃、不把密文当明文执行；密码锁拒绝解锁并允许用备份/重置流程恢复。
- [ ] 钥匙串拒绝访问：在钥匙串访问中拒绝 Leaf 访问条目后，应用返回结构化错误（不崩溃、不降级明文）。

### 4.2 Touch ID
- [ ] 带 Touch ID 的 Mac：`lockTouchIdStatus()` 返回 `supported=true, available=true`；锁屏显示「使用 Touch ID 解锁」。
- [ ] 指纹验证成功：仅当前会话解锁（`locked=false`），不写回密码明文，应用无额外 Keychain 明文项。
- [ ] 取消指纹（点取消/超时）：返回 `code='failed'` + 中文提示，停留锁屏，密码仍可解锁。
- [ ] 指纹连续失败后回退密码：多次失败仍可输入密码解锁，不会锁死应用。
- [ ] 合盖/外接键盘无 Touch ID/无硬件：`available=false`，锁屏不显示指纹按钮，设置里开关禁用并提示「当前 Mac 未配备 Touch ID 或 Touch ID 不可用」；强行开启返回结构化错误。
- [ ] 设/改/移除密码：改密后原 Touch ID 开关清除、锁屏不再显示指纹按钮；重新开启需再次主动打开；移除密码后锁屏消失且开关清除。
- [ ] 并发/重入：Touch ID 提示未结束再次点击不重复弹窗（按钮 loading），验证成功后不重复调用 `lockUnlockWithTouchId`。

### 4.3 打包与系统集成
- [ ] `pnpm build:mac` 产出 arm64/x64 dmg（或对应架构单包），dmg 拖入 Applications 后冷启动通过 Gatekeeper/公证检查（无签名本地包记录 `NotSigned` 并记录绕过方式）。
- [ ] `codesign -dv --verbose=2` / `codesign -d --entitlements :-` 确认 hardened runtime 与 entitlements 生效；首次截图/相机/麦克风弹权限说明正确。
- [ ] Touch ID 在打包 `.app` 内可弹出（开发版通过不代表 hardened runtime 下通过）。
- [ ] 锁屏状态下重启应用仍保持锁定；托盘/菜单栏、Dock 图标正常。

### 4.4 顺带回归（与 N4 对应平台能力）
- [ ] macOS 日历 EventKit 授权、系统菜单栏、AppleScript 窗口切换/浏览器标签、回收站、应用扫描（N4 之外的 macOS 真机项）。
- [ ] 文本扩展 / Hyper Key（`uiohook-napi` 原生模块 arm64 加载）与 3D 预览 WebGL。

## 5. 验收口径

- 自动探针 `SUMMARY` 全部 PASS（`LEAF_PROBE_TOUCHID_TOUCH=1` 下含真实指纹解锁 PASS）；截图与结果 JSON 存入 `scripts/_probes/shots-macos/`、`macos-probe-result.json`。
- 第 4 节人工项全部勾选，记录 macOS 版本/芯片/签名方式与异常截图。
- 现有 Windows 降级契约单测/探针不回归；`pnpm lint`、`pnpm typecheck`、`pnpm test` 绿。
- 发现的缺陷在同一分支修复并补单测/探针，更新 `docs/BACKLOG.md` N3 勾选、`CHANGELOG.md`、`docs/安全复查-2026-12-Frond合并.md`。

## 6. 已知边界

- 没有带 Touch ID 的 Mac 时无法给出通过结论；无 Touch ID 的 Mac 只能验证 `available=false` 降级分支。
- Apple Silicon 与 Intel 的 `uiohook-napi`/`sharp` 原生二进制分别安装，打包机上必须确保目标架构依赖存在。
- 探针默认不主动弹指纹框，避免无人值守卡住；必须设置 `LEAF_PROBE_TOUCHID_TOUCH=1` 或按第 4.2 节人工点击验证成功链路。