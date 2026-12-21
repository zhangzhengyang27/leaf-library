/**
 * 仓库 scripts/ 速查表（工具页「开发脚本与文档」面板）
 *
 * 完整说明、参数与使用场景见仓库 docs/TOOLS.md；这里只保留工具页展示所需的
 * 名称、运行命令与一句话用途，避免面板引用大量静态文档。
 */
export interface DevScriptEntry {
  name: string
  command: string
  description: string
}

export interface DevScriptGroup {
  id: string
  label: string
  hint: string
  scripts: DevScriptEntry[]
}

export const DEV_SCRIPT_GROUPS: DevScriptGroup[] = [
  {
    id: 'gates',
    label: '校验门禁',
    hint: '提交前/CI 里的静态检查，用来拦截 SFC 残缺、源码截断、契约漂移和文档不一致',
    scripts: [
      {
        name: 'check-sfc-integrity',
        command: 'node scripts/check-sfc-integrity.mjs',
        description: '检查 .vue 模板段/脚本段是否残缺（补齐 vue-tsc 看不见的截断）'
      },
      {
        name: 'check-source-integrity',
        command: 'node scripts/check-source-integrity.mjs',
        description: '检查恢复遗留的截断件、缺失资源与无人引用的死文件'
      },
      {
        name: 'check-ipc-contract',
        command: 'node scripts/check-ipc-contract.mjs',
        description: '核对 IPC 契约声明、preload 暴露与主进程 handler 三者一致'
      },
      {
        name: 'check-preload-arity',
        command: 'node scripts/check-preload-arity.mjs',
        description: '检查 preload 调用参数个数与 IPC 契约匹配'
      },
      {
        name: 'check-dependency-policy',
        command: 'node scripts/check-dependency-policy.mjs',
        description: '检查依赖引入是否符合项目策略'
      },
      {
        name: 'check-doc-consistency',
        command: 'node scripts/check-doc-consistency.mjs',
        description: '检查文档（组件、快捷键、Schema 等）与代码实现一致'
      },
      {
        name: 'check-core-coverage',
        command: 'node scripts/check-core-coverage.mjs',
        description: '检查核心链路是否被 e2e 用例覆盖'
      },
      {
        name: 'check-worktree-state',
        command: 'node scripts/check-worktree-state.mjs',
        description: '检查工作区是否存在未对账的改动（多会话写盘纪律）'
      },
      {
        name: 'check-light-mode-readiness',
        command: 'node scripts/check-light-mode-readiness.mjs',
        description: '检查浅色主题 token/外层容器就绪度'
      },
      {
        name: 'lint-css-changed',
        command: 'node scripts/lint-css-changed.mjs',
        description: '只对本次改动的 CSS 做规则检查'
      },
      {
        name: 'check-release-tag',
        command: 'node scripts/check-release-tag.mjs',
        description: '校验发布 tag 与版本号/发布说明一致'
      }
    ]
  },
  {
    id: 'fixtures',
    label: '测试夹具',
    hint: '按需生成或下载测试素材（二进制样本通常不入库）',
    scripts: [
      {
        name: 'make-ai-eval-fixtures',
        command: 'node scripts/make-ai-eval-fixtures.mjs',
        description: '生成 AI 评估集固定样本（图片、查询与动作）'
      },
      {
        name: 'make-ai-eval-real',
        command: 'node scripts/make-ai-eval-real.mjs',
        description: '生成真实素材版 AI 评估集'
      },
      {
        name: 'make-office-fixtures',
        command: 'python scripts/make-office-fixtures.py',
        description: '生成 Office 文档夹具（docx / xlsx / pptx 等）'
      },
      {
        name: 'make-pdf-matrix',
        command: 'python scripts/make-pdf-matrix.py',
        description: '生成覆盖加密、损坏与版式的 PDF 矩阵夹具'
      },
      {
        name: 'make-video-codec-fixtures',
        command: 'node scripts/make-video-codec-fixtures.mjs',
        description: '生成视频编码 / HDR / 旋转样本矩阵'
      },
      {
        name: 'fetch-raw-fixtures',
        command: 'node scripts/fetch-raw-fixtures.mjs',
        description: '按需下载相机 RAW 样本'
      },
      {
        name: 'fetch-audio-fixtures',
        command: 'bash scripts/fetch-audio-fixtures.sh',
        description: '拉取音频真素材做基准（不入库）'
      }
    ]
  },
  {
    id: 'release',
    label: '构建与发布',
    hint: '应用图标映射、发布物料与构建对比',
    scripts: [
      {
        name: 'app-icon-map',
        command: 'node scripts/app-icon-map.mjs',
        description: '缺失 Eagle 图标的 Lucide 单色替代映射表（D-026）'
      },
      {
        name: 'generate-app-icons',
        command: 'node scripts/generate-app-icons.mjs',
        description: '按映射表复制 Lucide SVG 生成应用图标'
      },
      {
        name: 'icon-inventory',
        command: 'node scripts/icon-inventory.mjs',
        description: '扫描源码里的 AppIcon 引用并列出图标缺口'
      },
      {
        name: 'generate-sbom',
        command: 'node scripts/generate-sbom.mjs',
        description: '生成软件物料清单（SBOM）'
      },
      {
        name: 'generate-third-party-notices',
        command: 'node scripts/generate-third-party-notices.mjs',
        description: '生成第三方许可声明'
      },
      {
        name: 'generate-release-notes',
        command: 'node scripts/generate-release-notes.mjs',
        description: '生成发布说明'
      },
      {
        name: 'write-release-checksums',
        command: 'node scripts/write-release-checksums.mjs',
        description: '写入发布文件校验和'
      },
      {
        name: 'compare-builds',
        command: 'node scripts/compare-builds.mjs',
        description: '比较两次构建产物差异'
      },
      {
        name: 'build-plugin-packages',
        command: 'node scripts/build-plugin-packages.mjs',
        description: '构建插件 SDK 与 Raycast 兼容层（packages/* → dist）'
      }
    ]
  },
  {
    id: 'diagnostics',
    label: '环境与诊断',
    hint: '本机环境自查、性能基准与视觉走查辅助',
    scripts: [
      {
        name: 'check-ai-env',
        command: 'node scripts/check-ai-env.mjs',
        description: '自查 AI（onnxruntime）运行环境'
      },
      {
        name: 'bench-embedding',
        command: 'node scripts/bench-embedding.mjs',
        description: '文本/图像向量嵌入性能基准'
      },
      {
        name: 'capture-shell',
        command: 'node scripts/capture-shell.mjs',
        description: '启动应用并截图做视觉走查'
      },
      {
        name: 'patch-dev-electron',
        command: 'node scripts/patch-dev-electron.mjs',
        description: '开发态重命名 Electron 壳子（macOS CFBundleName）'
      }
    ]
  }
]
