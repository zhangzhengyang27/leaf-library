<template>
  <div class="p-5 space-y-4">
    <!-- F5：本次扫描参数徽标 + 重新设置入口 -->
    <div
      v-if="scanLabel"
      class="flex items-center gap-3 rounded-md border border-line-subtle bg-surface-1 px-3 py-2 text-xs"
    >
      <span class="text-fg-secondary">扫描范围：{{ scanLabel }}</span>
      <NButton
        class="text-brand-600 underline-offset-2 hover:underline"
        @click="$emit('open-scan-settings')"
      >
        更改…
      </NButton>
    </div>

    <!-- 加载状态：G-09 统一骨架 -->
    <LoadingSkeleton v-if="loading" variant="list" :count="6" />

    <!-- 空状态：G-09 统一 EmptyState -->
    <EmptyState
      v-else-if="groups.length === 0"
      :emoji="ignoredCount > 0 ? '♻️' : '✨'"
      :title="ignoredCount > 0 ? `已忽略 ${ignoredCount} 组` : '没有发现相似/重复图片'"
      :description="
        ignoredCount > 0 ? '忽略规则会跨扫描保留' : `感知哈希距离 ≤ ${threshold} 的图片会被归为一组`
      "
      :secondary-label="ignoredCount > 0 ? '恢复忽略并重新扫描' : ''"
      @secondary="$emit('restore-ignored')"
    />

    <!-- 分组列表 -->
    <div v-else class="space-y-4">
      <!-- B-14：忽略规则 / 导出报告 / 整批按推荐处理 -->
      <div class="flex flex-wrap items-center justify-end gap-2">
        <span v-if="ignoredCount > 0" class="text-xs text-fg-muted">
          已忽略 {{ ignoredCount }} 组
        </span>
        <NButton
          v-if="ignoredCount > 0"
          class="rounded-md border border-line-subtle bg-surface-1 px-3 py-1.5 text-xs text-fg-secondary transition-colors hover:border-brand-400 hover:text-brand-600"
          @click="$emit('restore-ignored')"
        >
          恢复忽略
        </NButton>
        <NButton
          class="rounded-md border border-line-subtle bg-surface-1 px-3 py-1.5 text-xs text-fg-secondary transition-colors hover:border-brand-400 hover:text-brand-600"
          @click="$emit('export-report', 'csv')"
        >
          导出 CSV
        </NButton>
        <NButton
          class="rounded-md border border-line-subtle bg-surface-1 px-3 py-1.5 text-xs text-fg-secondary transition-colors hover:border-brand-400 hover:text-brand-600"
          @click="$emit('export-report', 'json')"
        >
          导出 JSON
        </NButton>
        <NButton
          class="rounded-md border border-line-subtle bg-surface-1 px-3 py-1.5 text-xs text-fg-secondary transition-colors hover:border-brand-400 hover:text-brand-600"
          @click="$emit('remove-all-others')"
        >
          全部按推荐处理（{{ groups.length }} 组）
        </NButton>
      </div>
      <div
        v-for="(group, gi) in groups"
        :key="gi"
        class="rounded-xl border border-line-subtle bg-surface-1 overflow-hidden"
      >
        <div class="flex items-center gap-3 px-4 py-2.5 bg-surface-2 border-b border-line-subtle">
          <span class="text-sm font-semibold text-fg-primary">
            第 {{ gi + 1 }} 组 · {{ group.photos.length }} 张相似
          </span>
          <span class="text-xs text-fg-muted">
            {{
              scanLabel?.startsWith('相同文件')
                ? 'MD5 完全相同'
                : `pHash 汉明距离 ≤ ${threshold}（已做四朝向归一）`
            }}
            · 推荐保留分辨率/大小最大的一张
          </span>
          <div class="flex-1" />
          <NButton
            class="px-3 py-1.5 rounded-md border border-line-subtle text-fg-secondary text-xs font-medium hover:border-brand-400 hover:text-brand-600 transition-colors"
            @click="$emit('ignore-group', group)"
          >
            忽略此组
          </NButton>
          <NButton
            class="px-3 py-1.5 rounded-md bg-red-50 text-red-600 text-xs font-medium hover:bg-red-100 transition-colors"
            @click="$emit('remove-others', group)"
          >
            移除其余 {{ group.photos.length - 1 }} 张
          </NButton>
        </div>

        <div class="flex gap-3 p-4 overflow-x-auto">
          <div v-for="photo in group.photos" :key="photo.id" class="relative shrink-0 w-36">
            <div
              class="aspect-square rounded-lg overflow-hidden bg-surface-2 cursor-pointer"
              @click="$emit('preview-photo', photo)"
            >
              <img
                :src="`thumb://256/${photo.id}`"
                :alt="photo.fileName"
                class="w-full h-full object-cover"
                loading="lazy"
                @error="handleImageError"
              />
            </div>
            <div
              v-if="photo.id === group.keepId"
              class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-green-500 text-white text-[10px] font-medium"
            >
              保留
            </div>
            <p class="mt-1 text-xs text-fg-secondary truncate" :title="photo.fileName">
              {{ photo.fileName }}
            </p>
            <p class="text-[10px] text-fg-muted">{{ formatSize(photo.fileSize) }}</p>
            <NButton
              v-if="photo.id !== group.keepId"
              class="mt-1 w-full rounded border border-line-subtle px-1 py-0.5 text-[10px] text-fg-muted transition-colors hover:border-brand-400 hover:text-brand-600"
              @click="$emit('set-keep', group, photo.id)"
            >
              设为保留
            </NButton>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui'
import type { Photo } from '../../../types/photo'
import EmptyState from '@components/states/EmptyState.vue'
import LoadingSkeleton from '@components/states/LoadingSkeleton.vue'

export interface DuplicateGroup {
  photos: Photo[]
  /** 推荐保留的一张（分辨率 × 文件大小最优） */
  keepId: string
}

defineProps<{
  groups: DuplicateGroup[]
  loading: boolean
  threshold: number
  /** F5：本次扫描参数标签（如「相似图片 · 全部素材」） */
  scanLabel?: string
  /** B-14：本次扫描中被忽略规则过滤掉的组数 */
  ignoredCount: number
}>()

defineEmits<{
  'remove-others': [group: DuplicateGroup]
  'remove-all-others': []
  'set-keep': [group: DuplicateGroup, photoId: string]
  'preview-photo': [photo: Photo]
  /** F5：重新打开扫描设置 */
  'open-scan-settings': []
  /** B-14：忽略当前组 / 恢复全部忽略 / 导出报告 */
  'ignore-group': [group: DuplicateGroup]
  'restore-ignored': []
  'export-report': [format: 'csv' | 'json']
}>()

const handleImageError = (event: Event): void => {
  const img = event.target as HTMLImageElement
  img.src =
    'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="200" height="200"%3E%3Crect fill="%23ddd" width="200" height="200"/%3E%3C/svg%3E'
}

const formatSize = (bytes: number): string => {
  if (!bytes) return ''
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
}
</script>
