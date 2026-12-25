# Leaf 官网 / 下载页

单文件静态站点，入口 `index.html`；CSS、JS 都内联，图片与录屏在 `assets/`。

## 本地预览

直接用浏览器打开 `index.html` 即可。下载区会请求 GitHub Releases API；离线或限流时自动回退到 Release 入口，不会留下死链。

## 素材来源

- `assets/screen-grid.png` / `screen-inspector.png` / `screen-search.png`：真实应用截图（1440×900，5 张 e2e 夹具图）。
- `assets/leaf-tour.webm`：真实应用录屏，由 `scripts/_probes/capture-site-demo.mjs` 生成。

重新抓取（需先 `pnpm build`，且本机可启动 Electron）：

```bash
RECORD=1 node scripts/_probes/capture-site-demo.mjs
```

脚本会输出截图到 `docs/images/`、录屏到 `docs/demo/`；把录屏改名为 `leaf-tour.webm` 并复制到 `assets/`。

## 发布

```bash
cd site
lark-cli apps +deploy --file-path ./index.html
```

线上地址由命令返回；更新时带上次的 `--app-id` 覆盖同一应用。页面引用的 `assets/` 会随 HTML 一起打包。

## 内容口径

- 不写“全平台安装包都有”：下载区按 Release 实际资产渲染，缺失项明确写“当前 Release 未提供”。
- 校验值优先用 GitHub API 的 `asset.digest`（SHA256）；没有 digest 时引导去 Release 附件。
- 未签名构建的 Gatekeeper / SmartScreen 提示必须保留。
