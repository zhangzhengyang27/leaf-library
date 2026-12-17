<script setup lang="ts">
import { DEV_SCRIPT_GROUPS } from '../devScripts'
</script>

<template>
  <div class="app-scroll h-full overflow-y-auto p-5">
    <div class="mx-auto max-w-4xl space-y-4">
      <section class="rounded-lg border border-line-subtle bg-surface-2 p-4">
        <h3 class="text-sm font-medium text-fg-primary">开发者工具与脚本</h3>
        <p class="mt-2 text-xs leading-6 text-fg-secondary">
          仓库 <code>scripts/</code> 下的校验、夹具、发布与诊断脚本速查。完整参数、输出与使用场景见
          <code>docs/TOOLS.md</code>；视觉与交互验收请结合 <code>pnpm test:e2e</code> 与真机截图。
        </p>
      </section>

      <section
        v-for="group in DEV_SCRIPT_GROUPS"
        :key="group.id"
        class="rounded-lg border border-line-subtle bg-surface-2 p-4"
      >
        <div class="flex flex-wrap items-baseline gap-x-2">
          <h3 class="text-xs font-medium text-fg-primary">{{ group.label }}</h3>
          <p class="text-[11px] text-fg-muted">{{ group.hint }}</p>
        </div>
        <ul class="mt-3 divide-y divide-line-subtle">
          <li
            v-for="item in group.scripts"
            :key="item.name"
            class="flex flex-col gap-1 py-2 first:pt-0 last:pb-0 md:flex-row md:items-start md:gap-4"
          >
            <div class="min-w-0 md:w-56 md:shrink-0">
              <code class="text-[11px] font-medium text-fg-primary">{{ item.name }}</code>
              <p class="mt-0.5 break-all text-[10px] text-fg-muted">{{ item.command }}</p>
            </div>
            <p class="min-w-0 flex-1 text-[11px] leading-5 text-fg-secondary">
              {{ item.description }}
            </p>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
