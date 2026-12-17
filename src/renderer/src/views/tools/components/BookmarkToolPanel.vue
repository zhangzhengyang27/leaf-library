<script setup lang="ts">
import { ref } from 'vue'
import UButton from '@components/ui/UButton.vue'
import BookmarkModal from '../../photos/components/BookmarkModal.vue'

const bookmarkOpen = ref(false)

function onSaved(): void {
  bookmarkOpen.value = false
  window.dispatchEvent(new CustomEvent('leaf:refresh-photos'))
}
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <section class="mx-auto max-w-3xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">网页书签收藏</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        输入网址后 Leaf
        会在隔离会话中加载页面并截取封面，保存为可搜索的书签素材；也支持一次粘贴多行网址批量收藏。首次抓取前会明确提示联网行为。
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UButton size="sm" variant="primary" @click="bookmarkOpen = true"> 新建书签… </UButton>
        <span class="text-[11px] text-fg-muted">支持单条收藏与批量导入网址</span>
      </div>
    </section>

    <BookmarkModal v-if="bookmarkOpen" @close="bookmarkOpen = false" @saved="onSaved" />
  </div>
</template>
