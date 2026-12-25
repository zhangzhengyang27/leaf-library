/**
 * 多资源库切换状态（D-013）：TitleBar 资源库选择器与 LibraryPanel 共用同一份单例。
 * 资源库菜单（切换/新建/重命名/体检/历史/合并/移除）也在这里打开，避免依赖某个面板挂载。
 */
import { ref } from 'vue'
import { useContextMenu } from '@composables/useContextMenu'
import { useToast } from '@composables/useToast'
import { useLibraryTabs } from '@renderer/stores/libraryTabs'
import { useDialogs } from '../composables/useDialogs'

export interface LibraryView {
  id: string
  name: string
  path: string
  legacy: boolean
  active: boolean
}

export interface MergeProgressView {
  phase: 'tags' | 'photos' | 'done'
  current: number
  total: number
  photosAdded: number
  photosSkipped: number
  tagsAdded: number
  cancelled?: boolean
  error?: string
}

const libraryList = ref<LibraryView[]>([])
const activeLibraryName = ref('默认资源库')
const switchingTo = ref<string | null>(null)
const healthOpen = ref(false)
const historyOpen = ref(false)
const mergeProgress = ref<MergeProgressView | null>(null)

let loaded = false

async function reloadLibraries(): Promise<void> {
  try {
    const res = await window.api.libraries.list()
    libraryList.value = res.libraries
    activeLibraryName.value = res.libraries.find((l) => l.active)?.name ?? '默认资源库'
    // A-09：视图/筛选按库恢复，切库 relaunch 后回到该库上次的视角
    const active = res.libraries.find((l) => l.active)
    if (active) useLibraryTabs().setLibraryScope(active.id)
  } catch {
    /* ignore */
  }
}

async function switchToLibrary(id: string, name: string): Promise<void> {
  if (switchingTo.value) return
  switchingTo.value = name
  // 让遮罩先画出来再 relaunch；250ms 不足以闪烁，但足够 paint 一帧
  await new Promise((resolve) => setTimeout(resolve, 350))
  try {
    await window.api.libraries.switchTo(id)
  } catch {
    switchingTo.value = null
  }
}

function openLibraryMenu(e: MouseEvent): void {
  const menu = useContextMenu()
  const { requestConfirm, requestPrompt } = useDialogs()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const others = libraryList.value.filter((l) => !l.active)
  menu.open(
    rect.left,
    rect.bottom + 4,
    [
      ...libraryList.value.map((l) => ({
        key: `lib-${l.id}`,
        label: l.active ? `✓ ${l.name}` : l.name,
        icon: l.active ? 'ic-check' : 'ic-library-opened'
      })),
      { key: 'd1', divider: true },
      { key: 'create', label: '新建资源库…', icon: 'ic-library-panel-create' },
      { key: 'rename', label: '重命名当前资源库…', icon: 'ic-manage-device-edit' },
      { key: 'health', label: '库体检与存储分析…', icon: 'ic_cog' },
      { key: 'history', label: '操作历史…', icon: 'ic_clock' },
      {
        key: 'merge',
        label: '合并其它资源库…',
        icon: 'ic-library-panel-merge',
        disabled: others.length === 0
      },
      {
        key: 'remove',
        label: '移除资源库登记…',
        icon: 'ic-manage-device-remove',
        disabled: libraryList.value.length < 2
      }
    ],
    async (key) => {
      if (key.startsWith('lib-')) {
        const id = key.slice(4)
        const target = libraryList.value.find((l) => l.id === id)
        if (!target || target.active) return
        requestConfirm(
          '切换资源库',
          `切换到「${target.name}」将重新加载应用（通常 1–3 秒）。`,
          '切换',
          async () => {
            await switchToLibrary(id, target.name)
          }
        )
      } else if (key === 'create') {
        requestPrompt({
          title: '新建资源库',
          label: '资源库名称',
          initialValue: '',
          confirmLabel: '创建',
          onSubmit: async (name) => {
            const created = await window.api.libraries.create(name)
            requestConfirm(
              '切换到新资源库？',
              `「${created.name}」已创建，切换将重新加载应用。`,
              '切换',
              async () => {
                await switchToLibrary(created.id, created.name)
              }
            )
          }
        })
      } else if (key === 'rename') {
        requestPrompt({
          title: '重命名资源库',
          label: '新名称',
          initialValue: activeLibraryName.value,
          confirmLabel: '重命名',
          onSubmit: async (name) => {
            const res = await window.api.libraries.list()
            if (res.activeId) await window.api.libraries.rename(res.activeId, name)
            await reloadLibraries()
          }
        })
      } else if (key === 'health') {
        healthOpen.value = true
      } else if (key === 'history') {
        historyOpen.value = true
      } else if (key === 'merge') {
        requestPrompt({
          title: '合并其它资源库',
          label: '来源资源库名称',
          initialValue: '',
          confirmLabel: '预览',
          onSubmit: async (name) => {
            const source = libraryList.value.find((l) => !l.active && l.name === name.trim())
            if (!source) {
              useToast().error('未找到该资源库', { description: name })
              return
            }
            try {
              const preview = await window.api.libraries.mergePreview(source.id)
              requestConfirm(
                `合并「${source.name}」？`,
                `共 ${preview.photosTotal} 项素材：将新增 ${preview.photosToAdd} 项、跳过重复 ${preview.photosSkipped} 项；` +
                  `标签新增 ${preview.tagsToAdd} 个。合并会拷贝源库文件字节，可随时取消。`,
                '开始合并',
                async () => {
                  mergeProgress.value = {
                    phase: 'tags',
                    current: 0,
                    total: 0,
                    photosAdded: 0,
                    photosSkipped: 0,
                    tagsAdded: 0
                  }
                  try {
                    const result = await window.api.libraries.mergeFrom(source.id)
                    mergeProgress.value = null
                    if (result.error) {
                      useToast().warning('合并中断', {
                        description: `已新增 ${result.photosAdded} 项；${result.error}`
                      })
                    } else if (result.cancelled) {
                      useToast().info('已取消合并', {
                        description: `已保留新增的 ${result.photosAdded} 项素材、${result.tagsAdded} 个标签`
                      })
                    } else {
                      useToast().success('合并完成', {
                        description: `新增 ${result.photosAdded} 项素材、${result.tagsAdded} 个标签；跳过重复 ${result.photosSkipped} 项`
                      })
                    }
                    await reloadLibraries()
                  } catch (error) {
                    mergeProgress.value = null
                    throw error
                  }
                }
              )
            } catch (error) {
              useToast().error('预览失败', { description: (error as Error).message })
            }
          }
        })
      } else if (key === 'remove') {
        requestPrompt({
          title: '移除资源库登记',
          label: '要移除的资源库名称（不删除磁盘文件）',
          initialValue: '',
          confirmLabel: '移除登记',
          onSubmit: async (name) => {
            const source = libraryList.value.find((l) => l.name === name.trim())
            if (!source) {
              useToast().error('未找到该资源库', { description: name })
              return
            }
            const ok = await window.api.libraries.unregister(source.id)
            if (ok) useToast().success('已移除登记')
            else useToast().error('移除失败', { description: '默认资源库不可移除' })
            await reloadLibraries()
          }
        })
      }
    }
  )
}

export function useLibrarySwitcher(): {
  libraryList: typeof libraryList
  activeLibraryName: typeof activeLibraryName
  switchingTo: typeof switchingTo
  healthOpen: typeof healthOpen
  historyOpen: typeof historyOpen
  mergeProgress: typeof mergeProgress
  openLibraryMenu: (e: MouseEvent) => void
  reloadLibraries: () => Promise<void>
  switchToLibrary: (id: string, name: string) => Promise<void>
} {
  if (!loaded) {
    loaded = true
    void reloadLibraries()
  }
  return {
    libraryList,
    activeLibraryName,
    switchingTo,
    healthOpen,
    historyOpen,
    mergeProgress,
    openLibraryMenu,
    reloadLibraries,
    switchToLibrary
  }
}
