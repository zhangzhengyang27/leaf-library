<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <!-- 工具栏（简报模式下隐藏）：Eagle 预览是「看图」的，不是第二个工具栏——
           全部收成 32px 图标键，只留 关闭/翻页/评分/收藏/幻灯片/更多，
           破坏性与低频动作（移除、找相似、设为壁纸、文件级动作）收进 ⋯ -->
  <div
    v-if="!ctx.briefMode"
    class="flex shrink-0 items-center gap-1.5 pb-2 text-white transition-opacity duration-300"
    :class="ctx.chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
    @mouseenter="ctx.pinChrome(true)"
    @mouseleave="ctx.pinChrome(false)"
  >
    <button class="pv-icon" title="关闭（Esc）" @click="ctx.emit('close')">
      <AppIcon icon="ic-toolbar-close" :size="15" />
    </button>
    <button
      class="pv-icon"
      title="上一张（←）"
      :disabled="!ctx.hasPrevious"
      @click="ctx.handlePrevious"
    >
      <AppIcon icon="ic-toolbar-prev" :size="15" />
    </button>
    <button class="pv-icon" title="下一张（→）" :disabled="!ctx.hasNext" @click="ctx.handleNext">
      <AppIcon icon="ic-toolbar-next" :size="15" />
    </button>
    <div class="ml-1.5 flex min-w-0 items-baseline gap-2">
      <span class="truncate text-sm text-white/90" :title="ctx.photo.fileName">
        {{ ctx.photo.fileName }}
      </span>
      <span v-if="ctx.currentIndex >= 0" class="shrink-0 text-xs tabular-nums text-white/40">
        {{ ctx.currentIndex + 1 }}/{{ ctx.props.photos.length }}
      </span>
    </div>
    <!-- 快捷键只在开框时浮一次，不常驻占位 -->
    <span
      class="pv-hint pointer-events-none ml-3 hidden shrink-0 text-xs text-white/35 md:inline"
      >{{ ctx.shortcutHint }}</span
    >

    <div class="ml-auto flex shrink-0 items-center gap-1.5">
      <div class="flex items-center gap-0.5 pr-1" title="评分">
        <button
          v-for="star in 5"
          :key="star"
          class="px-0.5 text-[15px] leading-none transition-colors"
          :class="
            star <= (ctx.hoverRating ?? ctx.photo.rating) ? 'text-amber-400' : 'text-white/25'
          "
          :aria-label="`评 ${star} 星`"
          @click="ctx.emit('set-rating', ctx.photo.id, star === ctx.photo.rating ? 0 : star)"
          @mouseenter="ctx.hoverRating = star"
          @mouseleave="ctx.hoverRating = null"
        >
          ★
        </button>
      </div>
      <button
        class="pv-icon"
        :class="ctx.photo.isFavorite ? 'is-fav' : ''"
        :title="ctx.photo.isFavorite ? '取消收藏' : '收藏'"
        @click="ctx.emit('toggle-favorite', ctx.photo.id)"
      >
        <AppIcon
          :icon="ctx.photo.isFavorite ? 'ic-favorite-remove' : 'ic-favorite-add'"
          :size="15"
        />
      </button>
      <!-- F-12：自定义缩略图 / 恢复默认（仅图片与视频） -->
      <button
        v-if="ctx.photo.kind === 'image'"
        class="pv-icon"
        :class="ctx.externalOpen ? 'is-on' : ''"
        title="AI 编辑（抠图 / 放大 / 擦除，外部工具）"
        @click="ctx.toggleExternalEditors"
      >
        <AppIcon icon="ic-ai" :size="15" />
      </button>
      <button
        v-if="ctx.photo.kind === 'image' || ctx.photo.kind === 'video'"
        class="pv-icon"
        title="选择图片作为自定义缩略图"
        @click="ctx.chooseCustomThumbnail"
      >
        <AppIcon icon="ic_photo" :size="15" />
      </button>
      <button
        v-if="ctx.photo.kind === 'image' || ctx.photo.kind === 'video'"
        class="pv-icon"
        title="恢复原图缩略图"
        @click="ctx.clearCustomThumbnail"
      >
        <AppIcon icon="ic_refresh" :size="15" />
      </button>
      <button
        v-if="ctx.isRasterImage"
        class="pv-icon"
        title="裁切封面…（非破坏，可恢复）"
        @click="ctx.cropOpen = true"
      >
        <AppIcon icon="ic_photo" :size="15" />
      </button>
      <button
        class="pv-icon"
        :class="ctx.slideshow ? 'is-on' : ''"
        :disabled="ctx.props.photos.length <= 1"
        :title="
          ctx.slideshow
            ? '停止幻灯片（空格）'
            : `幻灯片播放（每 ${ctx.slideInterval / 1000} 秒切换）`
        "
        @click="ctx.toggleSlideshow"
      >
        <AppIcon :icon="ctx.slideshow ? 'ic-status-pause' : 'ic-toolbar-play'" :size="15" />
      </button>
      <button
        class="pv-icon"
        title="幻灯片设置（间隔 / 循环 / 配乐 / 全屏）"
        @click="ctx.openSlideshowMenu"
      >
        <AppIcon icon="ic_cog" :size="15" />
      </button>
      <button
        v-if="ctx.isRasterImage && ctx.props.photos.length > 1"
        class="pv-icon text-[10px] font-semibold tracking-tight"
        :class="ctx.compareOn ? 'is-on' : ''"
        title="A/B 对比（并排 / 叠加）"
        @click="ctx.toggleCompare"
      >
        A/B
      </button>
      <button
        class="pv-icon"
        title="找相似 / 设为壁纸 / 重命名 / 导出 / 移除"
        @click="ctx.openMoreMenu"
      >
        <AppIcon icon="ic-more-actions" :size="15" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppIcon from '@components/AppIcon.vue'
import type { PhotoPreviewCtx } from './usePhotoPreview'

defineProps<{ ctx: PhotoPreviewCtx }>()
</script>
