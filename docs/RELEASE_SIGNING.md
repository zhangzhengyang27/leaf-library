# 发布签名、公证与校验和

本文件是 K-01（macOS 签名/公证）、K-02（Windows 签名/SmartScreen）与 K-04（`leaf://` 协议注册）的落地口径。发布链在 `.github/workflows/release.yml`，打包配置在 `electron-builder.yml`。

## 一、当前状态（2026-12-20）

- **macOS**：`electron-builder.yml` 已开 `hardenedRuntime` 与 `notarize`；CI 不再无条件设置 `CSC_IDENTITY_AUTO_DISCOVERY=false`。
  - 配了 `MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD`：electron-builder 用该证书签名；再配 Apple 公证凭据则自动公证。
  - 未配证书：electron-builder 打 warn 并产出**未签名包**，不会伪装成已签名；发布附件会带 `UNSIGNED-BUILD-mac-*.txt`。
- **Windows**：未配 `WIN_CSC_LINK` 时产出**未签名 NSIS 安装包**，发布附件带 `UNSIGNED-BUILD-win-x64.txt`；配了证书则签名并做 Authenticode 校验。
- **Linux**：`linux-x64` 矩阵任务在 `ubuntu-latest` 上构建 AppImage / deb / snap（构建前安装 `snapcraft`），不做代码签名；发布附件带 `UNSIGNED-BUILD-linux-x64.txt` 说明。
- **校验和**：每个平台构建完都会生成 `SHA256SUMS-<target>.txt` 并上传到同一个 GitHub Release。
- **`leaf://`**：`electron-builder.yml` 的 `protocols` 已声明 `leaf` scheme；安装器写入系统注册表 / LaunchServices 后，冷启动与热启动都走 `src/main/modules/deepLink.ts` 的既有入口。

> 校验和只能证明“下载到的文件与发布附件一致”，不能证明发布者身份；身份由代码签名/公证保证。没有证书时不要把 SHA256 说成“已验签”。

## 二、GitHub Actions 需要的 Secrets

### macOS 签名 + 公证

| Secret | 用途 |
|---|---|
| `MAC_CSC_LINK` | Developer ID Application 证书（`.p12` 的 base64，或可被 electron-builder 读取的 URL） |
| `MAC_CSC_KEY_PASSWORD` | `.p12` 密码 |
| `APPLE_ID` | Apple ID |
| `APPLE_APP_SPECIFIC_PASSWORD` | App 专用密码（不是账号密码） |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

Apple 公证凭据必须**三件齐全**；只配一半会让 electron-builder 抛 `InvalidConfigurationError`。完全都不配则按未签名/未公证降级。

### Windows 签名

| Secret | 用途 |
|---|---|
| `WIN_CSC_LINK` | 代码签名证书（`.pfx` 的 base64，或可被 electron-builder 读取的 URL） |
| `WIN_CSC_KEY_PASSWORD` | `.pfx` 密码 |

EV 证书如果只以硬件令牌形式发放，GitHub 托管 runner 无法直接使用；需要在自托管 runner 上挂令牌，或改用云签名服务。当前 workflow 面向“可导出 `.pfx` 的 OV/EV 证书”。

## 三、CI 行为

`.github/workflows/release.yml` 在打 `v*` tag 后按三平台矩阵执行：

1. `pnpm build:<platform> --publish always`：构建并上传安装包到 GitHub Release。
2. macOS：若 `MAC_CSC_LINK` 存在，`codesign --verify --deep --strict` + `spctl --assess`；不通过则 job 失败。
3. Windows：若 `WIN_CSC_LINK` 存在，用 `Get-AuthenticodeSignature` 检查 `Status=Valid`；不通过则 job 失败。
4. Linux：`ubuntu-latest` 安装 `snapcraft` 后执行 `pnpm build:linux --publish always --x64`，产出 AppImage / deb / snap；不涉及签名校验。
5. 生成 `SHA256SUMS-<target>.txt`；未签名时生成 `UNSIGNED-BUILD-<target>.txt`。
6. 用 `gh release upload --clobber` 把校验和/未签名说明补到同一个 Release。

## 四、本地发布前验证

```bash
# 1) 构建 + 打包（不发布）
pnpm build:win          # 或 build:mac / build:linux

# 2) 生成校验和
node scripts/write-release-checksums.mjs --dir dist --out dist/SHA256SUMS-local.txt

# 3) Windows 验签（配了证书才有 Valid）
powershell -NoProfile -Command "(Get-AuthenticodeSignature (Get-ChildItem dist -Filter *.exe | Select-Object -First 1).FullName).Status"

# 4) macOS 验签 + Gatekeeper
codesign --verify --deep --strict --verbose=2 "dist/mac-arm64/Leaf 素材库.app"
spctl --assess --type execute --verbose=4 "dist/mac-arm64/Leaf 素材库.app"

# 5) 校验和复核
shasum -a 256 -c dist/SHA256SUMS-local.txt
```

macOS 路径按实际产物目录调整（Intel 构建通常在 `dist/mac/`，Apple Silicon 在 `dist/mac-arm64/`）。

## 五、未签名包的用户提示

- **Windows SmartScreen**：首次运行可能显示“Windows 已保护你的电脑 / 未知发布者”。这是未签名包的预期行为，不是文件损坏。先核对 Release 里的 `SHA256SUMS-win-x64.txt`；确认一致后可选“更多信息 → 仍要运行”。要消除提示只能购买并配置代码签名证书（OV 逐步积累信誉，EV 通常立即通过）。
- **macOS Gatekeeper**：未签名/未公证的 `.dmg` 可能被拦。核对 `SHA256SUMS-mac-*.txt` 后，可在“系统设置 → 隐私与安全性”里选择“仍要打开”，或对 App 右键“打开”。正式分发应配置 Developer ID + 公证，不应教用户长期绕过 Gatekeeper。

## 六、`leaf://` 协议

`electron-builder.yml` 的 `protocols` 负责 macOS Info.plist 与 Linux desktop 条目；Windows 的 NSIS 安装器不读这段，由 `build/installer.nsh` 的 `customInstall` / `customUnInstall` 写/删 `Software\Classes\leaf`：

```yaml
protocols:
  - name: Leaf
    schemes:
      - leaf
nsis:
  include: build/installer.nsh
```

安装后：

- macOS：Info.plist 的 `CFBundleURLTypes` 含 `leaf`，由 LaunchServices 派发 `open-url`。
- Windows：NSIS 安装时写 `HKCU\Software\Classes\leaf`（per-machine 安装则写 HKLM），`shell\open\command` 指向 `$INSTDIR\Leaf.exe "%1"`；冷启动走 argv，热启动走 `second-instance`。
- Linux：desktop 文件的 `MimeType=x-scheme-handler/leaf`，由桌面环境派发。
- 开发态不注册 scheme（避免把通用 Electron 二进制写成 `leaf:` 处理器），只验证 argv 路径；真机验收用 `e2e/deep-link.spec.mjs`。

验收：

```bash
pnpm build
pnpm exec playwright test e2e/deep-link.spec.mjs
```

2026-12-04 本机静默安装到临时目录实测：`HKCU\Software\Classes\leaf` 的默认值、`URL Protocol`、`DefaultIcon`、`shell\open\command` 均写入正确，命令指向 `$INSTDIR\Leaf.exe "%1"`；静默卸载后该键被删除。安装包层面的冷/热启动仍需真机点一次 `leaf://` 链接确认，脚本无法替代 LaunchServices/Explorer 的派发。

安装包层面的验收需要真机安装后执行 `start leaf://item/<uuid>`（Windows）或 `open "leaf://item/<uuid>"`（macOS），确认能拉起已安装的 Leaf 并跳到对应素材。

## 七、证书缺口（诚实边界）

仓库内没有证书，CI 也没有配置上述 Secrets 时，K-01/K-02 只能完成“未签名包明确标识 + SHA256 + 验证脚本/清单”这一半；`spctl` 通过、SmartScreen 无警告这两条验收必须在拿到证书并注入 Secrets 后重跑。不要把未签名产物宣称为“已签名/已公证”。
