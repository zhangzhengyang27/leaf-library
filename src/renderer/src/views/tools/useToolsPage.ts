import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  TOOL_CATEGORIES,
  TOOLS,
  getToolById,
  isToolId,
  resolveToolQuery,
  type ToolCategoryId,
  type ToolDefinition,
  type ToolId
} from './toolCatalog'

export interface ToolGroup {
  id: ToolCategoryId
  label: string
  tools: ToolDefinition[]
}

export function useToolsPage(): {
  query: Ref<string>
  category: Ref<ToolCategoryId | 'all'>
  activeTool: ComputedRef<ToolDefinition>
  activeToolId: Ref<ToolId>
  groups: ComputedRef<ToolGroup[]>
  totalCount: number
  selectTool: (id: ToolId) => void
} {
  const route = useRoute()
  const router = useRouter()

  const query = ref('')
  const category = ref<ToolCategoryId | 'all'>('all')
  const activeToolId = ref<ToolId>(resolveToolQuery(route.query.tool))

  watch(
    () => route.query.tool,
    (value) => {
      if (isToolId(value)) activeToolId.value = value
    }
  )

  const activeTool = computed(() => getToolById(activeToolId.value))

  const groups = computed<ToolGroup[]>(() => {
    const q = query.value.trim().toLowerCase()
    return TOOL_CATEGORIES.filter((cat) => category.value === 'all' || cat.id === category.value)
      .map((cat) => ({
        id: cat.id,
        label: cat.label,
        tools: TOOLS.filter((tool) => {
          if (tool.category !== cat.id) return false
          if (!q) return true
          const haystack = [tool.name, tool.description, ...tool.keywords].join(' ').toLowerCase()
          return haystack.includes(q)
        })
      }))
      .filter((group) => group.tools.length > 0)
  })

  function selectTool(id: ToolId): void {
    activeToolId.value = id
    if (route.query.tool === id) return
    router.replace({ path: '/tools', query: { ...route.query, tool: id } }).catch(() => {
      /* 路由跳转失败时仍保留本地选中态 */
    })
  }

  return {
    query,
    category,
    activeTool,
    activeToolId,
    groups,
    totalCount: TOOLS.length,
    selectTool
  }
}
