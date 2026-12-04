# 依赖安全与 CVE 响应（I-15）

本文件记录 Leaf 的依赖审计口径、SBOM 生成方式与当前已知边界。目标不是“把 audit 数字刷成 0”，而是**随包发布的生产依赖高危为 0**，构建链告警有明确归属与升级计划。

## 一、CI 门禁

`.github/workflows/ci.yml` 的 lint job 在安装依赖后执行：

```bash
pnpm run audit:prod   # pnpm audit --prod --audit-level high --registry=https://registry.npmjs.org
pnpm run sbom         # node scripts/generate-sbom.mjs --out sbom.cdx.json
```

- **生产依赖**（`dependencies`，会进 `app.asar` / 安装包）出现 high/critical 直接红灯。
- **开发依赖**（electron-builder、vitest、vite、playwright 等）不随包发布，不阻断功能 PR；由 Dependabot 每周 PR + 本文件跟踪。
- SBOM 作为 `sbom-cyclonedx` artifact 保存 30 天，发布时也应附到 Release（见 `release.yml` 后续接入）。

## 二、2026-12-04 基线

升级后实测：

| 范围 | high | critical | 说明 |
|---|---:|---:|---|
| 生产依赖 `pnpm audit --prod` | 0 | 0 | electron 44.9.1 / sharp 0.35.5 / markdown-it 15.0.3；`source-map-js` 1.2.2、`undici` 7.30.3 用 pnpm overrides 收敛 |
| 全部依赖（含 dev） | 47 | 5 | 绝大部分来自 electron-builder 构建链的 `tar@7.5.22`（28 条）、cross-spawn、vite/vitest/playwright 等；不进入安装包 |

> `tar@7.5.22` 的最后一个 high 修复只在 `tar@8`；electron-builder 26 仍依赖 tar 7。强行 override 到 tar 8 可能破坏打包解压链，需单独升级/回归，不在 I-15 里做“数字归零”的假动作。

## 三、Dependabot

`.github/dependabot.yml`：

- npm 每周一检查，production / development 分组，minor+patch 自动 PR；
- Electron / Vite / Vitest 大版本单独评估，不自动跟；
- GitHub Actions 每周检查。

## 四、CVE 响应流程

1. **发现**：CI audit 红灯、Dependabot 告警、GitHub Advisory、用户报告。
2. **分级**：
   - 生产依赖 high/critical → 24h 内确认影响面，7 天内出修复或缓解；
   - dev-only → 评估是否影响构建产物/发布链，排入下个维护窗口；
   - 无修复版本 → 记录缓解措施（禁用入口、加校验、网络隔离），在本文登记。
3. **修复**：升级直接依赖优先；transitive 用 pnpm overrides 并跑 `pnpm build` + `pnpm test` + 打包冒烟。
4. **验证**：`pnpm run audit:prod` 为 0；SBOM 重新生成；Release notes 写明安全更新。
5. **披露**：修复发布后可在 CHANGELOG 写“依赖安全更新”，不提前公开未修复细节。

## 五、SBOM

`scripts/generate-sbom.mjs` 从 `pnpm licenses list --json --prod` 生成 CycloneDX 1.5：

```bash
pnpm run sbom
# → sbom.cdx.json（已 gitignore，CI artifact / Release 附件）
```

组件含 name/version/purl/license；不含文件哈希。SBOM 用于回答“这个安装包里有什么”，不是签名或漏洞扫描替代品。

## 六、已知边界

- `pnpm audit` 依赖 npm registry 的 advisory 数据；镜像源（npmmirror）没有 audit endpoint，CI 必须显式 `--registry=https://registry.npmjs.org`。
- 生产依赖 0 high 是 2026-12-04 的快照，不是永久承诺；CI 每次跑都会重新校验。
- Electron 44.9.1 修的是 eMudhra 中间证书缓解；仍然建议跟进 Electron 44.x 安全补丁。
- 未做 `pnpm audit --fix` 的自动大升级；所有 override 都在 `package.json` 的 `pnpm.overrides` 可见、可回滚。
