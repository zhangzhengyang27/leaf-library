<script setup lang="ts">
/**
 * ContextMenu · 全局右键菜单（D-034：由 Naive UI NDropdown 承载）
 *
 * 状态源见 composables/useContextMenu.ts（模块单例），调用方 API 不变：
 *   menu.open(x, y, items, onPick, { searchable })
 *
 * 能力对齐原 UContextMenu：
 * - 二级子菜单：MenuItem.children → NDropdown 级联子菜单，回传 `sub:<父项>:<子项>`
 * - 色点行：MenuItem.colors → 行内 NButton 圆点，回传 `color:<项>:<色>`
 * - 星级行：MenuItem.stars → 行内 NRate，回传 `rate-<n>`
 * - 搜索框（Eagle 卡片右键菜单形态）：固定定位的 NInput + role="menu" 容器，
 *   输入时过滤菜单项（保留原 visibleItems 的匹配与分隔线规则）
 * - Esc / 点击外部 / 失焦 / 缩放视口关闭；Esc 在捕获阶段吃掉，避免连带关掉预览浮层
 */
import {
  computed,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type HTMLAttributes,
  type VNode
} from 'vue'
import { NButton, NDropdown, NInput, NRate, type DropdownOption } from 'naive-ui'
import AppIcon from './AppIcon.vue'
import { useContextMenu, type MenuItem } from '../composables/useContextMenu'

/** 传给 NDropdown 的选项（附带原始 MenuItem 供自定义 label 渲染与回查） */
interface MenuOption {
  type?: 'divider' | 'group'
  key?: string | number
  label?: string
  disabled?: boolean
  children?: MenuOption[]
  __kind?: 'colors' | 'stars'
  __item?: MenuItem
}

const { state, close } = useContextMenu()

const query = ref('')
const searchWrapRef = ref<HTMLElement | null>(null)
const searchInputRef = ref<InstanceType<typeof NInput> | null>(null)

watch(state, (s) => {
  query.value = ''
  if (s?.searchable) {
    void nextTick(() => searchInputRef.value?.focus())
  }
})

/** 过滤后的可见项（对齐原 visibleItems：搜索词命中子项时在父项标题后带出子项名） */
const visibleMenuItems = computed<MenuItem[]>(() => {
  const s = state.value
  if (!s) return []
  const q = query.value.trim().toLowerCase()
  if (!s.searchable || !q) return s.items
  const matches = (it: MenuItem): boolean =>
    !it.divider &&
    ((it.label ?? '').toLowerCase().includes(q) ||
      (it.children ?? []).some(
        (c) => !c.divider && (c.label ?? '').toLowerCase().includes(q)
      ))
  const visible: MenuItem[] = []
  s.items.forEach((item, index) => {
    if (item.divider) {
      const prev = s.items[index - 1]
      const next = s.items[index + 1]
      if (prev && next && matches(prev) && matches(next)) visible.push(item)
      return
    }
    if (!matches(item)) return
    if ((item.label ?? '').toLowerCase().includes(q)) {
      visible.push(item)
      return
    }
    const child = (item.children ?? []).find(
      (c) => !c.divider && (c.label ?? '').toLowerCase().includes(q)
    )
    visible.push(child ? { ...item, label: `${item.label} · ${child.label}` } : item)
  })
  return visible
})

/** 内部 key（层级路径用 | 连接）→ 菜单项及路径，供 onSelect 回查 */
const lookup = new Map<string, { item: MenuItem; path: string[] }>()

function buildOptions(items: MenuItem[], parentPath: string[] = []): MenuOption[] {
  const out: MenuOption[] = []
  items.forEach((item, idx) => {
    if (item.divider) {
      out.push({ type: 'divider', key: `__divider__:${parentPath.join('|')}:${idx}` })
      return
    }
    const path = [...parentPath, item.key]
    const internalKey = path.join('|')
    lookup.set(internalKey, { item, path })
    const opt: MenuOption = {
      key: internalKey,
      label: item.label,
      disabled: item.disabled,
      __item: item
    }
    if (item.colors) {
      opt.__kind = 'colors'
    } else if (item.stars !== undefined) {
      opt.__kind = 'stars'
    } else if (item.children?.length) {
      opt.children = buildOptions(item.children, path)
    }
    out.push(opt)
  })
  return out
}

const options = computed<DropdownOption[]>(() => {
  lookup.clear()
  return buildOptions(visibleMenuItems.value) as unknown as DropdownOption[]
})

/** 搜索框占据菜单顶部 40px，下拉菜单相应下移 */
const menuY = computed(() => {
  const s = state.value
  if (!s) return 0
  return s.searchable ? s.y + 44 : s.y
})

function pickColor(item: MenuItem, dot: { key: string; hex: string }): void {
  const onPick = state.value?.onPick
  close()
  onPick?.(`color:${item.key}:${dot.key}`)
}

function pickStar(item: MenuItem, n: number): void {
  const onPick = state.value?.onPick
  close()
  onPick?.(`rate-${n}`)
}

function onSelect(key: string | number): void {
  const entry = lookup.get(String(key))
  if (!entry) return
  const { item, path } = entry
  // 容器型项（子菜单父项 / 色点行 / 星级行）不直接触发 onPick
  if (item.children?.length || item.colors || item.stars !== undefined) return
  const onPick = state.value?.onPick
  close()
  if (path.length > 1) {
    onPick?.(`sub:${path[path.length - 2]}:${item.key}`)
  } else {
    onPick?.(item.key)
  }
}

function renderLabel(option: DropdownOption): VNode {
  const opt = option as unknown as MenuOption
  const item = opt.__item
  if (!item) return h('span', String((option as { label?: unknown }).label ?? ''))

  if (opt.__kind === 'colors' && item.colors) {
    return h(
      'div',
      {
        class: 'flex items-center gap-2 py-0.5',
        onClick: (e: MouseEvent) => e.stopPropagation()
      },
      item.colors.map((dot) =>
        h(NButton, {
          circle: true,
          size: 'tiny',
          quaternary: true,
          'aria-label': dot.key,
          title: dot.key,
          style: {
            width: '14px',
            height: '14px',
            minWidth: '14px',
            backgroundColor: dot.hex,
            border: '1px solid rgba(0,0,0,.2)'
          },
          onClick: (e: MouseEvent) => {
            e.stopPropagation()
            pickColor(item, dot)
          }
        })
      )
    )
  }

  if (opt.__kind === 'stars') {
    return h(
      'div',
      {
        class: 'flex items-center gap-2 py-0.5',
        onClick: (e: MouseEvent) => e.stopPropagation()
      },
      [
        h('span', { class: 'text-xs' }, '评分'),
        h(NRate, {
          value: item.stars ?? 0,
          size: 'small',
          color: '#fbbf24',
          'onUpdate:value': (v: number) => pickStar(item, v)
        })
      ]
    )
  }

  return h(
    'span',
    { class: ['flex min-w-0 items-center gap-2', item.danger ? 'text-danger' : ''] },
    [
      item.icon
        ? h(AppIcon, {
            icon: item.icon,
            class: item.danger ? 'text-danger' : 'text-fg-secondary'
          })
        : null,
      h('span', { class: 'min-w-0 flex-1 truncate' }, item.label),
      item.shortcut
        ? h('span', { class: 'text-[11px] tabular-nums text-fg-muted' }, item.shortcut)
        : null,
      item.checked ? h(AppIcon, { icon: 'ic-check', class: 'text-brand-500' }) : null
    ]
  )
}

/** NDropdown 默认不输出 WAI-ARIA menu 语义，这里补 role=menu / menuitem（e2e 与读屏依赖） */
const menuNodeProps = (): HTMLAttributes & Record<string, string | number | undefined> => {
  // 长菜单限制在视口内滚动：取上下可用空间的较大侧（VFollower 会翻转贴合较大侧）
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const anchor = menuY.value
  const space = Math.max(vh - anchor - 8, anchor - 8)
  const maxHeight = Math.max(120, Math.min(480, space))
  return { role: 'menu', style: `max-height:${maxHeight}px` }
}
function dropdownNodeProps(option: DropdownOption): Record<string, string> {
  const opt = option as unknown as MenuOption
  if (opt.type === 'divider' || opt.type === 'group') return {}
  return { role: 'menuitem' }
}

function onClickOutside(e: MouseEvent): void {
  if (searchWrapRef.value && e.target instanceof Node && searchWrapRef.value.contains(e.target)) {
    return
  }
  close()
}

function onUpdateShow(value: boolean): void {
  if (!value) close()
}

/** Esc 在捕获阶段关闭并拦截，避免同一键把预览/网格浮层一起关掉 */
function onKeydown(e: KeyboardEvent): void {
  if (!state.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
  }
}

function onWindowBlur(): void {
  if (state.value) close()
}

function onWindowContextMenu(): void {
  // 已有菜单打开时，别处再右键 → 先关闭，目标元素随后会打开新菜单
  if (state.value) close()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('contextmenu', onWindowContextMenu, true)
  window.addEventListener('resize', onWindowBlur)
  window.addEventListener('blur', onWindowBlur)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('contextmenu', onWindowContextMenu, true)
  window.removeEventListener('resize', onWindowBlur)
  window.removeEventListener('blur', onWindowBlur)
})
</script>

<template>
  <Teleport to="body">
    <!-- 搜索框（Eagle 卡片右键菜单形态）：role="menu" + input[type=text]，e2e 依此定位 -->
    <div
      v-if="state?.searchable"
      ref="searchWrapRef"
      role="menu"
      class="fixed z-[1300] w-[220px] rounded-t-lg border border-line-default bg-surface-3 p-1.5 shadow-md"
      :style="{ left: `${state.x}px`, top: `${state.y}px` }"
      @mousedown.stop
      @contextmenu.prevent
    >
      <NInput
        ref="searchInputRef"
        v-model:value="query"
        size="small"
        placeholder="搜索..."
        @keydown.esc.prevent="close"
      />
    </div>

    <NDropdown
      trigger="manual"
      :show="state !== null"
      :x="state?.x ?? 0"
      :y="menuY"
      placement="bottom-start"
      :options="options"
      :render-label="renderLabel"
      :menu-props="menuNodeProps"
      :node-props="dropdownNodeProps"
      scrollable
      :keyboard="true"
      @select="onSelect"
      @clickoutside="onClickOutside"
      @update:show="onUpdateShow"
    />
  </Teleport>
</template>