<script setup lang="ts">
import AssetActionsPanel from '@components/AssetActionsPanel.vue'
</script>

<template>
  <div class="app-scroll h-full min-h-0 overflow-y-auto bg-surface-0 p-5">
    <section class="max-w-2xl rounded-lg border border-line-subtle bg-surface-2 p-5">
      <h3 class="text-sm font-medium text-fg-primary">动作宏</h3>
      <p class="mt-2 text-xs leading-6 text-fg-secondary">
        把重命名、打标签、评分、转 WebP、移入文件夹与 AI
        处理串成有序步骤，对素材库当前选中的素材一键执行；定义保存在本机。
      </p>
      <div class="mt-4">
        <AssetActionsPanel />
      </div>
    </section>
  </div>
</template>
