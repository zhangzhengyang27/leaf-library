<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <div class="flex min-h-0 items-center justify-center">
    <!-- 视频：video:// 播放（容器可播性见 assetTypes 的实测清单） -->
    <video
      v-if="ctx.isVideo && ctx.canInlinePlay"
      :ref="
        (el) => {
          ctx.videoRef = el as never
        }
      "
      :key="ctx.photo.id"
      :src="ctx.mediaUrl"
      :class="ctx.grayscale ? 'grayscale' : ''"
      controls
      autoplay
      class="max-w-full max-h-full"
      @loadedmetadata="ctx.onVideoMeta"
      @timeupdate="ctx.onVideoTime"
    >
      <!-- 同目录 SRT/VTT（主进程只按 photoId 找兄弟文件）：blob: 喂给 <track>，
                 开关与语言选择交给 Chromium 原生 CC 菜单，不再自建一套 -->
      <track
        v-for="t in ctx.subtitleTracks"
        :key="t.src"
        kind="subtitles"
        :src="t.src"
        :label="t.label"
        :srclang="t.srclang"
        :default="t.default || undefined"
      />
    </video>
  </div>
  <!-- D-15：镜头条。有缓存直接显示；没有时手动触发检测（长视频会起多个 ffmpeg） -->
  <div v-if="ctx.isVideoInline" class="w-full max-w-2xl">
    <div v-if="ctx.videoShots.length" class="flex gap-1 overflow-x-auto pb-1">
      <button
        v-for="shot in ctx.videoShots"
        :key="shot.idx"
        class="group relative shrink-0 overflow-hidden rounded border border-white/15 hover:border-brand-400"
        :title="`镜头 ${shot.idx + 1} · ${ctx.formatVideoTime(shot.startMs / 1000)}`"
        @click="ctx.seekVideoToMs(shot.startMs)"
      >
        <img
          v-if="shot.thumbDataUrl"
          :src="shot.thumbDataUrl"
          :alt="`镜头 ${shot.idx + 1}`"
          class="h-12 w-20 object-cover"
        />
        <span
          v-else
          class="flex h-12 w-20 items-center justify-center bg-white/10 text-[10px] text-white/60"
          >{{ shot.idx + 1 }}</span
        >
        <span
          class="absolute bottom-0 left-0 right-0 bg-black/55 text-center text-[9px] text-white/90"
          >{{ ctx.formatVideoTime(shot.startMs / 1000) }}</span
        >
      </button>
    </div>
    <div v-else class="flex items-center gap-2 text-[11px] text-white/60">
      <button
        class="rounded bg-white/10 px-2 py-1 hover:bg-white/20 disabled:cursor-wait disabled:opacity-50"
        :disabled="ctx.videoShotsBusy"
        @click="ctx.detectVideoScenes"
      >
        {{ ctx.videoShotsBusy ? '识别镜头中…' : '识别镜头 / 关键帧' }}
      </button>
      <span v-if="ctx.videoShotsError" class="text-danger-300">{{ ctx.videoShotsError }}</span>
      <span v-else>按画面切换切分，可点缩略图跳转</span>
    </div>
  </div>
  <!-- M2：atMs 标注刻度条（有标注才出现；时长未知时不渲染，percent 恒 0 也不会画出假点）。
             hover 浮层用共用组件 AnnotationTickRail——原生 title 贴近边缘会被本容器 overflow-hidden 裁掉 -->
  <AnnotationTickRail
    v-if="ctx.isVideoInline && ctx.videoDurationSec > 0 && ctx.videoAtMsAnnotations.length"
    class="max-w-2xl"
    data-video-annotation-rail
    :annotations="ctx.videoAtMsAnnotations"
    :duration-sec="ctx.videoDurationSec"
    @seek="ctx.seekVideoToMs"
  />
  <!-- 六期：视频逐帧步进 / 倍速；M2 追加「时间点笔记」小键 -->
  <div v-if="ctx.isVideo && ctx.canInlinePlay" class="flex flex-wrap items-center gap-2 text-white">
    <button
      class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
      :title="`后退一帧（${ctx.frameStepLabel}）`"
      @click="ctx.stepFrame(-1)"
    >
      ⏮ 帧−
    </button>
    <button
      class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
      :title="`前进一帧（${ctx.frameStepLabel}）`"
      @click="ctx.stepFrame(1)"
    >
      帧+ ⏭
    </button>
    <button
      class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
      title="切换播放速度"
      @click="ctx.cyclePlaybackRate"
    >
      {{ ctx.playbackRateLabel }}
    </button>
    <!-- F-07：A/B 循环。起止都设好后，≤30 秒片段自动进入循环，长片段手动开 -->
    <button
      class="rounded px-2 py-1 text-xs"
      :class="ctx.videoLoopStart != null ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
      title="把当前时间设为循环起点 A"
      @click="ctx.setVideoLoopStart"
    >
      A{{ ctx.videoLoopStart != null ? ` ${ctx.formatVideoTime(ctx.videoLoopStart)}` : '' }}
    </button>
    <button
      class="rounded px-2 py-1 text-xs"
      :class="ctx.videoLoopEnd != null ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
      :disabled="ctx.videoLoopStart == null"
      title="把当前时间设为循环终点 B（先设 A）"
      @click="ctx.setVideoLoopEnd"
    >
      B{{ ctx.videoLoopEnd != null ? ` ${ctx.formatVideoTime(ctx.videoLoopEnd)}` : '' }}
    </button>
    <button
      v-if="ctx.videoAbSpan != null"
      class="rounded px-2 py-1 text-xs"
      :class="ctx.videoAbLoop ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
      :title="`A/B 循环：${ctx.formatVideoTime(ctx.videoLoopStart ?? 0)} – ${ctx.formatVideoTime(ctx.videoLoopEnd ?? 0)}`"
      @click="ctx.videoAbEnabled = !ctx.videoAbEnabled"
    >
      {{ ctx.videoAbLoop ? 'AB 循环中' : 'AB 循环' }}
    </button>
    <button
      v-if="ctx.videoLoopStart != null || ctx.videoLoopEnd != null"
      class="rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
      title="清除 A/B 循环"
      @click="ctx.clearVideoLoop"
    >
      AB×
    </button>
    <button
      class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
      :disabled="!(ctx.videoDurationSec > 0)"
      :title="ctx.videoDurationSec > 0 ? '在当前播放位置记一条笔记' : '时长未知，记不了时间点'"
      @click="ctx.openVideoNoteEditor"
    >
      <AppIcon icon="ic-toolbar-comment" :size="12" class="mr-1 inline-block align-[-2px]" />
      时间点笔记
    </button>
    <!-- 内联输入框：Enter 保存（带当前 currentTime）、Esc 取消 -->
    <input
      v-if="ctx.videoNoteOpen"
      :ref="
        (el) => {
          ctx.videoNoteInputRef = el as never
        }
      "
      v-model="ctx.videoNoteDraft"
      type="text"
      data-video-note-editor
      class="h-7 w-56 rounded bg-white/10 px-2 text-xs text-white placeholder-white/30 outline-none focus:bg-white/15"
      placeholder="这条时间点记什么？"
      @keydown.enter.prevent="ctx.commitVideoNote"
      @keydown.esc.stop.prevent="ctx.videoNoteOpen = false"
    />
  </div>
  <!-- 容器/编码 Chromium 播不了（avi/wmv/flv/mpeg/ts/裸 hevc 及 ProRes 等）：
             退化为封面 + 系统播放器入口，不再丢一个必坏的 <video> 空壳 -->
  <div v-else-if="ctx.isVideo" class="flex max-w-xl flex-col items-center text-center text-white">
    <img
      :src="`thumb://1024/${ctx.photo.id}`"
      class="max-h-[55vh] rounded-lg object-contain"
      alt=""
    />
    <PreviewFailureCard
      class="mt-3"
      title="视频无法在应用内播放"
      :reason="`.${ctx.fileExt} 容器或编码不受 Chromium 支持；已生成封面，可用系统播放器打开原片。`"
      :file-path="ctx.photo.filePath"
      :file-name="ctx.photo.fileName"
      :on-retry="ctx.retryFailedThumb"
      retry-label="重新抓取封面"
    />
  </div>
  <!-- 音频：波形条 + 播放/暂停（峰值与 BPM 入库时算好，这里按 id 取一次） -->
  <div v-else-if="ctx.isAudio" class="w-full max-w-lg">
    <AudioPlayer
      :ref="
        (el) => {
          ctx.audioPlayerRef = el as never
        }
      "
      :key="ctx.photo.id"
      :photo-id="ctx.photo.id"
      :src="ctx.mediaUrl"
      :file-path="ctx.photo.filePath"
      :duration-ms="ctx.photo.durationMs"
      :bpm="ctx.photo.bpm"
    />
    <!-- M2：音频时间点笔记（AudioPlayer 最小增补了 getTimeSec/seekToSec，播放链没动） -->
    <div class="mt-1 flex items-center gap-2 text-white">
      <button
        class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
        :disabled="!(ctx.audioDurationSec > 0)"
        :title="ctx.audioDurationSec > 0 ? '在当前播放位置记一条笔记' : '时长未知，记不了时间点'"
        @click="ctx.openAudioNoteEditor"
      >
        <AppIcon icon="ic-toolbar-comment" :size="12" class="mr-1 inline-block align-[-2px]" />
        时间点笔记
      </button>
      <input
        v-if="ctx.audioNoteOpen"
        :ref="
          (el) => {
            ctx.audioNoteInputRef = el as never
          }
        "
        v-model="ctx.audioNoteDraft"
        type="text"
        data-audio-note-editor
        class="h-7 min-w-0 flex-1 rounded bg-white/10 px-2 text-xs text-white placeholder-white/30 outline-none focus:bg-white/15"
        placeholder="这条时间点记什么？"
        @keydown.enter.prevent="ctx.commitAudioNote"
        @keydown.esc.stop.prevent="ctx.audioNoteOpen = false"
      />
    </div>
    <!-- 同一处共用刻度组件：hover 浮层近边缘收进 / 贴顶翻转，不再被裁 -->
    <AnnotationTickRail
      v-if="ctx.audioDurationSec > 0 && ctx.audioAtMsAnnotations.length"
      class="mt-1"
      data-audio-annotation-rail
      :annotations="ctx.audioAtMsAnnotations"
      :duration-sec="ctx.audioDurationSec"
      @seek="ctx.seekAudioToMs"
    />
  </div>
  <!-- 字体：FontFace 样张（rawfile:// 加载原文件） -->
  <div
    v-else-if="ctx.isFontAsset"
    class="w-full h-full overflow-y-auto bg-white/5 rounded-xl p-8 text-white"
  >
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <p class="text-sm text-gray-300">{{ ctx.fontRealName ?? ctx.photo.fileName }}</p>
      <span
        v-if="ctx.fontInstalled === true"
        class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300"
        >已安装</span
      >
      <span
        v-else-if="ctx.fontInstalled === false"
        class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300"
        >未安装</span
      >
      <button
        v-if="ctx.fontInstalled === false"
        type="button"
        class="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10"
        @click.stop="ctx.installFont"
      >
        安装字体
      </button>
    </div>
    <!-- F-06：可变字体轴（wght/wdth/opsz 等），滑杆实时改样张 -->
    <div v-if="ctx.fontAxes.length" class="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
      <label
        v-for="axis in ctx.fontAxes"
        :key="axis.tag"
        class="flex min-w-[180px] flex-1 items-center gap-2 text-[11px] text-gray-400"
      >
        <span class="w-16 shrink-0 truncate" :title="`${axis.name} (${axis.tag})`">
          {{ axis.name }}
        </span>
        <input
          v-model.number="ctx.fontAxisValues[axis.tag]"
          type="range"
          :min="axis.min"
          :max="axis.max"
          :step="(axis.max - axis.min) / 100"
          class="min-w-0 flex-1 accent-white"
        />
        <span class="w-10 shrink-0 text-right tabular-nums text-gray-300">
          {{ Math.round(ctx.fontAxisValues[axis.tag] ?? axis.default) }}
        </span>
      </label>
      <button
        type="button"
        class="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10"
        @click.stop="ctx.resetFontAxes"
      >
        重置轴
      </button>
    </div>
    <div class="mb-5 flex flex-wrap items-center gap-2 text-[11px]">
      <input
        v-model="ctx.fontSampleText"
        maxlength="120"
        class="h-7 min-w-[220px] flex-1 rounded border border-white/15 bg-black/20 px-2 text-gray-100 placeholder:text-gray-500 focus:border-white/35 focus:outline-none"
        placeholder="输入自定义预览文字"
      />
      <label class="flex items-center gap-1 text-gray-400">
        字号
        <input
          v-model.number="ctx.fontSampleSize"
          type="range"
          min="16"
          max="96"
          step="2"
          class="w-24 accent-white"
        />
        <span class="w-7 tabular-nums text-gray-300">{{ ctx.fontSampleSize }}</span>
      </label>
      <label class="flex items-center gap-1 text-gray-400">
        字重
        <select
          v-model.number="ctx.fontWeight"
          class="h-7 rounded border border-white/15 bg-black/20 px-1 text-gray-100 focus:outline-none"
        >
          <option v-for="w in ctx.FONT_WEIGHTS" :key="w" :value="w">{{ w }}</option>
        </select>
      </label>
      <button
        type="button"
        class="h-7 rounded bg-white/10 px-2 text-gray-300 hover:bg-white/20"
        @click="ctx.resetFontSample"
      >
        恢复默认
      </button>
    </div>
    <div class="mb-5 flex flex-wrap gap-1.5">
      <button
        v-for="preset in ctx.FONT_SAMPLE_PRESETS"
        :key="preset.label"
        type="button"
        class="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-gray-300 hover:border-white/30 hover:bg-white/10"
        @click="ctx.fontSampleText = preset.text"
      >
        {{ preset.label }}
      </button>
    </div>
    <p class="break-all leading-tight" :style="ctx.fontPreviewStyle">{{ ctx.fontSampleText }}</p>
    <p class="mt-6 break-all text-2xl" :style="ctx.fontSampleFullStyle">
      永远相信美好的事情即将发生
    </p>
    <p class="mt-6 break-all text-base" :style="ctx.fontSampleFullStyle">
      The quick brown fox jumps over the lazy dog. 0123456789
    </p>
    <!-- ⑤（Eagle 4.0 字体预览）：字形表——抽样字符逐个检测，缺字形标红 -->
    <button
      type="button"
      class="mt-6 rounded bg-white/10 px-3 py-1 text-xs text-gray-200 hover:bg-white/20"
      @click="ctx.toggleGlyphGrid"
    >
      {{ ctx.glyphGridOpen ? '收起字形表' : '字形表（查缺失字）' }}
    </button>
    <div v-if="ctx.glyphGridOpen" class="mt-3">
      <p class="mb-2 text-[11px] text-gray-400">
        {{
          ctx.glyphScanning
            ? '检测中…'
            : ctx.glyphScanError
              ? `字形检测失败：${ctx.glyphScanError}`
              : `ASCII + 常用汉字抽样 ${ctx.glyphChars.length} 字，缺字形 ${ctx.glyphMissingCount} 字标红`
        }}
      </p>
      <div class="grid max-h-72 grid-cols-[repeat(auto-fill,28px)] gap-0.5 overflow-y-auto">
        <span
          v-for="(ch, i) in ctx.glyphChars"
          :key="i"
          class="flex h-7 w-7 items-center justify-center rounded-sm text-[15px]"
          :class="ctx.glyphMissingSet.has(i) ? 'bg-red-500/25 text-red-300' : 'text-gray-200'"
          :style="ctx.fontSampleFullStyle"
          :title="`U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`"
          >{{ ch }}</span
        >
      </div>
    </div>
  </div>
  <!-- 书签（六期）：截图存档 + 标题 + 打开原链接 -->
  <div
    v-else-if="ctx.isBookmark"
    class="flex w-full max-w-3xl flex-col items-center gap-4 text-white"
  >
    <img
      v-if="ctx.photo.thumbStatus === 1"
      :src="`thumb://1024/${ctx.photo.id}`"
      :alt="ctx.photo.fileName"
      class="max-h-[46vh] rounded-lg shadow-2xl"
    />
    <p class="max-w-full truncate px-4 text-lg font-medium">{{ ctx.bookmarkTitle }}</p>
    <button
      class="max-w-full truncate rounded bg-white/10 px-4 py-1.5 text-sm text-blue-300 hover:bg-white/20"
      :title="ctx.photo.sourceUrl ?? ''"
      @click="ctx.openBookmarkUrl"
    >
      🔗 {{ ctx.photo.sourceUrl }}
    </button>
    <!-- C-04：离线阅读（收藏时抓的 DOM，脚本由 CSP 禁掉） -->
    <button
      class="rounded bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/20"
      :class="ctx.bookmarkOfflineOpen ? 'bg-brand-500/70' : ''"
      @click="ctx.bookmarkOfflineOpen = !ctx.bookmarkOfflineOpen"
    >
      {{ ctx.bookmarkOfflineOpen ? '收起离线阅读' : '离线阅读' }}
    </button>
    <iframe
      v-if="ctx.bookmarkOfflineOpen"
      :src="`bookmark://${ctx.photo.id}`"
      class="h-[52vh] w-full rounded-lg border border-white/15 bg-white"
      sandbox=""
      title="书签离线阅读"
    />
    <p v-if="ctx.photo.description" class="max-w-2xl text-sm text-gray-300">
      {{ ctx.photo.description }}
    </p>
  </div>
  <!-- F18：ZIP 内容浏览（Eagle 压缩包浏览；按需提取 ≤10MB 图片/文本项） -->
  <div v-else-if="ctx.isZip" class="flex h-full w-full max-w-4xl flex-col gap-2">
    <div class="flex items-center justify-between gap-3 text-sm">
      <div class="flex min-w-0 items-center gap-2">
        <button
          v-if="ctx.zipChain.length > 0"
          type="button"
          class="shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-300 hover:bg-white/10"
          title="返回上一层 ZIP"
          @click="ctx.goZipUp"
        >
          ← 返回
        </button>
        <span class="truncate text-gray-300">{{ ctx.zipBreadcrumb }}</span>
      </div>
      <span class="shrink-0 text-xs text-gray-400">
        ZIP · {{ ctx.zipEntries.length }} 项<span v-if="ctx.zipEntries.length > 500"
          >（仅列出前 500）</span
        >
      </span>
    </div>
    <div class="flex min-h-0 flex-1 gap-2">
      <div class="min-h-0 w-72 shrink-0 overflow-y-auto rounded-lg bg-black/30 p-1">
        <button
          v-for="e in ctx.zipEntries.slice(0, 500)"
          :key="e.name"
          type="button"
          class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors"
          :class="
            ctx.zipSelected === e.name
              ? 'bg-white/15 text-white'
              : 'text-gray-300 hover:bg-white/10'
          "
          @click="ctx.onZipEntry(e)"
        >
          <span class="shrink-0">{{
            e.isDir ? '📁' : e.encrypted ? '🔒' : /\.zip$/i.test(e.name) ? '📦' : '📄'
          }}</span>
          <span class="min-w-0 flex-1 truncate">{{ e.name }}</span>
          <span
            v-if="e.encrypted"
            class="shrink-0 rounded bg-amber-500/20 px-1 text-[10px] text-amber-300"
            >加密</span
          >
          <span class="shrink-0 text-[10px] text-gray-500">{{ ctx.fmtZipSize(e.size) }}</span>
        </button>
      </div>
      <div class="flex min-h-0 flex-1 items-center justify-center rounded-lg bg-black/40 p-3">
        <img
          v-if="ctx.zipPreview && ctx.zipPreview.mime.startsWith('image/')"
          :src="ctx.zipPreview.dataUrl"
          class="max-h-full max-w-full rounded"
          alt="zip entry"
        />
        <pre
          v-else-if="ctx.zipPreview"
          class="max-h-full w-full overflow-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-relaxed text-gray-100"
          >{{ ctx.zipPreview.text }}</pre>
        <p v-else-if="ctx.zipMsg" class="text-xs text-gray-400">{{ ctx.zipMsg }}</p>
        <p v-else class="text-xs text-gray-500">选择左侧文件预览（图片/文本，≤10MB）</p>
      </div>
    </div>
  </div>
  <!-- F-03：Office 文档轻量可视预览（docx/xlsx/pptx/odt/ods/odp/rtf/epub） -->
  <div v-else-if="ctx.isOfficeAsset" class="flex h-full w-full items-stretch justify-center">
    <OfficeDocPreview v-if="ctx.photo" :photo="ctx.photo" />
  </div>
  <!-- F4：文本 / Markdown / HTML 预览（Eagle 文本素材预览） -->
  <div v-else-if="ctx.isTextAsset" class="flex h-full w-full max-w-4xl flex-col gap-2">
    <div class="flex items-center justify-between text-sm">
      <span class="truncate text-gray-300">{{ ctx.photo.fileName }}</span>
      <span class="shrink-0 text-xs text-gray-400">{{ ctx.fileExt.toUpperCase() }}</span>
    </div>
    <!-- HTML：禁脚本的沙箱 iframe（用户本地文件，仍不加 same-origin） -->
    <iframe
      v-if="ctx.isHtmlDoc && ctx.textContent"
      sandbox=""
      :srcdoc="ctx.htmlPreviewContent"
      class="min-h-0 flex-1 rounded-lg border-0 bg-white"
      title="HTML 预览"
    />
    <!-- eslint-disable vue/no-v-html -- Markdown 经 utils/markdownPreview 清洗，代码高亮经 codePreview 转义 -->
    <div
      v-else-if="ctx.isMarkdown && ctx.textContent"
      class="leaf-md min-h-0 flex-1 overflow-y-auto rounded-lg border border-line-subtle bg-surface-1 p-6 text-[14px] leading-relaxed text-fg-primary"
      v-html="ctx.renderedMarkdown"
    />
    <pre
      v-else-if="ctx.textContent !== null"
      class="leaf-code min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line-subtle bg-surface-1 p-5 font-mono text-[13px] leading-relaxed text-fg-primary"
      v-html="ctx.renderedCode.html"
    />
    <!-- eslint-enable vue/no-v-html -->
    <div v-else-if="ctx.textTooLarge" class="flex justify-center">
      <PreviewFailureCard
        title="文件过大，无法内嵌预览"
        reason="文本超过 1MB；可用系统应用打开，或复制路径后交给编辑器。"
        :file-path="ctx.photo.filePath"
        :file-name="ctx.photo.fileName"
      />
    </div>
    <div v-else class="flex justify-center">
      <PreviewFailureCard
        title="文本读取失败"
        reason="文件可能损坏、没有读取权限，或编码不受支持。"
        :file-path="ctx.photo.filePath"
        :file-name="ctx.photo.fileName"
      />
    </div>
  </div>
  <!-- 阶段 5.1：格式预览插件（按扩展名注册的渲染器，沙箱 iframe） -->
  <div
    v-else-if="ctx.formatPlugin && ctx.textPreview"
    class="flex h-full w-full max-w-4xl flex-col rounded-xl bg-white/5 p-4 text-white"
  >
    <div class="mb-2 flex items-center justify-between text-sm">
      <span class="truncate text-gray-300">{{ ctx.textPreview.fileName }}</span>
      <span class="shrink-0 text-xs text-gray-400">
        {{ ctx.textPreview.ext }} · {{ ctx.formatPlugin.name }}
      </span>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto rounded-lg bg-white/10 p-1">
      <PluginSandbox :plugin="ctx.formatPlugin" :payload="ctx.textPreview" :height="320" />
    </div>
  </div>
  <!-- 兜底文件 -->
  <div v-else-if="ctx.isGenericFile" class="flex w-full max-w-xl justify-center">
    <PreviewFailureCard
      title="该类型暂不支持预览"
      :reason="`.${ctx.fileExt} 没有内置渲染器；可用系统应用打开，或安装对应格式预览插件。`"
      :file-path="ctx.photo.filePath"
      :file-name="ctx.photo.fileName"
    />
  </div>
  <!-- 阶段 4.3：PDF/AI 多页预览（pdfjs 渲染 + 翻页） -->
  <div v-else-if="ctx.isPdf" class="flex min-h-0 w-full flex-1 flex-col items-center gap-3">
    <div class="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
      <canvas
        v-show="!ctx.pdfLoading && !ctx.pdfError"
        :ref="
          (el) => {
            ctx.pdfCanvas = el as never
          }
        "
        class="max-h-full max-w-full rounded-lg shadow-2xl"
      />
      <div
        v-if="ctx.pdfNeedPassword"
        class="w-full max-w-sm rounded-lg bg-black/70 p-4 text-center text-white"
      >
        <p class="text-sm font-medium">此 PDF 已加密</p>
        <p class="mt-1 text-[11px] text-white/60">输入打开密码后继续预览，密码不会保存。</p>
        <input
          v-model="ctx.pdfPassword"
          type="password"
          autocomplete="off"
          class="mt-3 h-8 w-full rounded-md border border-white/15 bg-white/10 px-2 text-sm text-white focus:border-white/40 focus:outline-none"
          placeholder="PDF 密码"
          @keyup.enter="ctx.submitPdfPassword"
        />
        <p v-if="ctx.pdfPasswordError" class="mt-1 text-[11px] text-red-300">
          {{ ctx.pdfPasswordError }}
        </p>
        <button
          class="mt-3 rounded bg-white/15 px-3 py-1 text-xs hover:bg-white/25 disabled:opacity-40"
          :disabled="!ctx.pdfPassword"
          @click="ctx.submitPdfPassword"
        >
          解锁预览
        </button>
      </div>
      <div v-else-if="ctx.pdfLoading" class="text-sm text-gray-300">正在加载 PDF…</div>
      <PreviewFailureCard
        v-else-if="ctx.pdfError"
        title="PDF 打开失败"
        :reason="ctx.pdfError"
        :file-path="ctx.photo.filePath"
        :file-name="ctx.photo.fileName"
        :on-retry="ctx.openPdf"
        retry-label="重新加载 PDF"
      />
    </div>
    <div
      v-if="ctx.pdfPageCount > 0 && !ctx.pdfError"
      class="flex flex-wrap items-center gap-2 text-white"
    >
      <input
        v-model="ctx.pdfQuery"
        type="search"
        placeholder="搜索 PDF 文本…"
        class="h-7 w-48 rounded border border-white/15 bg-white/10 px-2 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
        @keyup.enter="ctx.searchPdf"
      />
      <button
        class="rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
        @click="ctx.searchPdf"
      >
        搜索
      </button>
      <template v-if="ctx.pdfMatches.length > 0">
        <button
          class="rounded bg-white/10 px-1.5 py-1 text-xs hover:bg-white/20"
          title="上一处"
          @click="ctx.gotoPdfMatch(-1)"
        >
          ↑
        </button>
        <span class="text-[11px] tabular-nums text-white/70">
          {{ ctx.pdfMatchIndex + 1 }} / {{ ctx.pdfMatches.length }}
        </span>
        <button
          class="rounded bg-white/10 px-1.5 py-1 text-xs hover:bg-white/20"
          title="下一处"
          @click="ctx.gotoPdfMatch(1)"
        >
          ↓
        </button>
      </template>
      <span v-else-if="ctx.pdfSearched && ctx.pdfQuery.trim()" class="text-[11px] text-white/50">
        无匹配
      </span>
      <button
        class="ml-auto rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
        @click="ctx.pdfShowText = !ctx.pdfShowText"
      >
        {{ ctx.pdfShowText ? '隐藏文本' : '显示文本' }}
      </button>
    </div>
    <div
      v-if="ctx.pdfShowText && !ctx.pdfError"
      class="max-h-32 w-full overflow-auto rounded-lg bg-black/40 p-2 text-left"
    >
      <pre
        class="select-text whitespace-pre-wrap break-words font-sans text-[11px] leading-relaxed text-white/80"
        >{{ ctx.pdfPageText || '当前页没有可提取文本' }}</pre>
    </div>
    <div v-if="ctx.pdfPageCount > 0 && !ctx.pdfError" class="flex items-center gap-4 text-white">
      <button
        class="rounded bg-white/10 px-3 py-1 text-xs transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
        :disabled="ctx.pdfPage <= 1"
        @click="ctx.gotoPdfPage(-1)"
      >
        ‹ 上一页
      </button>
      <span class="text-sm tabular-nums"> {{ ctx.pdfPage }} / {{ ctx.pdfPageCount }} </span>
      <button
        class="rounded bg-white/10 px-3 py-1 text-xs transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
        :disabled="ctx.pdfPage >= ctx.pdfPageCount"
        @click="ctx.gotoPdfPage(1)"
      >
        下一页 ›
      </button>
    </div>
  </div>
  <PhotoPreviewImageView v-else :ctx="ctx" />
</template>

<script setup lang="ts">
import AnnotationTickRail from './AnnotationTickRail.vue'
import AppIcon from '@components/AppIcon.vue'
import PreviewFailureCard from './PreviewFailureCard.vue'
import AudioPlayer from './AudioPlayer.vue'
import OfficeDocPreview from './OfficeDocPreview.vue'
import PluginSandbox from '@components/plugins/PluginSandbox.vue'
import PhotoPreviewImageView from './PhotoPreviewImageView.vue'
import type { PhotoPreviewCtx } from './usePhotoPreview'

defineProps<{ ctx: PhotoPreviewCtx }>()
</script>
