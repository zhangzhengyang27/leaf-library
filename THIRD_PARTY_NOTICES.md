# 第三方资产声明

生产依赖的完整包名/版本/许可证清单见 [`docs/第三方依赖许可证.md`](docs/第三方依赖许可证.md)（由 `pnpm run licenses` 生成，CI 校验）。
本文件说明随仓库分发的图标资产。

本仓库的 `src/renderer/src/assets/lucide-icons/` 由 Lucide（https://lucide.dev）图标生成，
用于替代 D-026 开源清理中不随仓库分发的 Eagle 原始图标。生成脚本见
`scripts/generate-app-icons.mjs`，映射表见 `scripts/app-icon-map.mjs`。

## Lucide

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

部分图标派生自 Feather（https://feathericons.com），适用 MIT 许可证：

The MIT License (MIT)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Google Draco（three.js 捆绑解码器）

3D 预览的 `DRACOLoader` 随包分发 three.js 仓库内的 Draco 解码器文件
（`draco_decoder.wasm`、`draco_decoder.js`、`draco_wasm_wrapper.js`，位于 `node_modules/three/examples/jsm/libs/draco/`），
来源于 Google Draco（https://github.com/google/draco），
Copyright 2016 Google Inc.，适用 Apache License 2.0（https://www.apache.org/licenses/LICENSE-2.0）。

## meshoptimizer（three.js 捆绑 Meshopt 解码器）

3D 预览的 `GLTFLoader` 通过 three.js 仓库内的 `meshopt_decoder.module.js`
（位于 `node_modules/three/examples/jsm/libs/`）解码 `EXT_meshopt_compression` 压缩的 glb/gltf，
来源于 meshoptimizer（https://github.com/zeux/meshoptimizer），
Copyright (C) 2016-2026 Arseny Kapoulkine，适用 MIT License：

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
