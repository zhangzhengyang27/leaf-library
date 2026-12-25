# E-22 外部 AI 编辑实跑样本

`cat-01-rembg.png` 由 `e2e/fixtures/ai-eval-real/images/cat-01.jpg`（Wikimedia Commons，CC 授权）经：

```powershell
$env:U2NET_HOME='F:\publish\leaf-library\.cache\rembg'
rembg i -m u2netp cat-01.jpg cat-01-rembg.png
```

产出：512×512、4 通道 RGBA、alpha 范围 0–255（`sharp.stats()` 实测）。

`u2netp` 是小模型（4.6MB），完整 `u2net` 权重 176MB；应用侧可用
`LEAF_REMBG_MODEL=u2netp` 指定。Real-ESRGAN / IOPaint 本机未安装，只验证了
`listExternalEditors()` 的 `available=false` 与安装提示。
