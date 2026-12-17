import { computed, ref } from 'vue'
import type { SettingsCtx } from './settingsCtx'
import { useToast } from '@composables/useToast'
import type { InstalledPlugin } from '@renderer/types/plugin'
import type { ClipAudit } from '@shared/types'

export function useSettingsPluginsClip(_ctx: SettingsCtx): SettingsCtx {
  // ── 插件 ──

  const plugins = ref<InstalledPlugin[]>([])
  async function loadPlugins(): Promise<void> {
    try {
      plugins.value = await window.api.plugins.list()
    } catch {
      plugins.value = []
    }
  }

  // ── 剪藏服务 ──

  const clipRunning = ref(false)
  const clipPort = ref<number | null>(null)
  const clipToken = ref<string | null>(null)
  const clipShowToken = ref(false)
  const clipRegenerating = ref(false)
  const clipAudit = ref<ClipAudit>({ events: [], clients: [] })
  const clipRecentEvents = computed(() => clipAudit.value.events.slice(0, 5))

  // I-10：scoped token（最小权限 / 过期 / 撤销）
  type ClipScope = 'read' | 'write' | 'import' | 'organize'
  interface ClipTokenView {
    id: string
    name: string
    scopes: ClipScope[]
    createdAt: number
    expiresAt: number | null
    lastUsedAt: number | null
    revokedAt: number | null
    expired: boolean
  }
  const clipTokens = ref<ClipTokenView[]>([])
  const clipTokenName = ref('')
  const clipTokenScopes = ref<ClipScope[]>(['read'])
  const clipTokenDays = ref<number | null>(30)
  const clipCreating = ref(false)
  const clipNewToken = ref<string | null>(null)
  const clipScopeOptions: Array<{ id: ClipScope; label: string; description: string }> = [
    { id: 'read', label: '读取', description: '搜索、看图、统计、文件夹/标签清单' },
    { id: 'write', label: '写元数据', description: '加/删标签、评分、描述、书签' },
    { id: 'import', label: '导入', description: '按路径导入、网页剪藏' },
    { id: 'organize', label: '整理', description: '建夹、移动、删除进回收站、撤销' }
  ]

  function toggleClipScope(scope: ClipScope): void {
    if (scope === 'read') return
    clipTokenScopes.value = clipTokenScopes.value.includes(scope)
      ? clipTokenScopes.value.filter((s) => s !== scope)
      : [...clipTokenScopes.value, scope]
  }

  async function loadClipTokens(): Promise<void> {
    try {
      clipTokens.value = await window.api.photos.clipServer.listTokens()
    } catch {
      /* ignore */
    }
  }

  async function onCreateClipToken(): Promise<void> {
    clipCreating.value = true
    try {
      const created = await window.api.photos.clipServer.createToken({
        name: clipTokenName.value,
        scopes: clipTokenScopes.value,
        expiresInDays: clipTokenDays.value
      })
      clipNewToken.value = created.token
      clipTokenName.value = ''
      clipTokenScopes.value = ['read']
      await loadClipTokens()
      useToast().success('Token 已创建', { description: '明文只显示这一次，请立即复制' })
    } catch (e) {
      useToast().error('创建失败', { description: (e as Error).message })
    } finally {
      clipCreating.value = false
    }
  }

  async function onRevokeClipToken(id: string): Promise<void> {
    try {
      await window.api.photos.clipServer.revokeToken(id)
      await loadClipTokens()
      useToast().success('Token 已撤销')
    } catch (e) {
      useToast().error('撤销失败', { description: (e as Error).message })
    }
  }

  const clipTokenMasked = computed(() => {
    if (!clipToken.value) return '—'
    if (clipShowToken.value) return clipToken.value
    return `${clipToken.value.slice(0, 6)}••••••${clipToken.value.slice(-4)}`
  })

  const clipServiceUrl = computed(() =>
    clipPort.value != null && clipToken.value
      ? `http://localhost:${clipPort.value}/?token=${clipToken.value}`
      : ''
  )

  async function loadClipConfig(): Promise<void> {
    try {
      const cfg = await window.api.photos.clipServer.getConfig()
      clipRunning.value = cfg.running
      clipPort.value = cfg.port
      clipToken.value = cfg.token
      clipAudit.value = await window.api.photos.clipServer.getAudit()
      await loadClipTokens()
    } catch {
      /* ignore */
    }
  }

  async function onRegenerateClipToken(): Promise<void> {
    clipRegenerating.value = true
    try {
      const next = await window.api.photos.clipServer.regenerateToken()
      clipToken.value = next.token
      useToast().success('Token 已重新生成', { description: '请在浏览器扩展中同步更新' })
    } catch {
      useToast().error('重新生成失败')
    } finally {
      clipRegenerating.value = false
    }
  }

  function copyClipField(value: string, label: string): void {
    void navigator.clipboard.writeText(value).then(() => {
      useToast().success(`${label}已复制`)
    })
  }

  // ── 开发者选项：数据目录 / 日志 ──
  return {
    plugins,
    loadPlugins,
    clipRunning,
    clipPort,
    clipToken,
    clipShowToken,
    clipRegenerating,
    clipAudit,
    clipRecentEvents,
    clipTokens,
    clipTokenName,
    clipTokenScopes,
    clipTokenDays,
    clipCreating,
    clipNewToken,
    clipScopeOptions,
    toggleClipScope,
    loadClipTokens,
    onCreateClipToken,
    onRevokeClipToken,
    clipTokenMasked,
    clipServiceUrl,
    loadClipConfig,
    onRegenerateClipToken,
    copyClipField
  }
}
