import type { ImportDuplicatePolicy } from '@shared/importTypes'

/** C-14：导入重复策略（localStorage 记住选择；主进程只按传入策略执行） */
export const IMPORT_POLICY_KEY = 'leaf.import.duplicate-policy'

export const IMPORT_POLICY_OPTIONS: Array<{
  value: ImportDuplicatePolicy
  label: string
  description: string
}> = [
  { value: 'skip', label: '跳过已存在', description: '同路径/同源文件已在库中时不再导入（默认）' },
  {
    value: 'replace',
    label: '替换文件',
    description: '保留标签/评分/文件夹，只把文件换成这次选中的版本'
  },
  { value: 'keepBoth', label: '保留两者', description: '再拷贝一份进库，原素材与导入项都保留' },
  {
    value: 'metadataOnly',
    label: '仅更新元数据',
    description: '不新增素材，只补已有素材缺失的宽高等元数据'
  }
]

export function loadImportPolicy(): ImportDuplicatePolicy {
  try {
    const raw = localStorage.getItem(IMPORT_POLICY_KEY)
    if (raw === 'replace' || raw === 'keepBoth' || raw === 'metadataOnly' || raw === 'skip') {
      return raw
    }
  } catch {
    /* localStorage 不可用时用默认 */
  }
  return 'skip'
}

export function saveImportPolicy(policy: ImportDuplicatePolicy): void {
  try {
    localStorage.setItem(IMPORT_POLICY_KEY, policy)
  } catch {
    /* 忽略 */
  }
}
