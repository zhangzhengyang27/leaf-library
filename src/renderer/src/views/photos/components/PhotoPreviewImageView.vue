<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <div
    :ref="
      (el) => {
        ctx.stageEl = el as never
      }
    "
    class="preview-stage relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
    @click.self="ctx.emit('close')"
    @wheel.prevent="ctx.onStageWheel"
  >
    <img
      :ref="
        (el) => {
          ctx.stageImgRef = el as never
        }
      "
      :src="ctx.previewSrc"
      :alt="ctx.photo.fileName"
      :class="[
        ctx.grayscale ? 'grayscale' : '',
        ctx.naturalKnown ? '' : 'max-w-full max-h-full object-contain',
        ctx.canPan ? (ctx.panning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
      ]"
      :style="ctx.imgStyle"
      draggable="false"
      class="select-none"
      @load="ctx.onImgLoad"
      @error="ctx.handleImageError"
      @dblclick="ctx.toggleActualSize"
      @mousedown="ctx.onPanStart"
    />
    <!-- F-16：预览失败诊断（盖住占位图，给原因与自救入口） -->
    <div
      v-if="ctx.imgFailed"
      class="absolute inset-0 flex items-center justify-center bg-black/55 p-6"
      @click.stop
    >
      <PreviewFailureCard
        :reason="ctx.previewFailureReason"
        :file-path="ctx.photo.filePath"
        :file-name="ctx.photo.fileName"
        :on-retry="ctx.retryFailedThumb"
        retry-label="重新生成缩略图"
      />
    </div>
    <!-- F-13：A/B 对比层。并排看构图差异，叠加看位移/配色，透明度可调 -->
    <div
      v-if="ctx.compareOn && ctx.comparePhoto"
      class="absolute inset-0 z-30 flex flex-col bg-black"
      @click.stop
    >
      <div
        class="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 text-xs text-white/80"
      >
        <span class="font-medium text-white/90">A/B 对比</span>
        <NButton
          class="rounded px-1.5 py-0.5 hover:bg-white/15"
          title="上一张"
          @click="ctx.cycleCompare(-1)"
        >
          ‹
        </NButton>
        <span class="max-w-[38vw] truncate" :title="ctx.comparePhoto.fileName">
          B：{{ ctx.comparePhoto.fileName }}
        </span>
        <NButton
          class="rounded px-1.5 py-0.5 hover:bg-white/15"
          title="下一张"
          @click="ctx.cycleCompare(1)"
        >
          ›
        </NButton>
        <NButton
          class="rounded px-2 py-0.5 hover:bg-white/15"
          :class="ctx.compareMode === 'split' ? 'bg-white/15' : ''"
          @click="ctx.compareMode = 'split'"
        >
          并排
        </NButton>
        <NButton
          class="rounded px-2 py-0.5 hover:bg-white/15"
          :class="ctx.compareMode === 'overlay' ? 'bg-white/15' : ''"
          @click="ctx.compareMode = 'overlay'"
        >
          叠加
        </NButton>
        <label v-if="ctx.compareMode === 'overlay'" class="flex items-center gap-2">
          透明度
          <NSlider
            v-model:value="ctx.compareOpacity"
            v-slider-aria="'对比透明度'"
            :min="0.05"
            :max="0.95"
            :step="0.05"
            class="w-24"
          />
          <span class="w-8 tabular-nums text-white/60"
            >{{ Math.round(ctx.compareOpacity * 100) }}%</span
          >
        </label>
        <NButton
          class="ml-auto rounded px-2 py-0.5 hover:bg-white/15"
          @click="ctx.compareOn = false"
        >
          关闭
        </NButton>
      </div>

      <div v-if="ctx.compareMode === 'split'" class="flex min-h-0 flex-1">
        <div
          class="relative flex min-w-0 flex-1 items-center justify-center border-r border-white/10 p-2"
        >
          <img
            :src="ctx.previewSrc"
            :alt="ctx.photo.fileName"
            class="max-h-full max-w-full object-contain"
            draggable="false"
          />
          <span
            class="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80"
          >
            A · {{ ctx.photo.fileName }}
          </span>
        </div>
        <div class="relative flex min-w-0 flex-1 items-center justify-center p-2">
          <img
            :src="ctx.compareUrl(ctx.comparePhoto)"
            :alt="ctx.comparePhoto.fileName"
            class="max-h-full max-w-full object-contain"
            draggable="false"
          />
          <span
            class="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80"
          >
            B · {{ ctx.comparePhoto.fileName }}
          </span>
        </div>
      </div>

      <div v-else class="relative min-h-0 flex-1">
        <img
          :src="ctx.previewSrc"
          :alt="ctx.photo.fileName"
          class="absolute inset-0 m-auto max-h-full max-w-full object-contain"
          draggable="false"
        />
        <img
          :src="ctx.compareUrl(ctx.comparePhoto)"
          :alt="ctx.comparePhoto.fileName"
          class="absolute inset-0 m-auto max-h-full max-w-full object-contain"
          :style="{ opacity: ctx.compareOpacity }"
          draggable="false"
        />
        <span
          class="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80"
        >
          A + B 叠加 · 拖动滑杆调整 B 的透明度
        </span>
      </div>
    </div>
    <!-- M1 标注 overlay：只在图片态、标注模式开着、自然尺寸已知时挂载。
               不设 z-index（DOM 序在缩放 HUD 之前），滚轮缩放经 stage 的 wheel 照常生效 -->
    <PhotoAnnotationOverlay
      v-if="ctx.annotationMode && ctx.naturalKnown && ctx.isRasterImage"
      :ref="
        (el) => {
          ctx.annotationOverlayRef = el as never
        }
      "
      :photo-id="ctx.photo.id"
      :nat="ctx.nat"
      :annotations="ctx.annotations"
      :img-el="ctx.stageImgRef"
      :display-scale="ctx.displayScale"
      :pan-x="ctx.pan.x"
      :pan-y="ctx.pan.y"
      :stage-w="ctx.stageSize.w"
      :stage-h="ctx.stageSize.h"
      @refresh="ctx.loadAnnotations"
    />
    <!-- F-15：超大图先降采样，给明确入口再加载原图 -->
    <div
      v-if="ctx.oversizeImage && !ctx.fullResRequested && !ctx.briefMode"
      class="absolute right-3 top-3 z-10 flex items-center gap-2 rounded-lg bg-black/65 px-2.5 py-1.5 text-[11px] text-white/85 backdrop-blur-sm"
      @click.stop
    >
      <span>大图已降采样（{{ ctx.photo.width }}×{{ ctx.photo.height }}）</span>
      <NButton
        class="rounded bg-white/15 px-1.5 py-0.5 hover:bg-white/25"
        title="全分辨率解码可能占用较多内存"
        @click="ctx.fullResRequested = true"
      >
        加载原图
      </NButton>
    </div>
    <!-- 缩放 HUD（简报模式下随 UI 一起隐藏）：Eagle 同款图标键，百分比保留可读 -->
    <div
      v-if="!ctx.briefMode && ctx.naturalKnown"
      class="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg bg-black/55 px-1 py-1 text-xs text-white/85 backdrop-blur-sm transition-opacity duration-300"
      :class="ctx.chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
      @mouseenter="ctx.pinChrome(true)"
      @mouseleave="ctx.pinChrome(false)"
    >
      <NButton class="pv-hud" title="缩小（-）" @click="ctx.zoomBy(-1)">
        <AppIcon icon="ic-toolbar-zoom-out" :size="13" />
      </NButton>
      <NButton
        class="min-w-[46px] rounded px-1 py-0.5 text-center tabular-nums hover:bg-white/15"
        title="点击回到适应窗口"
        @click="ctx.zoomToFit"
      >
        {{ Math.round(ctx.displayScale * 100) }}%
      </NButton>
      <NButton class="pv-hud" title="放大（+）" @click="ctx.zoomBy(1)">
        <AppIcon icon="ic-toolbar-zoom-in" :size="13" />
      </NButton>
      <span class="mx-1 h-4 w-px bg-white/20"></span>
      <NButton
        class="pv-hud"
        :class="{ 'bg-white/15': ctx.isActualSize }"
        title="实际像素（1）"
        @click="ctx.zoomToActualSize"
      >
        <AppIcon icon="ic-toolbar-zoom-actual" :size="13" />
      </NButton>
      <NButton
        class="pv-hud"
        :class="{ 'bg-white/15': ctx.isFit }"
        title="适应窗口（0）"
        @click="ctx.zoomToFit"
      >
        <AppIcon icon="ic-toolbar-zoom-fit" :size="13" />
      </NButton>
      <span class="mx-1 h-4 w-px bg-white/20"></span>
      <!-- M1 标注模式切换键：模式开着时 cursor-crosshair + 左键框选（平移让路），滚轮缩放不受影响 -->
      <NButton
        class="pv-hud"
        :class="{ 'bg-white/15': ctx.annotationMode }"
        :title="ctx.annotationMode ? '退出标注模式（Esc）' : '标注：拖拽圈注'"
        @click="ctx.annotationMode = !ctx.annotationMode"
      >
        <AppIcon icon="ic-toolbar-comment" :size="13" />
      </NButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { NButton, NSlider } from 'naive-ui'
import { vSliderAria } from '@composables/naiveA11y'
import PreviewFailureCard from './PreviewFailureCard.vue'
import PhotoAnnotationOverlay from './PhotoAnnotationOverlay.vue'
import AppIcon from '@components/AppIcon.vue'
import type { PhotoPreviewCtx } from './usePhotoPreview'

defineProps<{ ctx: PhotoPreviewCtx }>()
</script>
