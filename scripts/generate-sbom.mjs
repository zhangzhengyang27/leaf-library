#!/usr/bin/env node
/**
 * I-15：从 pnpm 的生产依赖生成 CycloneDX 1.5 SBOM。
 *
 * 不引入额外 SBOM 依赖：`pnpm licenses list --json --prod` 已经给出
 * name / versions / license，足以生成组件清单与许可证信息。
 * 生成物用于发布附件与 CI artifact，不提交进 git。
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const out = arg('--out', 'sbom.cdx.json')
const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
const rootRef = `pkg:npm/${pkg.name}@${pkg.version}`

let raw
try {
  raw = execFileSync('pnpm', ['licenses', 'list', '--json', '--prod'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore']
  })
} catch (err) {
  console.error(`[sbom] pnpm licenses 失败：${err.message}`)
  process.exit(1)
}

const byLicense = JSON.parse(raw)
const seen = new Map()
for (const [license, packages] of Object.entries(byLicense)) {
  for (const p of packages ?? []) {
    for (const version of p.versions ?? []) {
      const key = `${p.name}@${version}`
      if (seen.has(key)) continue
      const name = p.name.startsWith('@') ? `%40${p.name.slice(1)}` : p.name
      const ref = `pkg:npm/${name}@${version}`
      const component = {
        type: 'library',
        'bom-ref': ref,
        name: p.name,
        version,
        purl: ref,
        licenses: [
          /^[A-Za-z0-9.+-]+$/.test(license)
            ? { license: { id: license } }
            : { expression: license }
        ]
      }
      if (p.description) component.description = p.description
      if (p.homepage) component.externalReferences = [{ type: 'website', url: p.homepage }]
      seen.set(key, component)
    }
  }
}

const components = [...seen.values()].sort((a, b) =>
  `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`)
)
const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: [{ name: 'leaf-generate-sbom', version: '1' }],
    component: {
      type: 'application',
      'bom-ref': rootRef,
      name: pkg.name,
      version: pkg.version
    }
  },
  components,
  dependencies: [
    {
      ref: rootRef,
      dependsOn: components.map((c) => c['bom-ref'])
    }
  ]
}

writeFileSync(out, `${JSON.stringify(sbom, null, 2)}\n`, 'utf8')
console.log(`[sbom] ${components.length} 个生产组件 → ${out}`)
