<template>
  <div
    v-if="photo"
    ref="previewRoot"
    class="photo-preview fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-5"
    @click.self="$emit('close')"
    @mousemove="onPreviewMouseMove"
  >
    <audio
      v-if="slideshow && slideshowMusicUrl"
      :src="slideshowMusicUrl"
      loop
      autoplay
      class="hidden"
    />
    <input
      ref="slideshowMusicInput"
      type="file"
      accept="audio/*"
      class="hidden"
      @change="onSlideshowMusicPicked"
    />
    <div class="max-w-7xl w-full h-full flex flex-col">
      <!-- 工具栏（简报模式下隐藏）：Eagle 预览是「看图」的，不是第二个工具栏——
           全部收成 32px 图标键，只留 关闭/翻页/评分/收藏/幻灯片/更多，
           破坏性与低频动作（移除、找相似、设为壁纸、文件级动作）收进 ⋯ -->
      <div
        v-if="!briefMode"
        class="flex shrink-0 items-center gap-1.5 pb-2 text-white transition-opacity duration-300"
        :class="chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
        @mouseenter="pinChrome(true)"
        @mouseleave="pinChrome(false)"
      >
        <button class="pv-icon" title="关闭（Esc）" @click="$emit('close')">
          <AppIcon icon="ic-toolbar-close" :size="15" />
        </button>
        <button
          class="pv-icon"
          title="上一张（←）"
          :disabled="!hasPrevious"
          @click="handlePrevious"
        >
          <AppIcon icon="ic-toolbar-prev" :size="15" />
        </button>
        <button class="pv-icon" title="下一张（→）" :disabled="!hasNext" @click="handleNext">
          <AppIcon icon="ic-toolbar-next" :size="15" />
        </button>
        <div class="ml-1.5 flex min-w-0 items-baseline gap-2">
          <span class="truncate text-sm text-white/90" :title="photo.fileName">
            {{ photo.fileName }}
          </span>
          <span v-if="currentIndex >= 0" class="shrink-0 text-xs tabular-nums text-white/40">
            {{ currentIndex + 1 }}/{{ props.photos.length }}
          </span>
        </div>
        <!-- 快捷键只在开框时浮一次，不常驻占位 -->
        <span
          class="pv-hint pointer-events-none ml-3 hidden shrink-0 text-xs text-white/35 md:inline"
          >{{ shortcutHint }}</span
        >

        <div class="ml-auto flex shrink-0 items-center gap-1.5">
          <div class="flex items-center gap-0.5 pr-1" title="评分">
            <button
              v-for="star in 5"
              :key="star"
              class="px-0.5 text-[15px] leading-none transition-colors"
              :class="star <= (hoverRating ?? photo.rating) ? 'text-amber-400' : 'text-white/25'"
              :aria-label="`评 ${star} 星`"
              @click="$emit('set-rating', photo.id, star === photo.rating ? 0 : star)"
              @mouseenter="hoverRating = star"
              @mouseleave="hoverRating = null"
            >
              ★
            </button>
          </div>
          <button
            class="pv-icon"
            :class="photo.isFavorite ? 'is-fav' : ''"
            :title="photo.isFavorite ? '取消收藏' : '收藏'"
            @click="$emit('toggle-favorite', photo.id)"
          >
            <AppIcon
              :icon="photo.isFavorite ? 'ic-favorite-remove' : 'ic-favorite-add'"
              :size="15"
            />
          </button>
          <!-- F-12：自定义缩略图 / 恢复默认（仅图片与视频） -->
          <button
            v-if="photo.kind === 'image'"
            class="pv-icon"
            :class="externalOpen ? 'is-on' : ''"
            title="AI 编辑（抠图 / 放大 / 擦除，外部工具）"
            @click="toggleExternalEditors"
          >
            <AppIcon icon="ic-ai" :size="15" />
          </button>
          <button
            v-if="photo.kind === 'image' || photo.kind === 'video'"
            class="pv-icon"
            title="选择图片作为自定义缩略图"
            @click="chooseCustomThumbnail"
          >
            <AppIcon icon="ic_photo" :size="15" />
          </button>
          <button
            v-if="photo.kind === 'image' || photo.kind === 'video'"
            class="pv-icon"
            title="恢复原图缩略图"
            @click="clearCustomThumbnail"
          >
            <AppIcon icon="ic_refresh" :size="15" />
          </button>
          <button
            v-if="isRasterImage"
            class="pv-icon"
            title="裁切封面…（非破坏，可恢复）"
            @click="cropOpen = true"
          >
            <AppIcon icon="ic_photo" :size="15" />
          </button>
          <button
            class="pv-icon"
            :class="slideshow ? 'is-on' : ''"
            :disabled="props.photos.length <= 1"
            :title="
              slideshow ? '停止幻灯片（空格）' : `幻灯片播放（每 ${slideInterval / 1000} 秒切换）`
            "
            @click="toggleSlideshow"
          >
            <AppIcon :icon="slideshow ? 'ic-status-pause' : 'ic-toolbar-play'" :size="15" />
          </button>
          <button
            class="pv-icon"
            title="幻灯片设置（间隔 / 循环 / 配乐 / 全屏）"
            @click="openSlideshowMenu"
          >
            <AppIcon icon="ic_cog" :size="15" />
          </button>
          <button
            v-if="isRasterImage && props.photos.length > 1"
            class="pv-icon text-[10px] font-semibold tracking-tight"
            :class="compareOn ? 'is-on' : ''"
            title="A/B 对比（并排 / 叠加）"
            @click="toggleCompare"
          >
            A/B
          </button>
          <button
            class="pv-icon"
            title="找相似 / 设为壁纸 / 重命名 / 导出 / 移除"
            @click="openMoreMenu"
          >
            <AppIcon icon="ic-more-actions" :size="15" />
          </button>
        </div>
      </div>

      <!-- E-22：外部 AI 编辑器入口；工具没装只提示，不假装成功 -->
      <div
        v-if="externalOpen"
        class="absolute right-5 top-16 z-30 w-72 rounded-lg border border-white/15 bg-neutral-900/95 p-3 text-left shadow-xl"
      >
        <div class="mb-2 flex items-center justify-between">
          <span class="text-xs font-medium text-white">AI 编辑（外部工具）</span>
          <button class="text-[11px] text-gray-400 hover:text-white" @click="externalOpen = false">
            关闭
          </button>
        </div>
        <p class="mb-2 text-[11px] leading-4 text-gray-400">
          产物作为新素材入库并打「AI编辑」标签，原图保留。
        </p>
        <button
          v-for="ed in externalEditors"
          :key="ed.id"
          type="button"
          class="mb-1.5 w-full rounded border border-white/10 px-2 py-1.5 text-left text-[11px] text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="!ed.available || externalBusy"
          :title="ed.hint"
          @click="runExternal(ed.id)"
        >
          <span class="font-medium">{{ ed.name }}</span>
          <span v-if="!ed.available" class="ml-1 text-amber-400">未安装</span>
          <span v-else-if="externalBusyId === ed.id" class="ml-1 text-sky-400">处理中…</span>
        </button>
        <p v-if="externalMsg" class="mt-1 text-[11px] leading-4 text-amber-300">
          {{ externalMsg }}
        </p>
      </div>

      <!-- 图片显示区域 -->
      <div class="flex-1 flex flex-col items-center justify-center overflow-hidden gap-2">
        <div class="flex min-h-0 items-center justify-center">
          <!-- 视频：video:// 播放（容器可播性见 assetTypes 的实测清单） -->
          <video
            v-if="isVideo && canInlinePlay"
            ref="videoRef"
            :key="photo.id"
            :src="mediaUrl"
            :class="grayscale ? 'grayscale' : ''"
            controls
            autoplay
            class="max-w-full max-h-full"
            @loadedmetadata="onVideoMeta"
            @timeupdate="onVideoTime"
          >
            <!-- 同目录 SRT/VTT（主进程只按 photoId 找兄弟文件）：blob: 喂给 <track>，
                 开关与语言选择交给 Chromium 原生 CC 菜单，不再自建一套 -->
            <track
              v-for="t in subtitleTracks"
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
        <div v-if="isVideoInline" class="w-full max-w-2xl">
          <div v-if="videoShots.length" class="flex gap-1 overflow-x-auto pb-1">
            <button
              v-for="shot in videoShots"
              :key="shot.idx"
              class="group relative shrink-0 overflow-hidden rounded border border-white/15 hover:border-brand-400"
              :title="`镜头 ${shot.idx + 1} · ${formatVideoTime(shot.startMs / 1000)}`"
              @click="seekVideoToMs(shot.startMs)"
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
                >{{ formatVideoTime(shot.startMs / 1000) }}</span
              >
            </button>
          </div>
          <div v-else class="flex items-center gap-2 text-[11px] text-white/60">
            <button
              class="rounded bg-white/10 px-2 py-1 hover:bg-white/20 disabled:cursor-wait disabled:opacity-50"
              :disabled="videoShotsBusy"
              @click="detectVideoScenes"
            >
              {{ videoShotsBusy ? '识别镜头中…' : '识别镜头 / 关键帧' }}
            </button>
            <span v-if="videoShotsError" class="text-danger-300">{{ videoShotsError }}</span>
            <span v-else>按画面切换切分，可点缩略图跳转</span>
          </div>
        </div>
        <!-- M2：atMs 标注刻度条（有标注才出现；时长未知时不渲染，percent 恒 0 也不会画出假点）。
             hover 浮层用共用组件 AnnotationTickRail——原生 title 贴近边缘会被本容器 overflow-hidden 裁掉 -->
        <AnnotationTickRail
          v-if="isVideoInline && videoDurationSec > 0 && videoAtMsAnnotations.length"
          class="max-w-2xl"
          data-video-annotation-rail
          :annotations="videoAtMsAnnotations"
          :duration-sec="videoDurationSec"
          @seek="seekVideoToMs"
        />
        <!-- 六期：视频逐帧步进 / 倍速；M2 追加「时间点笔记」小键 -->
        <div v-if="isVideo && canInlinePlay" class="flex flex-wrap items-center gap-2 text-white">
          <button
            class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
            :title="`后退一帧（${frameStepLabel}）`"
            @click="stepFrame(-1)"
          >
            ⏮ 帧−
          </button>
          <button
            class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
            :title="`前进一帧（${frameStepLabel}）`"
            @click="stepFrame(1)"
          >
            帧+ ⏭
          </button>
          <button
            class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20"
            title="切换播放速度"
            @click="cyclePlaybackRate"
          >
            {{ playbackRateLabel }}
          </button>
          <!-- F-07：A/B 循环。起止都设好后，≤30 秒片段自动进入循环，长片段手动开 -->
          <button
            class="rounded px-2 py-1 text-xs"
            :class="videoLoopStart != null ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
            title="把当前时间设为循环起点 A"
            @click="setVideoLoopStart"
          >
            A{{ videoLoopStart != null ? ` ${formatVideoTime(videoLoopStart)}` : '' }}
          </button>
          <button
            class="rounded px-2 py-1 text-xs"
            :class="videoLoopEnd != null ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
            :disabled="videoLoopStart == null"
            title="把当前时间设为循环终点 B（先设 A）"
            @click="setVideoLoopEnd"
          >
            B{{ videoLoopEnd != null ? ` ${formatVideoTime(videoLoopEnd)}` : '' }}
          </button>
          <button
            v-if="videoAbSpan != null"
            class="rounded px-2 py-1 text-xs"
            :class="videoAbLoop ? 'bg-brand-500/80' : 'bg-white/10 hover:bg-white/20'"
            :title="`A/B 循环：${formatVideoTime(videoLoopStart ?? 0)} – ${formatVideoTime(videoLoopEnd ?? 0)}`"
            @click="videoAbEnabled = !videoAbEnabled"
          >
            {{ videoAbLoop ? 'AB 循环中' : 'AB 循环' }}
          </button>
          <button
            v-if="videoLoopStart != null || videoLoopEnd != null"
            class="rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
            title="清除 A/B 循环"
            @click="clearVideoLoop"
          >
            AB×
          </button>
          <button
            class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            :disabled="!(videoDurationSec > 0)"
            :title="videoDurationSec > 0 ? '在当前播放位置记一条笔记' : '时长未知，记不了时间点'"
            @click="openVideoNoteEditor"
          >
            <AppIcon icon="ic-toolbar-comment" :size="12" class="mr-1 inline-block align-[-2px]" />
            时间点笔记
          </button>
          <!-- 内联输入框：Enter 保存（带当前 currentTime）、Esc 取消 -->
          <input
            v-if="videoNoteOpen"
            ref="videoNoteInputRef"
            v-model="videoNoteDraft"
            type="text"
            data-video-note-editor
            class="h-7 w-56 rounded bg-white/10 px-2 text-xs text-white placeholder-white/30 outline-none focus:bg-white/15"
            placeholder="这条时间点记什么？"
            @keydown.enter.prevent="commitVideoNote"
            @keydown.esc.stop.prevent="videoNoteOpen = false"
          />
        </div>
        <!-- 容器/编码 Chromium 播不了（avi/wmv/flv/mpeg/ts/裸 hevc 及 ProRes 等）：
             退化为封面 + 系统播放器入口，不再丢一个必坏的 <video> 空壳 -->
        <div v-else-if="isVideo" class="flex max-w-xl flex-col items-center text-center text-white">
          <img
            :src="`thumb://1024/${photo.id}`"
            class="max-h-[55vh] rounded-lg object-contain"
            alt=""
          />
          <PreviewFailureCard
            class="mt-3"
            title="视频无法在应用内播放"
            :reason="`.${fileExt} 容器或编码不受 Chromium 支持；已生成封面，可用系统播放器打开原片。`"
            :file-path="photo.filePath"
            :file-name="photo.fileName"
            :on-retry="retryFailedThumb"
            retry-label="重新抓取封面"
          />
        </div>
        <!-- 音频：波形条 + 播放/暂停（峰值与 BPM 入库时算好，这里按 id 取一次） -->
        <div v-else-if="isAudio" class="w-full max-w-lg">
          <AudioPlayer
            ref="audioPlayerRef"
            :key="photo.id"
            :photo-id="photo.id"
            :src="mediaUrl"
            :file-path="photo.filePath"
            :duration-ms="photo.durationMs"
            :bpm="photo.bpm"
          />
          <!-- M2：音频时间点笔记（AudioPlayer 最小增补了 getTimeSec/seekToSec，播放链没动） -->
          <div class="mt-1 flex items-center gap-2 text-white">
            <button
              class="rounded bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!(audioDurationSec > 0)"
              :title="audioDurationSec > 0 ? '在当前播放位置记一条笔记' : '时长未知，记不了时间点'"
              @click="openAudioNoteEditor"
            >
              <AppIcon
                icon="ic-toolbar-comment"
                :size="12"
                class="mr-1 inline-block align-[-2px]"
              />
              时间点笔记
            </button>
            <input
              v-if="audioNoteOpen"
              ref="audioNoteInputRef"
              v-model="audioNoteDraft"
              type="text"
              data-audio-note-editor
              class="h-7 min-w-0 flex-1 rounded bg-white/10 px-2 text-xs text-white placeholder-white/30 outline-none focus:bg-white/15"
              placeholder="这条时间点记什么？"
              @keydown.enter.prevent="commitAudioNote"
              @keydown.esc.stop.prevent="audioNoteOpen = false"
            />
          </div>
          <!-- 同一处共用刻度组件：hover 浮层近边缘收进 / 贴顶翻转，不再被裁 -->
          <AnnotationTickRail
            v-if="audioDurationSec > 0 && audioAtMsAnnotations.length"
            class="mt-1"
            data-audio-annotation-rail
            :annotations="audioAtMsAnnotations"
            :duration-sec="audioDurationSec"
            @seek="seekAudioToMs"
          />
        </div>
        <!-- 字体：FontFace 样张（rawfile:// 加载原文件） -->
        <div
          v-else-if="isFontAsset"
          class="w-full h-full overflow-y-auto bg-white/5 rounded-xl p-8 text-white"
        >
          <div class="mb-4 flex flex-wrap items-center gap-2">
            <p class="text-sm text-gray-300">{{ fontRealName ?? photo.fileName }}</p>
            <span
              v-if="fontInstalled === true"
              class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300"
              >已安装</span
            >
            <span
              v-else-if="fontInstalled === false"
              class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300"
              >未安装</span
            >
            <button
              v-if="fontInstalled === false"
              type="button"
              class="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10"
              @click.stop="installFont"
            >
              安装字体
            </button>
          </div>
          <!-- F-06：可变字体轴（wght/wdth/opsz 等），滑杆实时改样张 -->
          <div v-if="fontAxes.length" class="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <label
              v-for="axis in fontAxes"
              :key="axis.tag"
              class="flex min-w-[180px] flex-1 items-center gap-2 text-[11px] text-gray-400"
            >
              <span class="w-16 shrink-0 truncate" :title="`${axis.name} (${axis.tag})`">
                {{ axis.name }}
              </span>
              <input
                v-model.number="fontAxisValues[axis.tag]"
                type="range"
                :min="axis.min"
                :max="axis.max"
                :step="(axis.max - axis.min) / 100"
                class="min-w-0 flex-1 accent-white"
              />
              <span class="w-10 shrink-0 text-right tabular-nums text-gray-300">
                {{ Math.round(fontAxisValues[axis.tag] ?? axis.default) }}
              </span>
            </label>
            <button
              type="button"
              class="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10"
              @click.stop="resetFontAxes"
            >
              重置轴
            </button>
          </div>
          <div class="mb-5 flex flex-wrap items-center gap-2 text-[11px]">
            <input
              v-model="fontSampleText"
              maxlength="120"
              class="h-7 min-w-[220px] flex-1 rounded border border-white/15 bg-black/20 px-2 text-gray-100 placeholder:text-gray-500 focus:border-white/35 focus:outline-none"
              placeholder="输入自定义预览文字"
            />
            <label class="flex items-center gap-1 text-gray-400">
              字号
              <input
                v-model.number="fontSampleSize"
                type="range"
                min="16"
                max="96"
                step="2"
                class="w-24 accent-white"
              />
              <span class="w-7 tabular-nums text-gray-300">{{ fontSampleSize }}</span>
            </label>
            <label class="flex items-center gap-1 text-gray-400">
              字重
              <select
                v-model.number="fontWeight"
                class="h-7 rounded border border-white/15 bg-black/20 px-1 text-gray-100 focus:outline-none"
              >
                <option v-for="w in FONT_WEIGHTS" :key="w" :value="w">{{ w }}</option>
              </select>
            </label>
            <button
              type="button"
              class="h-7 rounded bg-white/10 px-2 text-gray-300 hover:bg-white/20"
              @click="resetFontSample"
            >
              恢复默认
            </button>
          </div>
          <div class="mb-5 flex flex-wrap gap-1.5">
            <button
              v-for="preset in FONT_SAMPLE_PRESETS"
              :key="preset.label"
              type="button"
              class="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-gray-300 hover:border-white/30 hover:bg-white/10"
              @click="fontSampleText = preset.text"
            >
              {{ preset.label }}
            </button>
          </div>
          <p class="break-all leading-tight" :style="fontPreviewStyle">{{ fontSampleText }}</p>
          <p class="mt-6 break-all text-2xl" :style="fontSampleFullStyle">
            永远相信美好的事情即将发生
          </p>
          <p class="mt-6 break-all text-base" :style="fontSampleFullStyle">
            The quick brown fox jumps over the lazy dog. 0123456789
          </p>
          <!-- ⑤（Eagle 4.0 字体预览）：字形表——抽样字符逐个检测，缺字形标红 -->
          <button
            type="button"
            class="mt-6 rounded bg-white/10 px-3 py-1 text-xs text-gray-200 hover:bg-white/20"
            @click="toggleGlyphGrid"
          >
            {{ glyphGridOpen ? '收起字形表' : '字形表（查缺失字）' }}
          </button>
          <div v-if="glyphGridOpen" class="mt-3">
            <p class="mb-2 text-[11px] text-gray-400">
              {{
                glyphScanning
                  ? '检测中…'
                  : glyphScanError
                    ? `字形检测失败：${glyphScanError}`
                    : `ASCII + 常用汉字抽样 ${glyphChars.length} 字，缺字形 ${glyphMissingCount} 字标红`
              }}
            </p>
            <div class="grid max-h-72 grid-cols-[repeat(auto-fill,28px)] gap-0.5 overflow-y-auto">
              <span
                v-for="(ch, i) in glyphChars"
                :key="i"
                class="flex h-7 w-7 items-center justify-center rounded-sm text-[15px]"
                :class="glyphMissingSet.has(i) ? 'bg-red-500/25 text-red-300' : 'text-gray-200'"
                :style="fontSampleFullStyle"
                :title="`U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`"
                >{{ ch }}</span
              >
            </div>
          </div>
        </div>
        <!-- 书签（六期）：截图存档 + 标题 + 打开原链接 -->
        <div
          v-else-if="isBookmark"
          class="flex w-full max-w-3xl flex-col items-center gap-4 text-white"
        >
          <img
            v-if="photo.thumbStatus === 1"
            :src="`thumb://1024/${photo.id}`"
            :alt="photo.fileName"
            class="max-h-[46vh] rounded-lg shadow-2xl"
          />
          <p class="max-w-full truncate px-4 text-lg font-medium">{{ bookmarkTitle }}</p>
          <button
            class="max-w-full truncate rounded bg-white/10 px-4 py-1.5 text-sm text-blue-300 hover:bg-white/20"
            :title="photo.sourceUrl ?? ''"
            @click="openBookmarkUrl"
          >
            🔗 {{ photo.sourceUrl }}
          </button>
          <!-- C-04：离线阅读（收藏时抓的 DOM，脚本由 CSP 禁掉） -->
          <button
            class="rounded bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/20"
            :class="bookmarkOfflineOpen ? 'bg-brand-500/70' : ''"
            @click="bookmarkOfflineOpen = !bookmarkOfflineOpen"
          >
            {{ bookmarkOfflineOpen ? '收起离线阅读' : '离线阅读' }}
          </button>
          <iframe
            v-if="bookmarkOfflineOpen"
            :src="`bookmark://${photo.id}`"
            class="h-[52vh] w-full rounded-lg border border-white/15 bg-white"
            sandbox=""
            title="书签离线阅读"
          />
          <p v-if="photo.description" class="max-w-2xl text-sm text-gray-300">
            {{ photo.description }}
          </p>
        </div>
        <!-- F18：ZIP 内容浏览（Eagle 压缩包浏览；按需提取 ≤10MB 图片/文本项） -->
        <div v-else-if="isZip" class="flex h-full w-full max-w-4xl flex-col gap-2">
          <div class="flex items-center justify-between gap-3 text-sm">
            <div class="flex min-w-0 items-center gap-2">
              <button
                v-if="zipChain.length > 0"
                type="button"
                class="shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-300 hover:bg-white/10"
                title="返回上一层 ZIP"
                @click="goZipUp"
              >
                ← 返回
              </button>
              <span class="truncate text-gray-300">{{ zipBreadcrumb }}</span>
            </div>
            <span class="shrink-0 text-xs text-gray-400">
              ZIP · {{ zipEntries.length }} 项<span v-if="zipEntries.length > 500"
                >（仅列出前 500）</span
              >
            </span>
          </div>
          <div class="flex min-h-0 flex-1 gap-2">
            <div class="min-h-0 w-72 shrink-0 overflow-y-auto rounded-lg bg-black/30 p-1">
              <button
                v-for="e in zipEntries.slice(0, 500)"
                :key="e.name"
                type="button"
                class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors"
                :class="
                  zipSelected === e.name
                    ? 'bg-white/15 text-white'
                    : 'text-gray-300 hover:bg-white/10'
                "
                @click="onZipEntry(e)"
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
                <span class="shrink-0 text-[10px] text-gray-500">{{ fmtZipSize(e.size) }}</span>
              </button>
            </div>
            <div class="flex min-h-0 flex-1 items-center justify-center rounded-lg bg-black/40 p-3">
              <img
                v-if="zipPreview && zipPreview.mime.startsWith('image/')"
                :src="zipPreview.dataUrl"
                class="max-h-full max-w-full rounded"
                alt="zip entry"
              />
              <pre
                v-else-if="zipPreview"
                class="max-h-full w-full overflow-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-relaxed text-gray-100"
                >{{ zipPreview.text }}</pre>
              <p v-else-if="zipMsg" class="text-xs text-gray-400">{{ zipMsg }}</p>
              <p v-else class="text-xs text-gray-500">选择左侧文件预览（图片/文本，≤10MB）</p>
            </div>
          </div>
        </div>
        <!-- F-03：Office 文档轻量可视预览（docx/xlsx/pptx/odt/ods/odp/rtf/epub） -->
        <div v-else-if="isOfficeAsset" class="flex h-full w-full items-stretch justify-center">
          <OfficeDocPreview v-if="photo" :photo="photo" />
        </div>
        <!-- F4：文本 / Markdown / HTML 预览（Eagle 文本素材预览） -->
        <div v-else-if="isTextAsset" class="flex h-full w-full max-w-4xl flex-col gap-2">
          <div class="flex items-center justify-between text-sm">
            <span class="truncate text-gray-300">{{ photo.fileName }}</span>
            <span class="shrink-0 text-xs text-gray-400">{{ fileExt.toUpperCase() }}</span>
          </div>
          <!-- HTML：禁脚本的沙箱 iframe（用户本地文件，仍不加 same-origin） -->
          <iframe
            v-if="isHtmlDoc && textContent"
            sandbox=""
            :srcdoc="htmlPreviewContent"
            class="min-h-0 flex-1 rounded-lg border-0 bg-white"
            title="HTML 预览"
          />
          <!-- eslint-disable vue/no-v-html -- Markdown 经 utils/markdownPreview 清洗，代码高亮经 codePreview 转义 -->
          <div
            v-else-if="isMarkdown && textContent"
            class="leaf-md min-h-0 flex-1 overflow-y-auto rounded-lg border border-line-subtle bg-surface-1 p-6 text-[14px] leading-relaxed text-fg-primary"
            v-html="renderedMarkdown"
          />
          <pre
            v-else-if="textContent !== null"
            class="leaf-code min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line-subtle bg-surface-1 p-5 font-mono text-[13px] leading-relaxed text-fg-primary"
            v-html="renderedCode.html"
          />
          <!-- eslint-enable vue/no-v-html -->
          <div v-else-if="textTooLarge" class="flex justify-center">
            <PreviewFailureCard
              title="文件过大，无法内嵌预览"
              reason="文本超过 1MB；可用系统应用打开，或复制路径后交给编辑器。"
              :file-path="photo.filePath"
              :file-name="photo.fileName"
            />
          </div>
          <div v-else class="flex justify-center">
            <PreviewFailureCard
              title="文本读取失败"
              reason="文件可能损坏、没有读取权限，或编码不受支持。"
              :file-path="photo.filePath"
              :file-name="photo.fileName"
            />
          </div>
        </div>
        <!-- 阶段 5.1：格式预览插件（按扩展名注册的渲染器，沙箱 iframe） -->
        <div
          v-else-if="formatPlugin && textPreview"
          class="flex h-full w-full max-w-4xl flex-col rounded-xl bg-white/5 p-4 text-white"
        >
          <div class="mb-2 flex items-center justify-between text-sm">
            <span class="truncate text-gray-300">{{ textPreview.fileName }}</span>
            <span class="shrink-0 text-xs text-gray-400">
              {{ textPreview.ext }} · {{ formatPlugin.name }}
            </span>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto rounded-lg bg-white/10 p-1">
            <PluginSandbox :plugin="formatPlugin" :payload="textPreview" :height="320" />
          </div>
        </div>
        <!-- 兜底文件 -->
        <div v-else-if="isGenericFile" class="flex w-full max-w-xl justify-center">
          <PreviewFailureCard
            title="该类型暂不支持预览"
            :reason="`.${fileExt} 没有内置渲染器；可用系统应用打开，或安装对应格式预览插件。`"
            :file-path="photo.filePath"
            :file-name="photo.fileName"
          />
        </div>
        <!-- 阶段 4.3：PDF/AI 多页预览（pdfjs 渲染 + 翻页） -->
        <div v-else-if="isPdf" class="flex min-h-0 w-full flex-1 flex-col items-center gap-3">
          <div class="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
            <canvas
              v-show="!pdfLoading && !pdfError"
              ref="pdfCanvas"
              class="max-h-full max-w-full rounded-lg shadow-2xl"
            />
            <div
              v-if="pdfNeedPassword"
              class="w-full max-w-sm rounded-lg bg-black/70 p-4 text-center text-white"
            >
              <p class="text-sm font-medium">此 PDF 已加密</p>
              <p class="mt-1 text-[11px] text-white/60">输入打开密码后继续预览，密码不会保存。</p>
              <input
                v-model="pdfPassword"
                type="password"
                autocomplete="off"
                class="mt-3 h-8 w-full rounded-md border border-white/15 bg-white/10 px-2 text-sm text-white focus:border-white/40 focus:outline-none"
                placeholder="PDF 密码"
                @keyup.enter="submitPdfPassword"
              />
              <p v-if="pdfPasswordError" class="mt-1 text-[11px] text-red-300">
                {{ pdfPasswordError }}
              </p>
              <button
                class="mt-3 rounded bg-white/15 px-3 py-1 text-xs hover:bg-white/25 disabled:opacity-40"
                :disabled="!pdfPassword"
                @click="submitPdfPassword"
              >
                解锁预览
              </button>
            </div>
            <div v-else-if="pdfLoading" class="text-sm text-gray-300">正在加载 PDF…</div>
            <PreviewFailureCard
              v-else-if="pdfError"
              title="PDF 打开失败"
              :reason="pdfError"
              :file-path="photo.filePath"
              :file-name="photo.fileName"
              :on-retry="openPdf"
              retry-label="重新加载 PDF"
            />
          </div>
          <div
            v-if="pdfPageCount > 0 && !pdfError"
            class="flex flex-wrap items-center gap-2 text-white"
          >
            <input
              v-model="pdfQuery"
              type="search"
              placeholder="搜索 PDF 文本…"
              class="h-7 w-48 rounded border border-white/15 bg-white/10 px-2 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
              @keyup.enter="searchPdf"
            />
            <button
              class="rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
              @click="searchPdf"
            >
              搜索
            </button>
            <template v-if="pdfMatches.length > 0">
              <button
                class="rounded bg-white/10 px-1.5 py-1 text-xs hover:bg-white/20"
                title="上一处"
                @click="gotoPdfMatch(-1)"
              >
                ↑
              </button>
              <span class="text-[11px] tabular-nums text-white/70">
                {{ pdfMatchIndex + 1 }} / {{ pdfMatches.length }}
              </span>
              <button
                class="rounded bg-white/10 px-1.5 py-1 text-xs hover:bg-white/20"
                title="下一处"
                @click="gotoPdfMatch(1)"
              >
                ↓
              </button>
            </template>
            <span v-else-if="pdfSearched && pdfQuery.trim()" class="text-[11px] text-white/50">
              无匹配
            </span>
            <button
              class="ml-auto rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
              @click="pdfShowText = !pdfShowText"
            >
              {{ pdfShowText ? '隐藏文本' : '显示文本' }}
            </button>
          </div>
          <div
            v-if="pdfShowText && !pdfError"
            class="max-h-32 w-full overflow-auto rounded-lg bg-black/40 p-2 text-left"
          >
            <pre
              class="select-text whitespace-pre-wrap break-words font-sans text-[11px] leading-relaxed text-white/80"
              >{{ pdfPageText || '当前页没有可提取文本' }}</pre>
          </div>
          <div v-if="pdfPageCount > 0 && !pdfError" class="flex items-center gap-4 text-white">
            <button
              class="rounded bg-white/10 px-3 py-1 text-xs transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="pdfPage <= 1"
              @click="gotoPdfPage(-1)"
            >
              ‹ 上一页
            </button>
            <span class="text-sm tabular-nums"> {{ pdfPage }} / {{ pdfPageCount }} </span>
            <button
              class="rounded bg-white/10 px-3 py-1 text-xs transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="pdfPage >= pdfPageCount"
              @click="gotoPdfPage(1)"
            >
              下一页 ›
            </button>
          </div>
        </div>
        <!-- 图片：适应窗口（小图按上限放大铺满）+ 滚轮缩放 / 拖拽平移 / 双击 100% -->
        <div
          v-else
          ref="stageEl"
          class="preview-stage relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
          @click.self="emit('close')"
          @wheel.prevent="onStageWheel"
        >
          <img
            ref="stageImgRef"
            :src="previewSrc"
            :alt="photo.fileName"
            :class="[
              grayscale ? 'grayscale' : '',
              naturalKnown ? '' : 'max-w-full max-h-full object-contain',
              canPan ? (panning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
            ]"
            :style="imgStyle"
            draggable="false"
            class="select-none"
            @load="onImgLoad"
            @error="handleImageError"
            @dblclick="toggleActualSize"
            @mousedown="onPanStart"
          />
          <!-- F-16：预览失败诊断（盖住占位图，给原因与自救入口） -->
          <div
            v-if="imgFailed"
            class="absolute inset-0 flex items-center justify-center bg-black/55 p-6"
            @click.stop
          >
            <PreviewFailureCard
              :reason="previewFailureReason"
              :file-path="photo.filePath"
              :file-name="photo.fileName"
              :on-retry="retryFailedThumb"
              retry-label="重新生成缩略图"
            />
          </div>
          <!-- F-13：A/B 对比层。并排看构图差异，叠加看位移/配色，透明度可调 -->
          <div
            v-if="compareOn && comparePhoto"
            class="absolute inset-0 z-30 flex flex-col bg-black"
            @click.stop
          >
            <div
              class="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 text-xs text-white/80"
            >
              <span class="font-medium text-white/90">A/B 对比</span>
              <button
                class="rounded px-1.5 py-0.5 hover:bg-white/15"
                title="上一张"
                @click="cycleCompare(-1)"
              >
                ‹
              </button>
              <span class="max-w-[38vw] truncate" :title="comparePhoto.fileName">
                B：{{ comparePhoto.fileName }}
              </span>
              <button
                class="rounded px-1.5 py-0.5 hover:bg-white/15"
                title="下一张"
                @click="cycleCompare(1)"
              >
                ›
              </button>
              <button
                class="rounded px-2 py-0.5 hover:bg-white/15"
                :class="compareMode === 'split' ? 'bg-white/15' : ''"
                @click="compareMode = 'split'"
              >
                并排
              </button>
              <button
                class="rounded px-2 py-0.5 hover:bg-white/15"
                :class="compareMode === 'overlay' ? 'bg-white/15' : ''"
                @click="compareMode = 'overlay'"
              >
                叠加
              </button>
              <label v-if="compareMode === 'overlay'" class="flex items-center gap-2">
                透明度
                <input
                  v-model.number="compareOpacity"
                  type="range"
                  min="0.05"
                  max="0.95"
                  step="0.05"
                  class="w-24 accent-white"
                />
                <span class="w-8 tabular-nums text-white/60"
                  >{{ Math.round(compareOpacity * 100) }}%</span
                >
              </label>
              <button
                class="ml-auto rounded px-2 py-0.5 hover:bg-white/15"
                @click="compareOn = false"
              >
                关闭
              </button>
            </div>

            <div v-if="compareMode === 'split'" class="flex min-h-0 flex-1">
              <div
                class="relative flex min-w-0 flex-1 items-center justify-center border-r border-white/10 p-2"
              >
                <img
                  :src="previewSrc"
                  :alt="photo.fileName"
                  class="max-h-full max-w-full object-contain"
                  draggable="false"
                />
                <span
                  class="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80"
                >
                  A · {{ photo.fileName }}
                </span>
              </div>
              <div class="relative flex min-w-0 flex-1 items-center justify-center p-2">
                <img
                  :src="compareUrl(comparePhoto)"
                  :alt="comparePhoto.fileName"
                  class="max-h-full max-w-full object-contain"
                  draggable="false"
                />
                <span
                  class="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80"
                >
                  B · {{ comparePhoto.fileName }}
                </span>
              </div>
            </div>

            <div v-else class="relative min-h-0 flex-1">
              <img
                :src="previewSrc"
                :alt="photo.fileName"
                class="absolute inset-0 m-auto max-h-full max-w-full object-contain"
                draggable="false"
              />
              <img
                :src="compareUrl(comparePhoto)"
                :alt="comparePhoto.fileName"
                class="absolute inset-0 m-auto max-h-full max-w-full object-contain"
                :style="{ opacity: compareOpacity }"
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
            v-if="annotationMode && naturalKnown && isRasterImage"
            ref="annotationOverlayRef"
            :photo-id="photo.id"
            :nat="nat"
            :annotations="annotations"
            :img-el="stageImgRef"
            :display-scale="displayScale"
            :pan-x="pan.x"
            :pan-y="pan.y"
            :stage-w="stageSize.w"
            :stage-h="stageSize.h"
            @refresh="loadAnnotations"
          />
          <!-- F-15：超大图先降采样，给明确入口再加载原图 -->
          <div
            v-if="oversizeImage && !fullResRequested && !briefMode"
            class="absolute right-3 top-3 z-10 flex items-center gap-2 rounded-lg bg-black/65 px-2.5 py-1.5 text-[11px] text-white/85 backdrop-blur-sm"
            @click.stop
          >
            <span>大图已降采样（{{ photo.width }}×{{ photo.height }}）</span>
            <button
              class="rounded bg-white/15 px-1.5 py-0.5 hover:bg-white/25"
              title="全分辨率解码可能占用较多内存"
              @click="fullResRequested = true"
            >
              加载原图
            </button>
          </div>
          <!-- 缩放 HUD（简报模式下随 UI 一起隐藏）：Eagle 同款图标键，百分比保留可读 -->
          <div
            v-if="!briefMode && naturalKnown"
            class="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg bg-black/55 px-1 py-1 text-xs text-white/85 backdrop-blur-sm transition-opacity duration-300"
            :class="chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
            @mouseenter="pinChrome(true)"
            @mouseleave="pinChrome(false)"
          >
            <button class="pv-hud" title="缩小（-）" @click="zoomBy(-1)">
              <AppIcon icon="ic-toolbar-zoom-out" :size="13" />
            </button>
            <button
              class="min-w-[46px] rounded px-1 py-0.5 text-center tabular-nums hover:bg-white/15"
              title="点击回到适应窗口"
              @click="zoomToFit"
            >
              {{ Math.round(displayScale * 100) }}%
            </button>
            <button class="pv-hud" title="放大（+）" @click="zoomBy(1)">
              <AppIcon icon="ic-toolbar-zoom-in" :size="13" />
            </button>
            <span class="mx-1 h-4 w-px bg-white/20"></span>
            <button
              class="pv-hud"
              :class="{ 'bg-white/15': isActualSize }"
              title="实际像素（1）"
              @click="zoomToActualSize"
            >
              <AppIcon icon="ic-toolbar-zoom-actual" :size="13" />
            </button>
            <button
              class="pv-hud"
              :class="{ 'bg-white/15': isFit }"
              title="适应窗口（0）"
              @click="zoomToFit"
            >
              <AppIcon icon="ic-toolbar-zoom-fit" :size="13" />
            </button>
            <span class="mx-1 h-4 w-px bg-white/20"></span>
            <!-- M1 标注模式切换键：模式开着时 cursor-crosshair + 左键框选（平移让路），滚轮缩放不受影响 -->
            <button
              class="pv-hud"
              :class="{ 'bg-white/15': annotationMode }"
              :title="annotationMode ? '退出标注模式（Esc）' : '标注：拖拽圈注'"
              @click="annotationMode = !annotationMode"
            >
              <AppIcon icon="ic-toolbar-comment" :size="13" />
            </button>
          </div>
        </div>
      </div>

      <!-- 底部：默认只两行（注释 / 标签 + 一行元数据），完整元数据与 EXIF 收在「详情」之后。
           预览是看图的地方，不该再占三成窗口高度当第二块检查器 -->
      <div
        v-if="!briefMode"
        class="shrink-0 pt-2 text-white transition-opacity duration-300"
        :class="chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
        @mouseenter="pinChrome(true)"
        @mouseleave="pinChrome(false)"
      >
        <div
          v-if="metaOpen"
          class="mb-2 max-h-[38%] overflow-y-auto rounded-lg border border-white/10 bg-white/[0.06] p-3"
        >
          <div class="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">文件名</span>
              <span class="truncate" :title="photo.fileName">{{ photo.fileName }}</span>
            </div>
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">文件大小</span>
              <span>{{ formatFileSize(photo.fileSize) }}</span>
            </div>
            <div v-if="photo.width && photo.height" class="flex gap-2">
              <span class="shrink-0 text-white/40">尺寸</span>
              <span>{{ photo.width }} × {{ photo.height }}</span>
            </div>
            <div class="flex gap-2">
              <span class="shrink-0 text-white/40">
                {{ photo.takenAt ? '拍摄时间' : '文件时间' }}
              </span>
              <span>{{ formatDate(photo.takenAt ?? photo.createdAt) }}</span>
            </div>
          </div>

          <div class="mt-2.5 border-t border-white/10 pt-2">
            <p class="mb-1.5 text-[11px] text-white/40">EXIF</p>
            <div v-if="hasExif" class="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <div v-if="photo.cameraModel">
                <span class="text-white/40">相机 </span>{{ photo.cameraModel }}
              </div>
              <div v-if="photo.lensModel">
                <span class="text-white/40">镜头 </span>{{ photo.lensModel }}
              </div>
              <div v-if="photo.iso"><span class="text-white/40">ISO </span>{{ photo.iso }}</div>
              <div v-if="photo.aperture">
                <span class="text-white/40">光圈 </span>f/{{ photo.aperture }}
              </div>
              <div v-if="photo.shutter">
                <span class="text-white/40">快门 </span>{{ photo.shutter }}
              </div>
              <div v-if="photo.focalLength">
                <span class="text-white/40">焦距 </span>{{ photo.focalLength }}mm
              </div>
              <div v-if="photo.latitude != null && photo.longitude != null">
                <span class="text-white/40">GPS </span>{{ photo.latitude.toFixed(4) }},
                {{ photo.longitude.toFixed(4) }}
              </div>
              <div v-if="cityLabel">
                <span class="text-white/40">位置 </span>{{ cityLabel }}
                <span class="text-[10px] text-white/30">© OpenStreetMap</span>
              </div>
            </div>
            <p v-else class="text-[11px] text-white/35">
              {{
                photo.thumbStatus === 0
                  ? '元数据处理中，EXIF 稍后自动出现在这里。'
                  : '未检测到 EXIF 信息（截图/网络图片通常没有）。'
              }}
            </p>
          </div>
        </div>

        <!-- 注释：单行就地输入，随内容自增高 -->
        <div class="flex items-start gap-2">
          <textarea
            v-model="descriptionDraft"
            rows="1"
            class="pv-note min-w-0 flex-1 rounded-md bg-transparent px-2 py-1.5 text-sm text-white/90 placeholder-white/30 outline-none transition-colors hover:bg-white/[0.06] focus:bg-white/10"
            placeholder="添加注释（搜索时可用）"
            @blur="commitDescription"
          ></textarea>
          <!-- 只给有文字信号的素材（正文 / OCR / 纯文本文件）：
               DeepSeek 没有视觉输入，对着无文字的图只能瞎猜，就不摆按钮 -->
          <button
            v-if="hasTextSignal"
            type="button"
            class="shrink-0 rounded-md px-2 py-1.5 text-xs text-white/50 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            :disabled="aiMetaBusy"
            title="依据素材已有文字生成摘要与标签建议"
            @click="handleAiMeta"
          >
            {{ aiMetaBusy ? '生成中…' : '✨ AI 摘要与标签' }}
          </button>
        </div>
        <p v-if="aiMetaError" class="mt-1 text-xs text-red-300">{{ aiMetaError }}</p>

        <!-- 标签 + 元数据一行：标签横向滚动，右侧元数据与「详情」永不被挤掉 -->
        <div class="mt-1 flex min-w-0 items-center gap-1.5">
          <div class="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            <span
              v-for="tag in photo.tags"
              :key="tag"
              class="flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/80"
            >
              {{ tag }}
              <button
                class="text-white/40 transition-colors hover:text-white"
                :aria-label="`移除标签 ${tag}`"
                @click="$emit('remove-tag', photo.id, tag)"
              >
                ×
              </button>
            </span>
            <input
              v-model="newTag"
              type="text"
              list="photo-tag-suggestions"
              placeholder="添加标签"
              class="h-6 w-28 shrink-0 rounded-md bg-white/10 px-2 text-[11px] text-white placeholder-white/30 outline-none focus:bg-white/15"
              @keyup.enter="handleAddTag"
            />
            <datalist id="photo-tag-suggestions">
              <option v-for="t in tagSuggestions" :key="t" :value="t" />
            </datalist>
            <button
              class="pv-icon pv-icon--sm"
              :disabled="!newTag.trim()"
              title="添加标签（回车）"
              @click="handleAddTag"
            >
              <AppIcon icon="ic-inspector-add-label" :size="12" />
            </button>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <span class="text-[11px] tabular-nums text-white/35">{{ metaLine }}</span>
            <button
              class="h-6 shrink-0 rounded px-1.5 text-[11px] transition-colors"
              :class="
                metaOpen
                  ? 'bg-white/15 text-white'
                  : 'text-white/40 hover:bg-white/10 hover:text-white/80'
              "
              :title="metaOpen ? '收起完整信息与 EXIF' : '展开完整信息与 EXIF'"
              @click="metaOpen = !metaOpen"
            >
              详情
            </button>
          </div>
        </div>
      </div>

      <!-- 左右边缘悬停浮现翻页键（Eagle 看图态）：外框淡出后仍能翻页；
         带内空白处 click.self 继续走「点背景关框」，不吞点击 -->
      <div
        v-if="!briefMode && hasPrevious"
        class="group absolute top-1/2 left-0 flex h-2/5 w-14 -translate-y-1/2 items-center justify-center sm:w-20"
        @click.self="$emit('close')"
      >
        <button class="pv-edge" title="上一张（←）" @click="handlePrevious">
          <AppIcon icon="ic-toolbar-prev" :size="18" />
        </button>
      </div>
      <div
        v-if="!briefMode && hasNext"
        class="group absolute top-1/2 right-0 flex h-2/5 w-14 -translate-y-1/2 items-center justify-center sm:w-20"
        @click.self="$emit('close')"
      >
        <button class="pv-edge" title="下一张（→）" @click="handleNext">
          <AppIcon icon="ic-toolbar-next" :size="18" />
        </button>
      </div>

      <!-- 简报模式控制栏（Eagle F5：底部半透明计数器+播放控制，鼠标静止自动隐藏） -->
      <div
        v-if="briefMode"
        class="pointer-events-none absolute bottom-0 left-0 right-0 flex items-center justify-center gap-4 bg-gradient-to-t from-black/70 to-transparent px-6 py-4 text-white transition-opacity duration-300"
        :class="chromeVisible ? 'opacity-100' : 'opacity-0'"
        @mouseenter="pinChrome(true)"
        @mouseleave="pinChrome(false)"
      >
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 text-lg transition-colors hover:bg-white/30"
          :disabled="!hasPrevious"
          title="上一张（←）"
          @click="handlePrevious"
        >
          ‹
        </button>
        <button
          class="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-white/20 text-xl transition-colors hover:bg-white/35"
          :title="slideshow ? '暂停（空格）' : '播放（空格）'"
          @click="toggleSlideshow"
        >
          {{ slideshow ? '⏸' : '▶' }}
        </button>
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 text-lg transition-colors hover:bg-white/30"
          :disabled="!hasNext"
          title="下一张（→）"
          @click="handleNext"
        >
          ›
        </button>
        <button
          class="pointer-events-auto flex size-9 items-center justify-center rounded-full bg-white/15 transition-colors hover:bg-white/30"
          title="幻灯片设置（间隔 / 循环 / 配乐 / 全屏）"
          @click="openSlideshowMenu"
        >
          <AppIcon icon="ic_cog" :size="15" />
        </button>
        <span class="pointer-events-auto ml-2 text-sm text-white/80">
          {{ currentIndex + 1 }} / {{ props.photos.length }}
        </span>
        <span class="pointer-events-auto ml-4 text-xs text-white/50">ESC 退出 · F5 切换简报</span>
      </div>
    </div>
  </div>
  <CropThumbnailModal
    v-if="photo"
    :open="cropOpen"
    :src="`thumb://1024/${photo.id}`"
    :busy="cropBusy"
    @close="cropOpen = false"
    @apply="applyCropThumbnail"
  />
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useToast } from '@composables/useToast'
import { useContextMenu, type MenuItem } from '@composables/useContextMenu'
import {
  isArchiveFile,
  isFontFile,
  isPlayableVideoFile,
  isTextFile,
  OFFICE_DOC_EXTENSIONS
} from '@shared/assetTypes'
import { hasAiWorthyText } from '@shared/ocrText'
// 标注消费端（M1 框选 / M2 时间点）：形状与校验单源在 @shared/annotations
import { normalizeAnnotationInput, type PhotoAnnotation } from '@shared/annotations'
import type { CropRect } from '@shared/cropRect'
import type { Photo } from '../../../types/photo'
import { useDialogs } from '../composables/useDialogs'
import { highlightCodeFile, type CodeHighlight } from '@renderer/utils/codePreview'
import { useVideoSubtitles } from '../composables/useVideoSubtitles'
import { FALLBACK_FPS, stepTime } from '../utils/videoFrame'
import { shouldDownsamplePreview } from '../utils/previewMemory'
import { getInstalledFontFamilies, isFamilyInstalled } from '@renderer/utils/installedFonts'
import { usePhotoActions } from '../composables/usePhotoActions'
import { useWallpaper } from '../composables/useWallpaper'
import PluginSandbox from '@components/plugins/PluginSandbox.vue'
import { usePluginRegistry } from '@renderer/composables/usePluginRegistry'
import AppIcon from '@components/AppIcon.vue'
import AudioPlayer from './AudioPlayer.vue'
import PreviewFailureCard from './PreviewFailureCard.vue'
import OfficeDocPreview from './OfficeDocPreview.vue'
import AnnotationTickRail from './AnnotationTickRail.vue'
import PhotoAnnotationOverlay from './PhotoAnnotationOverlay.vue'
import CropThumbnailModal from './CropThumbnailModal.vue'
import { encodeMediaPath } from '@renderer/utils/mediaPath'
import { renderMarkdown } from '@renderer/utils/markdownPreview'

const actions = usePhotoActions()
const wallpaper = useWallpaper()
const { open: openMenuAt } = useContextMenu()

const props = withDefaults(
  defineProps<{
    photo: Photo | null
    photos: Photo[]
    /** R5 黑白预览（Eagle ⌘G）：对预览媒体应用灰度滤镜 */
    grayscale?: boolean
    /** 十八轮 P3：简报模式（Eagle F5）——隐藏全部 UI，纯图片全屏展示+自动幻灯片 */
    briefMode?: boolean
  }>(),
  { grayscale: false, briefMode: false }
)

const emit = defineEmits<{
  close: []
  previous: []
  next: []
  /** 幻灯片循环：播到末尾时回到池内第一张 */
  restart: []
  'toggle-favorite': [photoId: string]
  'set-rating': [photoId: string, rating: number]
  'set-description': [photoId: string, description: string]
  'add-tag': [photoId: string, tag: string]
  'remove-tag': [photoId: string, tag: string]
  'find-similar': [photoId: string]
  renamed: [photoId: string]
  delete: [photoId: string]
  /** 元数据被主进程回写后，让父层重拉当前池 */
  refresh: []
}>()

const newTag = ref('')
const hoverRating = ref<number | null>(null)
/** 底部完整元数据/EXIF 面板默认折叠，只留一行摘要 */
const metaOpen = ref(false)
const descriptionDraft = ref('')
const tagSuggestions = ref<string[]>([])
// —— AI 动作扩展：AI 命名建议（top 标签 + 原名，确认后 renamePhotos） ——
/** 提交新文件名：AI 命名与「更多▸重命名」共用同一条 renamePhotos 通道 */
function promptRename(p: Photo, initial: string, title: string): void {
  const { requestPrompt } = useDialogs()
  requestPrompt({
    title,
    label: '新的文件名（含扩展名）',
    initialValue: initial,
    onSubmit: async (value) => {
      const trimmed = value.trim()
      if (!trimmed || trimmed === p.fileName) return
      const result = await window.api.photos.renamePhotos([
        { id: p.id, pattern: trimmed, start: 1 }
      ])
      if (result.renamed.length > 0) {
        useToast().success('已重命名', { description: result.renamed[0].fileName })
        emit('renamed', p.id)
      } else if (result.conflicts.length > 0) {
        useToast().error('重命名失败', { description: '同目录下已存在同名文件' })
      }
    }
  })
}

// 切换图片时同步描述草稿
watch(
  () => props.photo?.id,
  () => {
    descriptionDraft.value = props.photo?.description ?? ''
    hoverRating.value = null
    void loadSuggestions()
  },
  { immediate: true }
)

async function loadSuggestions(): Promise<void> {
  try {
    tagSuggestions.value = await window.api.photos.getAllTags()
  } catch {
    tagSuggestions.value = []
  }
}

const hasExif = computed(() => {
  const p = props.photo
  if (!p) return false
  return Boolean(
    p.cameraModel ||
    p.lensModel ||
    p.iso ||
    p.aperture ||
    p.shutter ||
    p.focalLength ||
    (p.latitude != null && p.longitude != null)
  )
})

const currentIndex = computed(() => {
  if (!props.photo) return -1
  return props.photos.findIndex((p) => p.id === props.photo!.id)
})

const hasPrevious = computed(() => {
  return currentIndex.value > 0
})

const hasNext = computed(() => {
  return currentIndex.value >= 0 && currentIndex.value < props.photos.length - 1
})

const handlePrevious = (): void => {
  if (hasPrevious.value) {
    emit('previous')
  }
}

const handleNext = (): void => {
  if (hasNext.value) {
    emit('next')
  }
}

const handleAddTag = (): void => {
  if (!props.photo || !newTag.value.trim()) return
  const tag = newTag.value.trim()
  if (props.photo.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
    newTag.value = ''
    return
  }
  emit('add-tag', props.photo.id, tag)
  newTag.value = ''
}

// —— §2.D 幻灯片播放 · F-14 间隔/循环/配乐/全屏 ——
const slideshow = ref(false)
let slideTimer: ReturnType<typeof setInterval> | null = null
const previewRoot = ref<HTMLElement | null>(null)
const slideshowMusicInput = ref<HTMLInputElement | null>(null)
const slideshowMusicUrl = ref<string | null>(null)
const slideshowMusicName = ref('')

const SLIDE_INTERVAL_OPTIONS = [1000, 3000, 5000, 10000] as const
const SLIDE_INTERVAL_KEY = 'leaf.slideshow.interval'
const SLIDE_LOOP_KEY = 'leaf.slideshow.loop'

function readSlideInterval(): number {
  try {
    const stored = Number(localStorage.getItem(SLIDE_INTERVAL_KEY))
    if ((SLIDE_INTERVAL_OPTIONS as readonly number[]).includes(stored)) return stored
  } catch (err) {
    console.warn('[preview] 读取幻灯片间隔失败', err)
  }
  return 3000
}

function readSlideLoop(): boolean {
  try {
    return localStorage.getItem(SLIDE_LOOP_KEY) === '1'
  } catch (err) {
    console.warn('[preview] 读取幻灯片循环设置失败', err)
    return false
  }
}

const slideInterval = ref(readSlideInterval())
const slideLoop = ref(readSlideLoop())

watch(slideInterval, (ms) => {
  try {
    localStorage.setItem(SLIDE_INTERVAL_KEY, String(ms))
  } catch (err) {
    console.warn('[preview] 保存幻灯片间隔失败', err)
  }
  if (slideshow.value) startSlideshow()
})

watch(slideLoop, (on) => {
  try {
    localStorage.setItem(SLIDE_LOOP_KEY, on ? '1' : '0')
  } catch (err) {
    console.warn('[preview] 保存幻灯片循环设置失败', err)
  }
})

function startSlideshow(): void {
  if (props.photos.length <= 1) return
  compareOn.value = false
  slideshow.value = true
  if (slideTimer) clearInterval(slideTimer)
  slideTimer = setInterval(() => {
    if (!hasNext.value) {
      if (slideLoop.value) {
        emit('restart')
        return
      }
      stopSlideshow()
      return
    }
    emit('next')
  }, slideInterval.value)
}

function stopSlideshow(): void {
  slideshow.value = false
  if (slideTimer) {
    clearInterval(slideTimer)
    slideTimer = null
  }
}

function toggleSlideshow(): void {
  if (slideshow.value) stopSlideshow()
  else startSlideshow()
}

// —— F-14 双屏独立演示者视图 ——
const presenterOpen = ref(false)
let offPresenterCommand: (() => void) | null = null
let offPresenterClosed: (() => void) | null = null

function presenterPayload(): {
  photoId: string
  title: string
  index: number
  total: number
  imageUrl: string
  nextTitle: string
  playing: boolean
  intervalMs: number
} | null {
  const p = props.photo
  if (!p) return null
  const next = props.photos[currentIndex.value + 1]
  return {
    photoId: p.id,
    title: p.fileName,
    index: currentIndex.value,
    total: props.photos.length,
    imageUrl: `thumb://1024/${p.id}`,
    nextTitle: next?.fileName ?? '',
    playing: slideshow.value,
    intervalMs: slideInterval.value
  }
}

async function openPresenterWindow(): Promise<void> {
  const payload = presenterPayload()
  if (!payload) return
  try {
    const r = await window.api.presenter.open(payload)
    presenterOpen.value = r.ok
    if (r.ok) {
      useToast().success(
        r.displayCount > 1 ? `演示者视图已铺满第二块屏（共 ${r.displayCount} 屏）` : '单屏环境：演示者视图已窗口化打开'
      )
    }
  } catch (err) {
    useToast().error('打开演示者视图失败', {
      description: err instanceof Error ? err.message : String(err)
    })
  }
}

watch(
  [() => props.photo?.id, currentIndex, slideshow],
  () => {
    if (!presenterOpen.value) return
    const payload = presenterPayload()
    if (payload) void window.api.presenter.update(payload)
  }
)

onMounted(() => {
  // 单测里 window.api 只有用到的子集；presenter 不是每个预览用例都 mock
  offPresenterCommand = window.api.presenter?.onCommand?.((cmd) => {
    if (cmd === 'prev') handlePrevious()
    else if (cmd === 'next') handleNext()
    else if (cmd === 'toggle') toggleSlideshow()
    else if (cmd === 'close') presenterOpen.value = false
  }) ?? null
  offPresenterClosed = window.api.presenter?.onClosed?.(() => {
    presenterOpen.value = false
  }) ?? null
})

onUnmounted(() => {
  offPresenterCommand?.()
  offPresenterCommand = null
  offPresenterClosed?.()
  offPresenterClosed = null
  if (presenterOpen.value) void window.api.presenter?.close?.()
})

function revokeSlideshowMusic(): void {
  if (slideshowMusicUrl.value) {
    URL.revokeObjectURL(slideshowMusicUrl.value)
    slideshowMusicUrl.value = null
    slideshowMusicName.value = ''
  }
}

function onSlideshowMusicPicked(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('audio/')) {
    useToast().error('配乐格式不支持', { description: '请选择音频文件（mp3 / wav / m4a / ogg）' })
    return
  }
  revokeSlideshowMusic()
  slideshowMusicUrl.value = URL.createObjectURL(file)
  slideshowMusicName.value = file.name
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    const el = previewRoot.value
    if (!el || typeof el.requestFullscreen !== 'function') {
      useToast().error('全屏不可用', { description: '当前窗口不支持元素全屏' })
      return
    }
    await el.requestFullscreen()
  } catch (err) {
    useToast().error('切换全屏失败', {
      description: err instanceof Error ? err.message : String(err)
    })
  }
}

/** 预览工具栏与简报控制栏共用：间隔 / 循环 / 配乐 / 全屏 */
function openSlideshowMenu(event: MouseEvent): void {
  const items: MenuItem[] = SLIDE_INTERVAL_OPTIONS.map((ms) => ({
    key: `interval:${ms}`,
    label: `每 ${ms / 1000} 秒切换`,
    checked: slideInterval.value === ms
  }))
  items.push({ key: 'd0', divider: true })
  items.push({ key: 'loop', label: '循环播放', checked: slideLoop.value })
  items.push({
    key: 'music',
    label: slideshowMusicUrl.value ? `更换配乐（${slideshowMusicName.value}）` : '选择配乐…'
  })
  if (slideshowMusicUrl.value) {
    items.push({ key: 'music-clear', label: '移除配乐' })
  }
  items.push({ key: 'd1', divider: true })
  items.push({
    key: 'fullscreen',
    label: document.fullscreenElement ? '退出全屏' : '全屏演示'
  })
  items.push({
    key: 'presenter',
    label: presenterOpen.value ? '更新演示者视图' : '演示者视图（第二屏）…'
  })
  openMenuAt(event.clientX, event.clientY, items, (key) => {
    if (key.startsWith('interval:')) {
      slideInterval.value = Number(key.slice('interval:'.length))
    } else if (key === 'loop') {
      slideLoop.value = !slideLoop.value
    } else if (key === 'music') {
      slideshowMusicInput.value?.click()
    } else if (key === 'music-clear') {
      revokeSlideshowMusic()
    } else if (key === 'fullscreen') {
      void toggleFullscreen()
    } else if (key === 'presenter') {
      void openPresenterWindow()
    }
  })
}

onUnmounted(stopSlideshow)
onUnmounted(revokeSlideshowMusic)

// ── 外框静止淡出（十八轮 P3 简报控制栏的同一套计时，现覆盖普通预览）──

/** 顶栏 / 缩放 HUD / 底部两行共用一个可见态：鼠标静止即淡出，动一下即回来 */
const chromeVisible = ref(true)
/** 指针停在外框上时钉住不收，否则淡出后点不回来 */
const chromePinned = ref(false)
const CHROME_IDLE_MS = 2200
let chromeHideTimer: ReturnType<typeof setTimeout> | null = null

/** 正在外框里的输入控件中打字时不收（注释 / 标签 / 命令面板） */
function isTypingInChrome(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el || !el.closest?.('.photo-preview')) return false
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

function hideChrome(): void {
  chromeHideTimer = null
  if (chromePinned.value || isTypingInChrome()) {
    chromeHideTimer = setTimeout(hideChrome, 600)
    return
  }
  chromeVisible.value = false
}

function bumpChrome(): void {
  chromeVisible.value = true
  if (chromeHideTimer) clearTimeout(chromeHideTimer)
  chromeHideTimer = setTimeout(hideChrome, CHROME_IDLE_MS)
}

function pinChrome(pinned: boolean): void {
  chromePinned.value = pinned
  if (pinned && chromeHideTimer) {
    clearTimeout(chromeHideTimer)
    chromeHideTimer = null
  } else if (!pinned) bumpChrome()
}

function onPreviewMouseMove(): void {
  bumpChrome()
}

onUnmounted(() => {
  if (chromeHideTimer) clearTimeout(chromeHideTimer)
})

/** 简报模式的自动播放仍由 slideshow 驱动；淡出机制与普通预览共用 */
watch(
  () => props.briefMode,
  (on) => {
    if (on) startSlideshow()
    else stopSlideshow()
    bumpChrome()
  },
  { immediate: true }
)

/** 自带 ESC 关闭 + 简报导航 + 缩放 / 视频播放空格（全局键盘层在 usePhotoKeyboard 侧配套让路） */
function onKeydown(e: KeyboardEvent): void {
  const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select')
  if (e.key === 'Escape' && !actions.locked.value) {
    // 标注消费端的 Esc 优先级：输入框开着 → 先关输入框；标注模式开着 → 退标注模式；
    // 都没有 → 既有关预览。（overlay 的输入框自带 esc 处理并 stop，这里是兜底路径）
    if (annotationOverlayRef.value?.cancelEditorIfOpen()) return
    if (videoNoteOpen.value) {
      videoNoteOpen.value = false
      return
    }
    if (audioNoteOpen.value) {
      audioNoteOpen.value = false
      return
    }
    // 输入控件内按 ESC 语义是退出输入，不穿透关闭整个预览（审查 P3-52）；
    // blur 让描述的 @blur 提交落库
    if (field) (field as HTMLElement).blur()
    else if (annotationMode.value) annotationMode.value = false
    else emit('close')
    return
  }
  // 空格/±/0/1 在输入控件里都属于打字
  if (field) return
  if (props.briefMode) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      handlePrevious()
      bumpChrome()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      handleNext()
      bumpChrome()
    } else if (e.key === ' ') {
      e.preventDefault()
      toggleSlideshow()
      bumpChrome()
    }
    return
  }
  // 缩放用无修饰键：⌘+ / ⌘0 被应用菜单的页面缩放（role: zoomIn/resetZoom）吃掉，不会到渲染层
  if (naturalKnown.value) {
    if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      zoomBy(1)
      return
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault()
      zoomBy(-1)
      return
    }
    if (e.key === '0') {
      e.preventDefault()
      zoomToFit()
      return
    }
    if (e.key === '1') {
      e.preventDefault()
      zoomToActualSize()
      return
    }
  }
  if (e.code === 'Space' && (isVideoInline.value || isAudio.value)) {
    e.preventDefault()
    // 音频的空格归播放器，否则"按空格 = 关预览"会盖掉播放（usePhotoKeyboard 那边同步开了例外）
    if (isVideoInline.value) toggleVideoPlay()
    else void audioPlayerRef.value?.toggle()
  }
  // 视频态 Shift+←/→ = ±10 帧步进（对标 Eagle mpv；普通 ←/→ 仍归全局键盘层翻页）。
  // 输入框让路已由上方 field 提前 return 统一生效；usePhotoKeyboard 对该组合同步让路，
  // 否则它会先按翻页消费掉（window 上两个监听器都跑，preventDefault 拦不住对方）
  if (isVideoInline.value && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    stepFrame(e.key === 'ArrowLeft' ? -10 : 10)
    bumpChrome()
  }
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})
onUnmounted(closePdf)

// —— DeepSeek 文本模型（D-017）：摘要 + 标签建议 ——
// 输入只有文字信号（doc_text / ocr_text / 纯文本文件内容）；模型无视觉输入
const hasTextSignal = computed(() => {
  const p = props.photo
  if (!p) return false
  return (
    p.kind === 'text' ||
    isTextFile(p.fileName) ||
    hasAiWorthyText(p.docText) ||
    hasAiWorthyText(p.ocrText)
  )
})
const aiMetaBusy = ref(false)
const aiMetaError = ref('')

async function handleAiMeta(): Promise<void> {
  const p = props.photo
  if (!p || aiMetaBusy.value) return
  aiMetaBusy.value = true
  aiMetaError.value = ''
  try {
    const r = await window.api.ai.suggestMeta(p.id)
    if (!r.ok) {
      aiMetaError.value = r.error ?? '生成失败'
      return
    }
    // 请求在飞时可能已切换素材：过期响应不得写进当前草稿
    if (props.photo?.id !== p.id) return
    if (r.description) descriptionDraft.value = r.description
    const fresh = (r.tags ?? []).filter(
      (t) => !p.tags.some((had) => had.toLowerCase() === t.toLowerCase())
    )
    for (const t of fresh) emit('add-tag', p.id, t)
    useToast().success('已生成摘要' + (fresh.length ? `与 ${fresh.length} 个标签` : ''), {
      description: '标签即时写入；描述需失焦才落库'
    })
  } catch (error) {
    aiMetaError.value = (error as Error).message
  } finally {
    aiMetaBusy.value = false
  }
}

const commitDescription = (): void => {
  if (!props.photo) return
  const next = descriptionDraft.value.trim()
  if ((props.photo.description ?? '') === next) return
  emit('set-description', props.photo.id, next)
}

// ---- 字体预览（三期 P3）：rawfile:// + FontFace 样张 ----

const isFontAsset = computed(() => (props.photo ? isFontFile(props.photo.fileName) : false))
const isVideo = computed(() => props.photo?.kind === 'video')
/** Chromium 实测能内联播放的视频容器；false 时退化为封面 + 系统播放器 */
const canInlinePlay = computed(() =>
  props.photo ? isPlayableVideoFile(props.photo.fileName) : false
)
/** 不可预览类型的出口：交系统默认应用（与网格「双击文件」同语义） */
const openWithSystemApp = (): void => {
  const path = props.photo?.filePath
  if (!path) return
  void window.api.system.openPath(path).then((ok) => {
    if (!ok) useToast().error('打开失败', { description: '文件不存在或已被移动' })
  })
}
const isAudio = computed(() => props.photo?.kind === 'audio')

// —— 六期：视频逐帧步进 / 倍速 ——
const videoRef = ref<HTMLVideoElement | null>(null)
// D-15：镜头/关键帧
interface VideoShotRow {
  idx: number
  startMs: number
  endMs: number
  thumbDataUrl?: string
}
const videoShots = ref<VideoShotRow[]>([])
const videoShotsBusy = ref(false)
const videoShotsError = ref('')

async function loadVideoShots(): Promise<void> {
  const id = props.photo?.id
  videoShots.value = []
  videoShotsError.value = ''
  if (!id || props.photo?.kind !== 'video') return
  try {
    videoShots.value = await window.api.video.getShots(id)
  } catch {
    /* 缓存读不到就当没识别过 */
  }
}

async function detectVideoScenes(): Promise<void> {
  const id = props.photo?.id
  if (!id || videoShotsBusy.value) return
  videoShotsBusy.value = true
  videoShotsError.value = ''
  try {
    const r = await window.api.video.detectShots(id)
    if (r.ok) videoShots.value = r.shots
    else videoShotsError.value = r.error
  } catch (error) {
    videoShotsError.value = (error as Error).message
  } finally {
    videoShotsBusy.value = false
  }
}

watch(
  () => [props.photo?.id, props.photo?.kind] as const,
  () => {
    void loadVideoShots()
  },
  { immediate: true }
)
/** 音频播放器：空格键走 toggle；M2 时间点笔记读 getTimeSec、刻度点击走 seekToSec */
const audioPlayerRef = ref<{
  toggle: () => Promise<void>
  getTimeSec: () => number
  seekToSec: (sec: number) => void
} | null>(null)
const playbackRate = ref(1)
const playbackRateLabel = computed(() =>
  playbackRate.value === 1 ? '1x' : `${playbackRate.value}x`
)

/**
 * 逐帧步进：先暂停再挪 currentTime。
 * 步长按库里实测帧率（022 起由 ffmpeg 探测入库），没探到才回落 30 ——
 * 原来硬编码 1/30，24fps 素材一次跳 1.25 帧、60fps 跳半帧，按钮却写着「一帧」。
 * ±10 档给键盘 Shift+←/→（对标 Eagle mpv 的 ±10 逐帧）；按钮仍只有 ±1。
 */
function stepFrame(direction: 1 | -1 | 10 | -10): void {
  const video = videoRef.value
  if (!video) return
  video.pause()
  video.currentTime = stepTime(video.currentTime, video.duration, direction, props.photo?.fps)
}

/** 按钮上的步长说明：探到过报实测值，没探到说明用的是兜底 */
const frameStepLabel = computed(() => {
  const fps = props.photo?.fps
  return fps ? `1/${fps}s` : `1/${FALLBACK_FPS}s`
})

/** 空格语义：可内联播放的视频 = 播放/暂停，而不是关掉整个预览 */
const isVideoInline = computed(() => isVideo.value && canInlinePlay.value)

// P1：同目录字幕轨（主进程按 photoId 去找兄弟 .srt/.vtt，渲染层只拿文本包 blob）
const { subtitleTracks } = useVideoSubtitles(() =>
  isVideoInline.value ? props.photo?.id : undefined
)

function toggleVideoPlay(): void {
  const video = videoRef.value
  if (!video) return
  if (video.paused) void video.play()
  else video.pause()
}

const PLAYBACK_RATES = [0.5, 1, 2, 4]
function cyclePlaybackRate(): void {
  const video = videoRef.value
  const idx = PLAYBACK_RATES.indexOf(playbackRate.value)
  playbackRate.value = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length]
  if (video) video.playbackRate = playbackRate.value
}
const isGenericFile = computed(() => props.photo?.kind === 'file')

// —— F18：ZIP 内容浏览 ——

// fileExt 必须先于 isZip 声明：下方 watch immediate 会在 setup 期间求值 isZip
const fileExt = computed(() => {
  const name = props.photo?.fileName ?? ''
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : ''
})

// 归档判定走单一真源（此前是 'zip' 字面量，归档类也没进 assetTypes 白名单）
const isZip = computed(() => isArchiveFile(props.photo?.fileName ?? ''))
const zipEntries = ref<Array<{ name: string; size: number; isDir: boolean; encrypted: boolean }>>(
  []
)
const zipSelected = ref('')
const zipPreview = ref<{ mime: string; dataUrl: string; text?: string } | null>(null)
const zipMsg = ref('')
/** F-11：当前嵌套 ZIP 路径（相对外层 zip 的条目链，最多 3 层） */
const zipChain = ref<string[]>([])
const zipBreadcrumb = computed(() =>
  [props.photo?.fileName ?? 'ZIP', ...zipChain.value].join(' / ')
)

function fmtZipSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

async function loadZipEntries(photoId: string, parentPath = ''): Promise<void> {
  zipEntries.value = []
  zipSelected.value = ''
  zipPreview.value = null
  zipMsg.value = ''
  try {
    const res = await window.api.photos.listZipEntries(photoId, parentPath || undefined)
    // 竞态守卫（审查 P2-16）：await 期间可能已切换素材/目录，过期响应不得覆盖新状态
    if (props.photo?.id !== photoId) return
    if (res.ok) zipEntries.value = res.entries.filter((e) => !e.isDir)
    else zipMsg.value = res.error ?? '读取失败'
  } catch (err) {
    if (props.photo?.id === photoId) zipMsg.value = (err as Error).message || '读取失败'
  }
}

watch(
  [() => props.photo?.id, isZip],
  async ([photoId, isZipAsset]) => {
    zipChain.value = []
    if (!photoId || !isZipAsset) {
      zipEntries.value = []
      zipSelected.value = ''
      zipPreview.value = null
      zipMsg.value = ''
      return
    }
    await loadZipEntries(photoId)
  },
  { immediate: true }
)

async function onZipEntry(e: { name: string; size: number; encrypted?: boolean }): Promise<void> {
  const photoId = props.photo!.id
  zipSelected.value = e.name
  zipPreview.value = null
  if (e.encrypted) {
    zipMsg.value = '该条目已加密，Leaf 暂不支持解密预览；请解压后导入原文件'
    return
  }
  // F-11：进入嵌套 ZIP，右侧列表切换到内层条目
  if (/\.zip$/i.test(e.name)) {
    if (zipChain.value.length >= 3) {
      zipMsg.value = '嵌套层级超过 3 层，请解压外层后浏览'
      return
    }
    zipChain.value = [...zipChain.value, e.name]
    await loadZipEntries(photoId, zipChain.value.join('/'))
    return
  }
  zipMsg.value = '提取中…'
  try {
    const res = await window.api.photos.extractZipEntry(
      photoId,
      e.name,
      zipChain.value.join('/') || undefined
    )
    // 双重守卫：素材已切换或用户已选中其它条目时丢弃过期响应（审查 P2-16）
    if (props.photo?.id !== photoId || zipSelected.value !== e.name) return
    if (res.ok && res.dataUrl && res.mime) {
      zipMsg.value = ''
      // UTF-8 安全解码（atob 产出的是 latin1 串，中文文本会乱码）
      let text: string | undefined
      if (res.mime === 'text/plain') {
        const bin = atob(res.dataUrl.split(',')[1] ?? '')
        text = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
      }
      zipPreview.value = { mime: res.mime, dataUrl: res.dataUrl, text }
    } else {
      zipMsg.value = res.error ?? '无法预览该文件'
    }
  } catch (err) {
    if (props.photo?.id === photoId) zipMsg.value = (err as Error).message || '提取失败'
  }
}

async function goZipUp(): Promise<void> {
  if (!props.photo || zipChain.value.length === 0) return
  zipChain.value = zipChain.value.slice(0, -1)
  await loadZipEntries(props.photo.id, zipChain.value.join('/'))
}

// —— F4：文本 / Markdown / HTML 预览（kind='text'） ——
/** 判文本看扩展名而不是只看 kind：Eagle 导入与早期入库的 .txt 落库时 kind 是 'file'，
 *  只看 kind 会让它们掉进「该类型暂不支持预览」兜底卡（hasTextSignal 同一口径） */
const isTextAsset = computed((): boolean => {
  const p = props.photo
  if (!p) return false
  return p.kind === 'text' || (p.kind === 'file' && isTextFile(p.fileName))
})
const isMarkdown = computed(() => ['md', 'markdown'].includes(fileExt.value))
const isHtmlDoc = computed(() => ['html', 'htm'].includes(fileExt.value))
/** F-03：PDF 走自己的 pdfjs 分支，其余 Office 文档走 officeparser HTML 预览 */
const isOfficeAsset = computed(
  () => !!props.photo && OFFICE_DOC_EXTENSIONS.includes(fileExt.value) && fileExt.value !== 'pdf'
)
const textContent = ref<string | null>(null)
const textTooLarge = ref(false)

/** sandbox iframe 里相对路径资源（图片/样式）默认无法解析：
 *  注入 <base href="rawfile://素材所在目录/">，子资源经协议逐文件校验加载
 *  （同目录兄弟文件已入库时可用）；HTML 自带 <base> 时尊重原值不注入 */
const htmlPreviewContent = computed((): string | undefined => {
  const raw = textContent.value
  if (!isHtmlDoc.value || !raw || !props.photo) return undefined
  if (/<base[\s>]/i.test(raw)) return raw
  const dir = props.photo.filePath.replace(/[\\/][^\\/]*$/, '/')
  const baseTag = `<base href="rawfile://${encodeMediaPath(dir)}">`
  if (/<head[^>]*>/i.test(raw)) return raw.replace(/<head[^>]*>/i, (m) => `${m}${baseTag}`)
  return baseTag + raw
})

/** md 渲染：解析 + 高亮 + 清洗都在 utils/markdownPreview 里（清洗必须是最后一道闸，
 *  剪藏/下载来的 .md 属不可信输入）。这里只补一步相对图片改写。 */
const renderedMarkdown = computed(() => {
  if (!isMarkdown.value || !textContent.value) return ''
  return rewriteMdRelativeSrc(renderMarkdown(textContent.value))
})

/**
 * Markdown 里的相对图片（`![](img.png)`）在应用文档下会解析到 out/renderer/ 而 404
 * （真机表现为 REQFAIL file:///…/out/renderer/ok.png）。按素材所在目录改写成
 * rawfile://，仍由协议侧的「必须是已入库素材」把关。
 * 刻意放在 sanitize 之后改写：不必为 rawfile: 放宽 img 的 scheme allowlist，
 * 清洗面保持原样。
 */
function rewriteMdRelativeSrc(html: string): string {
  const p = props.photo
  if (!p) return html
  const dir = p.filePath.replace(/[\\/][^\\/]*$/, '/')
  return html.replace(/(<img[^>]*\ssrc=")([^"]+)(")/gi, (m, head, src, tail) => {
    // 绝对 URL / scheme / 协议相对 / 根路径 / 锚点都不动
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(src)) return m
    return `${head}rawfile://${encodeMediaPath(dir + src)}${tail}`
  })
}

/**
 * 代码文件整片着色（库里 4,206 条代码/数据文本原先是纯文本）。
 * 认不出语言的、以及超 HIGHLIGHT_MAX_CHARS 的，返回的都是转义过的原文，
 * 所以模板可以无条件 v-html——见 utils/codePreview.ts 的三条约束。
 */
const renderedCode = computed((): CodeHighlight => {
  const raw = textContent.value
  if (raw === null || !props.photo) return { html: '', language: null }
  return highlightCodeFile(props.photo.fileName, raw)
})

watch(
  [() => props.photo?.id, isTextAsset],
  async ([photoId, isText]) => {
    textContent.value = null
    textTooLarge.value = false
    if (!photoId || !isText) return
    const p = props.photo
    if (!p) return
    const res = await window.api.photos
      .readTextFile(p.filePath)
      .catch(() => ({ ok: false as const, error: 'read failed' }))
    if (!res.ok) {
      if (res.error === 'file too large') textTooLarge.value = true
      return
    }
    if (props.photo?.id === photoId) textContent.value = res.content
  },
  { immediate: true }
)

// —— 阶段 5.1：格式预览插件扩展点（category=format，按扩展名匹配） ——
// P1（D-025）：改读 usePluginRegistry 的 enabled 视图——禁用插件即时退出格式匹配
const { enabledPlugins: registryEnabled, reload: reloadRegistry } = usePluginRegistry()
const formatPlugins = computed(() => registryEnabled.value)
const textPreview = ref<{ fileName: string; ext: string; content: string } | null>(null)

const formatPlugin = computed(
  () =>
    formatPlugins.value.find((p) => p.category === 'format' && p.formats.includes(fileExt.value)) ??
    null
)

// 插件声明该格式时读取文本内容注入沙箱；读取失败/非文本 → 交给兜底卡片
watch(
  [() => props.photo?.id, formatPlugin],
  async ([photoId, plugin]) => {
    textPreview.value = null
    if (!photoId || !plugin) return
    const p = props.photo
    if (!p) return
    const res = await window.api.photos
      .readTextFile(p.filePath)
      .catch(() => ({ ok: false as const, error: 'read failed' }))
    if (res.ok && props.photo?.id === photoId) {
      textPreview.value = { fileName: p.fileName, ext: fileExt.value, content: res.content }
    }
  },
  { immediate: true }
)

onMounted(() => void reloadRegistry())

// —— 阶段 4.3：PDF/AI 多页预览（pdfjs 渲染 + 翻页；rawfile:// 加载原文件） ——
const isPdf = computed(() => /\.(pdf|ai)$/i.test(props.photo?.fileName ?? ''))

type PdfJsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
let pdfjsMod: PdfJsModule | null = null
/** pdfjs worker（每次打开文档时按需新建，closePdf 显式 terminate + 回收 blob） */
let pdfWorker: Worker | null = null
let pdfWorkerBlobUrl: string | null = null

/**
 * 预置 pdfjs 的 worker。pdfjs v6 在 try 块外解构 GlobalWorkerOptions.workerSrc，
 * 没有 worker 时 getDocument 直接同步抛错 → 预览整体打不开。
 *
 * 走 workerPort 而不是 workerSrc：worker 源码以 ?raw 内联成 blob module worker
 * （pdf.worker.mjs 零静态依赖，不需要 pdfjs 的 CDN wrapper 二次 import()，
 * 也不用往 CSP 里加 file:/http 源）。必须是**真 worker**而不是主线程 fake worker：
 * ICC/wasm 取数用同步 XHR，Chromium 只在 worker 里允许给它设 responseType。
 */
async function ensurePdfWorker(mod: PdfJsModule): Promise<void> {
  if (pdfWorker) return
  const src = await import('pdfjs-dist/legacy/build/pdf.worker.mjs?raw')
  pdfWorkerBlobUrl = URL.createObjectURL(new Blob([src.default], { type: 'text/javascript' }))
  pdfWorker = new Worker(pdfWorkerBlobUrl, { type: 'module' })
  mod.GlobalWorkerOptions.workerPort = pdfWorker as unknown as Worker & { port?: never }
}
let pdfDoc: Awaited<ReturnType<PdfJsModule['getDocument']>['promise']> | null = null
let pdfLoadingTask: { destroy: () => Promise<void> } | null = null

const pdfCanvas = ref<HTMLCanvasElement | null>(null)
const pdfLoading = ref(false)
const pdfError = ref('')
const pdfPage = ref(1)
const pdfPageCount = ref(0)
// F-10：加密 PDF 在 pdf.js 回调里要密码，不把 PasswordException 直接甩给用户
const pdfNeedPassword = ref(false)
const pdfPassword = ref('')
const pdfPasswordError = ref('')
let pdfPasswordUpdate: ((password: string) => void) | null = null

// F-10：PDF 文本搜索 + 可选中文本（pdfjs getTextContent，不依赖额外 text layer）
const pdfQuery = ref('')
const pdfPageText = ref('')
const pdfShowText = ref(false)
const pdfSearched = ref(false)
const pdfMatches = ref<Array<{ page: number; snippet: string }>>([])
const pdfMatchIndex = ref(0)
let pdfSearchToken = 0

async function pdfTextOfPage(pageNumber: number): Promise<string> {
  if (!pdfDoc) return ''
  const page = await pdfDoc.getPage(pageNumber)
  const content = await page.getTextContent()
  return (content.items as Array<{ str?: string }>)
    .map((item) => item.str ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function searchPdf(): Promise<void> {
  const q = pdfQuery.value.trim()
  const token = ++pdfSearchToken
  pdfSearched.value = true
  pdfMatches.value = []
  pdfMatchIndex.value = 0
  if (!q || !pdfDoc) return
  const needle = q.toLowerCase()
  const maxPages = Math.min(pdfPageCount.value, 500)
  const matches: Array<{ page: number; snippet: string }> = []
  for (let p = 1; p <= maxPages; p++) {
    if (token !== pdfSearchToken || props.photo?.id == null) return
    let text = ''
    try {
      text = await pdfTextOfPage(p)
    } catch {
      // 文档被关闭/切换时停止，不把 pdfjs 的销毁异常抛到 UI
      if (token !== pdfSearchToken) return
      continue
    }
    let from = 0
    while (matches.length < 200) {
      const hit = text.toLowerCase().indexOf(needle, from)
      if (hit < 0) break
      const start = Math.max(0, hit - 24)
      matches.push({ page: p, snippet: text.slice(start, start + q.length + 48) })
      from = hit + Math.max(1, q.length)
    }
    if (matches.length >= 200) break
  }
  if (token !== pdfSearchToken) return
  pdfMatches.value = matches
  if (matches.length > 0) {
    pdfPage.value = matches[0].page
    await renderPdfPage()
  }
}

function gotoPdfMatch(delta: -1 | 1): void {
  if (pdfMatches.value.length === 0) return
  const count = pdfMatches.value.length
  pdfMatchIndex.value = (pdfMatchIndex.value + delta + count) % count
  const target = pdfMatches.value[pdfMatchIndex.value]
  if (target && target.page !== pdfPage.value) {
    pdfPage.value = target.page
    void renderPdfPage()
  }
}

function submitPdfPassword(): void {
  if (!pdfPasswordUpdate || !pdfPassword.value) return
  pdfPasswordError.value = ''
  pdfNeedPassword.value = false
  pdfLoading.value = true
  pdfPasswordUpdate(pdfPassword.value)
  pdfPassword.value = ''
}

/** 渲染当前页到 canvas（按视口等比缩放到长边 ≤ 1600）。
 *  串行化（审查 P3-53）：pdf.js 不允许并发渲染同一 canvas，快速翻页时
 *  旧实现并发 render 会抛错并显示「页面渲染失败」 */
let pdfRenderChain: Promise<void> = Promise.resolve()

function renderPdfPage(): Promise<void> {
  const run = pdfRenderChain.then(async () => {
    const canvas = pdfCanvas.value
    if (!canvas || !pdfDoc) return
    const pageNumber = pdfPage.value
    pdfLoading.value = true
    pdfError.value = ''
    try {
      const page = await pdfDoc.getPage(pageNumber)
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(1600 / Math.max(base.width, base.height), 2)
      const viewport = page.getViewport({ scale })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      if (pdfPage.value !== pageNumber) return
      const content = await page.getTextContent()
      pdfPageText.value = (content.items as Array<{ str?: string }>)
        .map((item) => item.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    } catch (err) {
      pdfError.value = `页面渲染失败：${(err as Error).message}`
    } finally {
      if (pdfPage.value === pageNumber) pdfLoading.value = false
    }
  })
  pdfRenderChain = run.catch(() => {})
  return run
}

function gotoPdfPage(delta: -1 | 1): void {
  const next = pdfPage.value + delta
  if (next < 1 || next > pdfPageCount.value) return
  pdfPage.value = next
  void renderPdfPage()
}

async function openPdf(): Promise<void> {
  await closePdf()
  pdfSearchToken++
  pdfQuery.value = ''
  pdfPageText.value = ''
  pdfSearched.value = false
  pdfMatches.value = []
  pdfMatchIndex.value = 0
  const p = props.photo
  if (!p) return
  pdfLoading.value = true
  pdfError.value = ''
  try {
    if (!pdfjsMod) pdfjsMod = await import('pdfjs-dist/legacy/build/pdf.mjs')
    await ensurePdfWorker(pdfjsMod)
    const url = `rawfile://${encodeMediaPath(p.filePath)}`
    // pdfres:// 协议（protocols.ts）暴露 pdfjs-dist 的辅助资源：缺了它们，
    // 含 CJK cmap/非嵌入标准字体的 PDF 预览缺字，JPEG2000/JBIG2 图像解不出。
    // useWorkerFetch 显式 true：pdfjs 默认只对 http(s) 判定为可 fetch，
    // false 时辅助资源会改走页面上下文的同步 XHR（拿不到 ICC/wasm）
    const task = pdfjsMod.getDocument({
      url,
      useWorkerFetch: true,
      cMapUrl: 'pdfres://cmaps/',
      standardFontDataUrl: 'pdfres://standard_fonts/',
      wasmUrl: 'pdfres://wasm/',
      iccUrl: 'pdfres://iccs/'
    })
    task.onPassword = (updatePassword, reason) => {
      pdfPasswordUpdate = updatePassword
      pdfNeedPassword.value = true
      pdfLoading.value = false
      pdfPasswordError.value = reason === 2 ? '密码错误，请重试' : ''
    }
    pdfLoadingTask = task
    pdfDoc = await task.promise
    pdfPageCount.value = pdfDoc.numPages
    pdfPage.value = 1
    await renderPdfPage()
  } catch (err) {
    pdfError.value = `PDF 打开失败：${(err as Error).message}`
  } finally {
    pdfLoading.value = false
  }
}

async function closePdf(): Promise<void> {
  try {
    await pdfLoadingTask?.destroy()
  } catch {
    /* ignore */
  }
  pdfLoadingTask = null
  pdfDoc = null
  // port 形态的 worker 不会被 pdfjs 回收（它只 terminate 自己 new出来的 #webWorker）
  if (pdfWorker) {
    pdfWorker.terminate()
    pdfWorker = null
  }
  if (pdfWorkerBlobUrl) {
    URL.revokeObjectURL(pdfWorkerBlobUrl)
    pdfWorkerBlobUrl = null
  }
  if (pdfjsMod) pdfjsMod.GlobalWorkerOptions.workerPort = null
  pdfPageCount.value = 0
  pdfPage.value = 1
  pdfError.value = ''
  pdfNeedPassword.value = false
  pdfPassword.value = ''
  pdfPasswordError.value = ''
  pdfPasswordUpdate = null
  // F-10：搜索/文本状态跟文档生命周期走，切文件不残留旧结果
  pdfSearchToken++
  pdfQuery.value = ''
  pdfPageText.value = ''
  pdfSearched.value = false
  pdfMatches.value = []
  pdfMatchIndex.value = 0
}

// 切照片 / 卸载时释放 PDF 文档
watch(
  [isPdf, () => props.photo?.id],
  async ([isPdfAsset]) => {
    if (!isPdfAsset) {
      await closePdf()
      return
    }
    await openPdf()
  },
  { immediate: true }
)

// —— 六期：书签 ——
const isBookmark = computed(() => props.photo?.kind === 'bookmark')
const bookmarkOfflineOpen = ref(false)
watch(
  () => props.photo?.id,
  () => {
    bookmarkOfflineOpen.value = false
  }
)

/** F-12：自定义封面；文件选择与缩放都在主进程完成，原图不动 */
// E-22：外部 AI 编辑器列表与执行状态
type ExternalEditor = {
  id: 'rembg' | 'upscale' | 'erase'
  name: string
  available: boolean
  hint: string
}
const externalOpen = ref(false)
const externalEditors = ref<ExternalEditor[]>([])
const externalBusy = ref(false)
const externalBusyId = ref<string | null>(null)
const externalMsg = ref('')

async function toggleExternalEditors(): Promise<void> {
  externalOpen.value = !externalOpen.value
  externalMsg.value = ''
  if (externalOpen.value) {
    try {
      externalEditors.value = await window.api.photos.listExternalEditors()
    } catch (err) {
      externalMsg.value = err instanceof Error ? err.message : String(err)
    }
  }
}

async function runExternal(id: ExternalEditor['id']): Promise<void> {
  if (!props.photo || externalBusy.value) return
  externalBusy.value = true
  externalBusyId.value = id
  externalMsg.value = ''
  try {
    const r = await window.api.photos.runExternalEdit(props.photo.id, id)
    if (r.ok) {
      externalMsg.value = '已生成新素材（标签：AI编辑）'
      emit('refresh')
    } else {
      externalMsg.value = r.error ?? '执行失败'
    }
  } catch (err) {
    externalMsg.value = err instanceof Error ? err.message : String(err)
  } finally {
    externalBusy.value = false
    externalBusyId.value = null
  }
}

async function chooseCustomThumbnail(): Promise<void> {
  if (!props.photo) return
  const r = await window.api.photos.chooseCustomThumbnail(props.photo.id)
  if (r.ok) {
    useToast().success('已设为自定义缩略图')
    emit('refresh')
  } else if (!r.canceled) {
    useToast().error('设置缩略图失败', { description: r.error })
  }
}

async function clearCustomThumbnail(): Promise<void> {
  if (!props.photo) return
  await window.api.photos.clearCustomThumbnail(props.photo.id)
  useToast().success('已恢复原图缩略图')
  emit('refresh')
}

// F-12：裁切封面（归一化框 → main 生成 custom.jpg + sidecar）
const cropOpen = ref(false)
const cropBusy = ref(false)
async function applyCropThumbnail(rect: CropRect): Promise<void> {
  if (!props.photo) return
  cropBusy.value = true
  try {
    const r = await window.api.photos.setCropThumbnail(props.photo.id, rect)
    if (!r.ok) {
      useToast().error('裁切封面失败', { description: r.error })
      return
    }
    cropOpen.value = false
    useToast().success('已按选区生成封面')
    emit('refresh')
  } catch (err) {
    useToast().error('裁切封面失败', { description: (err as Error).message })
  } finally {
    cropBusy.value = false
  }
}
const bookmarkTitle = computed(() =>
  (props.photo?.fileName ?? '').replace(/\.png$/i, '').replace(/^\d+_/, '')
)
function openBookmarkUrl(): void {
  const url = props.photo?.sourceUrl
  if (url) {
    void window.api.system
      .openExternal(url)
      .catch((err: unknown) =>
        useToast().error('打开链接失败', { description: (err as Error).message })
      )
  }
}

// —— 六期：反地理编码（城市标注，Nominatim + 缓存，失败静默） ——
const cityLabel = ref('')
watch(
  () => props.photo?.id,
  async () => {
    cityLabel.value = ''
    // 换照片后 <video> 因 :key 重建回到 1x，倍速标签需同步重置（审查发现）
    playbackRate.value = 1
    const p = props.photo
    // 合法坐标含 0（赤道/本初子午线），必须用 != null 而非真值判断（审查 B5）
    if (p?.latitude == null || p?.longitude == null) return
    const info = await window.api.photos.reverseGeocode(p.latitude, p.longitude).catch(() => null)
    if (info && props.photo?.id === p.id) cityLabel.value = info.city
  },
  { immediate: true }
)
/** 视频/音频播放地址（video:// 协议，protocols.ts 已注册） */
const mediaUrl = computed(() => {
  if (!props.photo) return ''
  return `video://${encodeMediaPath(props.photo.filePath)}`
})
// —— ⑤（Eagle 4.0）：字形表缺字检测（主进程 fontkit cmap） ——

const glyphGridOpen = ref(false)
const glyphScanning = ref(false)
const glyphScanError = ref('')
/** ASCII 可打印区 + CJK 统一表意文字前 2000 字抽样 */
const glyphChars = ref<string[]>([])
const glyphMissingSet = ref<Set<number>>(new Set())
const glyphMissingCount = computed(() => glyphMissingSet.value.size)

function buildGlyphChars(): string[] {
  const out: string[] = []
  for (let c = 0x20; c <= 0x7e; c++) out.push(String.fromCodePoint(c))
  for (let c = 0x4e00; c < 0x4e00 + 2000; c++) out.push(String.fromCodePoint(c))
  return out
}

function toggleGlyphGrid(): void {
  glyphGridOpen.value = !glyphGridOpen.value
  if (glyphGridOpen.value && glyphChars.value.length === 0) {
    glyphChars.value = buildGlyphChars()
    void scanMissingGlyphs()
  }
}

/** 缺字判定走主进程 fontkit 的 cmap：canvas 逐字绘制测不出来（见 fontGlyphs 注释） */
async function scanMissingGlyphs(): Promise<void> {
  const p = props.photo
  if (!p) return
  glyphScanning.value = true
  glyphScanError.value = ''
  glyphMissingSet.value = new Set()
  try {
    const chars = glyphChars.value
    const codePoints = chars.map((ch) => ch.codePointAt(0) ?? 0)
    const res = await window.api.photos.fontGlyphs(p.filePath, codePoints)
    // await 期间可能已切换素材：过期结果不得写进当前网格
    if (props.photo?.id !== p.id) return
    if (!res.ok) {
      glyphScanError.value = res.error
      return
    }
    const missing = new Set(res.missing)
    const hit = new Set<number>()
    codePoints.forEach((cp, i) => {
      if (missing.has(cp)) hit.add(i)
    })
    glyphMissingSet.value = hit
  } catch (err) {
    glyphScanError.value = (err as Error).message || '字形检测失败'
  } finally {
    glyphScanning.value = false
  }
}

const fontSampleStyle = ref<Record<string, string>>({})
const fontRealName = ref<string | null>(null)
/** F-06：可变字体轴（wght/wdth 等），非可变字体为空 */
interface FontAxis {
  tag: string
  name: string
  min: number
  default: number
  max: number
}
const fontAxes = ref<FontAxis[]>([])
const fontAxisValues = ref<Record<string, number>>({})
const fontVariationSettings = computed(() =>
  fontAxes.value.length
    ? fontAxes.value
        .map((axis) => `"${axis.tag}" ${fontAxisValues.value[axis.tag] ?? axis.default}`)
        .join(', ')
    : ''
)
const fontSampleFullStyle = computed<Record<string, string>>(() => ({
  ...fontSampleStyle.value,
  ...(fontVariationSettings.value ? { fontVariationSettings: fontVariationSettings.value } : {})
}))
/** F-05：null=检测中/无法判断，true/false=与系统字体库比对结果 */
const fontInstalled = ref<boolean | null>(null)
// F-06：样张自定义；字号/字重只影响主样张，字形表保持 15px 网格
const FONT_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const
const FONT_SAMPLE_PRESETS = [
  { label: '中文', text: '永远相信美好的事情即将发生' },
  { label: 'English', text: 'The quick brown fox jumps over the lazy dog.' },
  { label: '日本語', text: 'いろはにほへと ちりぬるを 色は匂へど' },
  { label: '한국어', text: '다람쥐 헌 쳇바퀴에 타고파' },
  { label: '符号', text: 'AaBbCc 0123 !@#$%&*()[]{}<>/\\|' }
] as const
const fontSampleText = ref('AaBbCc 0123 永远相信美好的事情即将发生')
const fontSampleSize = ref(48)
const fontWeight = ref(500)
const fontPreviewStyle = computed<Record<string, string>>(() => ({
  ...fontSampleFullStyle.value,
  fontSize: `${fontSampleSize.value}px`,
  fontWeight: String(fontWeight.value)
}))

function resetFontSample(): void {
  fontSampleText.value = 'AaBbCc 0123 永远相信美好的事情即将发生'
  fontSampleSize.value = 48
  fontWeight.value = 500
}
let lastFontFamily = ''

// 监听 photo id + 是否字体（审查修复：原只监听布尔值，两字体间切换不触发、样张错串）
watch(
  [isFontAsset, () => props.photo?.id],
  async ([isFont]) => {
    const photoIdAtStart = props.photo?.id
    // 审查修复：字形表结果按字体隔离——切换素材时重置，防止残留上一个字体的缺字集
    glyphGridOpen.value = false
    glyphChars.value = []
    glyphMissingSet.value = new Set()
    glyphScanError.value = ''
    fontAxes.value = []
    fontAxisValues.value = {}
    // 先释放上一个字体，避免 document.fonts 无限增长（审查修复：按 lastFamily 清理）
    if (lastFontFamily) {
      for (const f of Array.from(document.fonts)) {
        if (f.family === lastFontFamily) document.fonts.delete(f)
      }
      lastFontFamily = ''
    }
    if (!isFont || !props.photo) {
      fontSampleStyle.value = {}
      fontRealName.value = null
      fontInstalled.value = null
      return
    }
    // 真实字体名（fontkit）+ 系统安装态（F-05，主进程扫描结果缓存）
    fontInstalled.value = null
    const fontPhotoId = props.photo.id
    const fontPath = props.photo.filePath
    void (async () => {
      try {
        const info = await window.api.photos.fontInfo(fontPath)
        if (props.photo?.id !== fontPhotoId) return
        fontRealName.value =
          info?.subfamilyName && !/^regular$/i.test(info.subfamilyName)
            ? `${info.familyName} ${info.subfamilyName}`
            : (info?.familyName ?? null)
        fontAxes.value = info?.variationAxes ?? []
        fontAxisValues.value = Object.fromEntries(
          fontAxes.value.map((axis) => [axis.tag, axis.default])
        )
        if (!info?.familyName) return
        const families = await getInstalledFontFamilies()
        if (props.photo?.id !== fontPhotoId) return
        fontInstalled.value = isFamilyInstalled(families, info.familyName)
      } catch {
        if (props.photo?.id === fontPhotoId) fontInstalled.value = null
      }
    })()
    const url = `rawfile://${encodeMediaPath(props.photo.filePath)}`
    const family = `leaf-font-${props.photo.id}`
    try {
      const face = new FontFace(family, `url("${url}")`)
      await face.load()
      // await 期间可能已切换素材：过期结果直接丢弃（审查 P3-54），
      // 否则样张串字体且 lastFontFamily 指向旧字体造成泄漏
      if (props.photo?.id !== photoIdAtStart) {
        document.fonts.delete(face)
        return
      }
      document.fonts.add(face)
      lastFontFamily = family
      fontSampleStyle.value = { fontFamily: `"${family}", serif` }
    } catch (err) {
      console.error('字体加载失败:', err)
      fontSampleStyle.value = {}
    }
  },
  { immediate: true }
)

/** F-06：把所有可变轴恢复到字体默认值 */
function resetFontAxes(): void {
  fontAxisValues.value = Object.fromEntries(fontAxes.value.map((axis) => [axis.tag, axis.default]))
}

/** F-05：未安装时打开字体文件，交给系统字体查看器/安装器 */
async function installFont(): Promise<void> {
  if (!props.photo) return
  await window.api.system.openPath(props.photo.filePath)
}

/** 主按钮：按屏自动适配并设置；▾：展开策略菜单（菜单顶部说明会裁掉多少） */
const handleSetWallpaper = (): void => {
  if (!props.photo) return
  void wallpaper.set(props.photo)
}

const openWallpaperMenu = (x: number, y: number): void => {
  if (!props.photo) return
  void wallpaper.openMenu(props.photo, x, y)
}

/** PDF/AI 也归 kind='image'（要进缩略图与文档索引链路），但按位图设计的动作对它们无意义 */
const isRasterImage = computed(
  () => props.photo?.kind === 'image' && !/\.(pdf|ai)$/i.test(props.photo.fileName)
)

// —— F-13 A/B 对比：并排 / 叠加，叠加可调透明度 ——
const compareOn = ref(false)
const compareId = ref<string | null>(null)
const compareMode = ref<'split' | 'overlay'>('split')
const compareOpacity = ref(0.5)
const compareCandidates = computed(() =>
  props.photos.filter(
    (p) => p.id !== props.photo?.id && p.kind === 'image' && !/\.(pdf|ai)$/i.test(p.fileName)
  )
)
const comparePhoto = computed(
  () => compareCandidates.value.find((p) => p.id === compareId.value) ?? null
)

function compareUrl(p: Photo): string {
  return getImageUrl(p.filePath)
}

function cycleCompare(step: number): void {
  const list = compareCandidates.value
  if (list.length === 0) return
  const current = list.findIndex((p) => p.id === compareId.value)
  const next = (current + step + list.length) % list.length
  compareId.value = list[next]!.id
}

function toggleCompare(): void {
  if (compareOn.value) {
    compareOn.value = false
    return
  }
  if (!isRasterImage.value) return
  if (!comparePhoto.value) compareId.value = compareCandidates.value[0]?.id ?? null
  compareOn.value = comparePhoto.value !== null
}

watch(
  () => props.photo?.id,
  (id) => {
    if (!compareOn.value) return
    // 主图切到 B 时自动换一张候选，避免对比层瞬间失效
    if (compareId.value === id) compareId.value = compareCandidates.value[0]?.id ?? null
    if (!comparePhoto.value) compareOn.value = false
  }
)

const shortcutHint = computed((): string => {
  // 标注模式是左键语义完全不同的状态，提示直接换一套，免得还写着「翻页」误导
  if (annotationMode.value) {
    return '标注模式：拖拽圈注 · 点框改词 · 滚轮缩放 · Esc 退出'
  }
  if (isVideoInline.value) return '←→ 翻页 · ⇧←→ ±10 帧 · 空格 播放/暂停 · Esc 关闭'
  // 自然尺寸未知（SVG 无宽高 / 图未加载完）时不吹缩放能力
  const zoom = naturalKnown.value ? ' · 滚轮缩放 · 双击 100%' : ''
  return `←→ 翻页 · 空格/Esc 关闭 · F5 简报 · ⌘G 黑白${zoom}`
})

/** 文件级动作：网格右键菜单有，预览此前是死角（只能退出再回网格） */
function openMoreMenu(event: MouseEvent): void {
  if (!props.photo) return
  const items: Array<{ key: string; label?: string; divider?: boolean }> = []
  if (isRasterImage.value) {
    items.push({ key: 'find-similar', label: '找相似' })
    items.push({ key: 'wallpaper', label: '设为壁纸（按屏适配）' })
    items.push({ key: 'wallpaper-mode', label: '壁纸适配方式…' })
    items.push({ key: 'd0', divider: true })
  }
  items.push(
    { key: 'rename', label: '重命名…' },
    { key: 'xmp-read', label: '从 XMP 回读元数据' },
    { key: 'reveal', label: '在文件夹中显示' },
    { key: 'open', label: '用默认应用打开' },
    { key: 'copy-path', label: '复制文件路径' },
    { key: 'export', label: '导出…' },
    { key: 'd1', divider: true },
    { key: 'delete', label: '丢到回收站（仅移除记录）' }
  )
  openMenuAt(
    event.clientX,
    event.clientY,
    items,
    (key) => void onMorePick(key, { x: event.clientX, y: event.clientY })
  )
}

async function onMorePick(key: string, at: { x: number; y: number }): Promise<void> {
  const p = props.photo
  if (!p) return
  if (key === 'find-similar') emit('find-similar', p.id)
  else if (key === 'wallpaper') handleSetWallpaper()
  else if (key === 'wallpaper-mode') openWallpaperMenu(at.x, at.y)
  else if (key === 'rename') promptRename(p, p.fileName, '重命名')
  else if (key === 'xmp-read') {
    const r = await window.api.photos.applyXmpSidecars([p.id])
    if (r.updated > 0) {
      useToast().success('已从 XMP 回读元数据', {
        description: '评分、描述与关键词已合并；标签只增不删'
      })
      emit('refresh')
    } else if (r.missing > 0) {
      useToast().info('未找到同名 XMP', { description: '请确认原图旁有同名 .xmp 文件' })
    } else {
      useToast().error('XMP 回读失败', { description: '文件不可读或字段为空' })
    }
  } else if (key === 'reveal') actions.revealInFolder([p])
  else if (key === 'open') openWithSystemApp()
  else if (key === 'copy-path') {
    await window.api.photos.copyText(p.filePath)
    useToast().success('已复制文件路径')
  } else if (key === 'export') await actions.exportSelected([p.id])
  else if (key === 'delete') handleDelete()
}

const handleDelete = (): void => {
  if (!props.photo) return
  // D-008：原生 confirm → 应用内确认框（useDialogs，index.vue 挂载渲染）
  const { requestConfirm } = useDialogs()
  requestConfirm(
    '移除素材',
    `确定要从图片库中移除「${props.photo.fileName}」吗？\n\n注意：这只会从应用中移除记录（可在回收站恢复），不会删除您的本地文件。`,
    '移除',
    async () => {
      emit('delete', props.photo!.id)
    }
  )
}

const getImageUrl = (filePath: string): string => {
  // 使用 image:// 协议加载本地原图（预览场景需要全分辨率）
  // 逐段编码：# ? % 等不再被 Chromium 当 fragment/query 截断（审查 P2-32）
  return `image://${encodeMediaPath(filePath)}`
}

const PLACEHOLDER_SVG =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="800" height="600"%3E%3Crect fill="%23333" width="800" height="600"/%3E%3Ctext fill="%23999" font-family="sans-serif" font-size="24" x="50%25" y="50%25" text-anchor="middle" dy=".3em"%3E图片加载失败%3C/text%3E%3C/svg%3E'

/** 原图加载失败回退：PSD/TIFF 等格式 Chromium <img> 解不了原图，
 *  而缩略图管线（sharp / PSD 内嵌图提取）能正常出图——先退 1024 缩略图，
 *  仍失败才显示占位。image:// 因素材已删/HEIC 转换失败等 404 时同样受益。 */
const imgFailed = ref(false)
const thumbFallback = ref(false)
// F-15：超大图默认走 2048 缩略图，避免 Chromium 全分辨率解码把内存打满；
// 用户明确点“加载原图”才换 image://。
const fullResRequested = ref(false)
const oversizeImage = computed(() => {
  const p = props.photo
  if (!p || !isRasterImage.value) return false
  return shouldDownsamplePreview(p.width, p.height)
})

const previewSrc = computed(() => {
  if (imgFailed.value || !props.photo) return PLACEHOLDER_SVG
  if (thumbFallback.value) return `thumb://1024/${props.photo.id}`
  if (oversizeImage.value && !fullResRequested.value) return `thumb://2048/${props.photo.id}`
  return getImageUrl(props.photo.filePath)
})

const handleImageError = (): void => {
  if (!thumbFallback.value && props.photo?.thumbStatus === 1) {
    thumbFallback.value = true
    return
  }
  imgFailed.value = true
}

/** F-16：失败原因按已知状态分类，不再只显示“打不开” */
const previewFailureReason = computed(() => {
  const p = props.photo
  if (!p) return ''
  if (p.missingAt) return '原文件已被移动或删除（断链）。可用“复制路径”确认，或在库内重新定位。'
  if (p.thumbError) return `解码/缩略图失败：${p.thumbError}`
  const ext = fileExt.value.toLowerCase()
  if (['psd', 'tif', 'tiff', 'exr', 'tga', 'dpx', 'heic', 'heif'].includes(ext)) {
    return `Chromium 不能直接解码 .${ext} 原图；可尝试“重新生成缩略图”，或用系统应用打开。`
  }
  return '文件可能损坏、没有读取权限，或格式不被内置预览支持。'
})

async function retryFailedThumb(): Promise<void> {
  if (!props.photo) return
  try {
    await window.api.photos.reanalyzeAssets([props.photo.id], { thumbs: true })
    imgFailed.value = false
    thumbFallback.value = false
    useToast().success('已重新生成缩略图')
  } catch (e) {
    useToast().error('重新生成失败', { description: (e as Error).message })
  }
}

watch(
  () => props.photo?.id,
  () => {
    imgFailed.value = false
    thumbFallback.value = false
    fullResRequested.value = false
    nat.value = { w: 0, h: 0 }
    resetView()
  }
)

// —— 图片缩放与平移 ——
// 基准是「适应窗口」：小图允许放大铺满（上限 MAX_UPSCALE，再大就糊成一片），
// 大图按 contain 缩小；userZoom 在此基准上叠乘，1 = 适应。
const MAX_UPSCALE = 4
const MIN_USER_ZOOM = 0.2
const MAX_USER_ZOOM = 12

const stageEl = ref<HTMLElement | null>(null)
/** 实际加载资源的自然尺寸：缩略图兜底时与 photo.width/height 不一致，只信 img 元素 */
const nat = ref({ w: 0, h: 0 })
const stageSize = ref({ w: 0, h: 0 })
const userZoom = ref(1)
const pan = ref({ x: 0, y: 0 })
const panning = ref(false)

const naturalKnown = computed(
  () => nat.value.w > 0 && nat.value.h > 0 && stageSize.value.w > 0 && stageSize.value.h > 0
)
const fitScale = computed(() => {
  if (!naturalKnown.value) return 1
  return Math.min(stageSize.value.w / nat.value.w, stageSize.value.h / nat.value.h, MAX_UPSCALE)
})
const displayScale = computed(() => fitScale.value * userZoom.value)
const isFit = computed(() => userZoom.value === 1 && pan.value.x === 0 && pan.value.y === 0)
const isActualSize = computed(() => naturalKnown.value && Math.abs(displayScale.value - 1) < 0.005)
const canPan = computed(() => {
  if (!naturalKnown.value) return false
  return (
    nat.value.w * displayScale.value > stageSize.value.w + 1 ||
    nat.value.h * displayScale.value > stageSize.value.h + 1
  )
})
const imgStyle = computed(() => {
  if (!naturalKnown.value) return {}
  return {
    width: `${nat.value.w}px`,
    height: `${nat.value.h}px`,
    // translate 在 scale 之前 → 平移量按舞台像素计，不随缩放倍率放大
    transform: `translate(${pan.value.x}px, ${pan.value.y}px) scale(${displayScale.value})`
  }
})

function clampPan(): void {
  if (!naturalKnown.value) return
  const maxX = Math.max(0, (nat.value.w * displayScale.value - stageSize.value.w) / 2)
  const maxY = Math.max(0, (nat.value.h * displayScale.value - stageSize.value.h) / 2)
  pan.value = {
    x: Math.min(maxX, Math.max(-maxX, pan.value.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.value.y))
  }
}

function resetView(): void {
  userZoom.value = 1
  pan.value = { x: 0, y: 0 }
}

/** @param anchor 以舞台中心为原点的指针位置；给定则缩放到光标处，否则以中心缩放 */
function setUserZoom(next: number, anchor?: { x: number; y: number }): void {
  const clamped = Math.min(MAX_USER_ZOOM, Math.max(MIN_USER_ZOOM, next))
  if (clamped === userZoom.value) return
  if (anchor) {
    const ratio = clamped / userZoom.value
    pan.value = {
      x: anchor.x - (anchor.x - pan.value.x) * ratio,
      y: anchor.y - (anchor.y - pan.value.y) * ratio
    }
  }
  userZoom.value = clamped
  clampPan()
}

function onStageWheel(e: WheelEvent): void {
  if (!naturalKnown.value) return
  const rect = stageEl.value?.getBoundingClientRect()
  const anchor = rect
    ? { x: e.clientX - (rect.left + rect.width / 2), y: e.clientY - (rect.top + rect.height / 2) }
    : undefined
  // exp 让每格倍率恒定，且触控板捏合（ctrlKey+wheel）与滚轮共用一条曲线
  setUserZoom(userZoom.value * Math.exp(-e.deltaY * 0.0018), anchor)
}

function zoomBy(dir: 1 | -1): void {
  setUserZoom(userZoom.value * (dir > 0 ? 1.25 : 0.8))
}

function zoomToFit(): void {
  resetView()
}

function zoomToActualSize(): void {
  if (!naturalKnown.value) return
  setUserZoom(1 / fitScale.value)
}

/** 双击：适应 ⇄ 实际像素 */
function toggleActualSize(): void {
  if (isActualSize.value) zoomToFit()
  else zoomToActualSize()
}

function onImgLoad(e: Event): void {
  const el = e.target as HTMLImageElement | null
  if (!el?.naturalWidth) return
  nat.value = { w: el.naturalWidth, h: el.naturalHeight }
  resetView()
}

function onPanStart(e: MouseEvent): void {
  if (!canPan.value || e.button !== 0) return
  // 标注模式开着时左键归框选 overlay（它盖在 img 正上方），平移让路；滚轮缩放不受影响
  if (annotationMode.value) return
  const startX = e.clientX
  const startY = e.clientY
  const base = { ...pan.value }
  panning.value = true
  const onMove = (ev: MouseEvent): void => {
    pan.value = { x: base.x + (ev.clientX - startX), y: base.y + (ev.clientY - startY) }
    clampPan()
  }
  const onUp = (): void => {
    panning.value = false
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// 舞台尺寸变化（窗口缩放 / 信息面板高度变化）跟随重算；元素随分支切换重建
let stageObserver: ResizeObserver | null = null
watch(stageEl, (el) => {
  stageObserver?.disconnect()
  stageObserver = null
  if (!el) {
    stageSize.value = { w: 0, h: 0 }
    return
  }
  stageSize.value = { w: el.clientWidth, h: el.clientHeight }
  if (typeof ResizeObserver === 'undefined') return
  stageObserver = new ResizeObserver(() => {
    stageSize.value = { w: el.clientWidth, h: el.clientHeight }
    clampPan()
  })
  stageObserver.observe(el)
})

// —— P1 标注消费端：M1 框选（rect） / M2 时间点笔记（atMs） ——
// 列表加载/刷新收在 PhotoPreview（照检查器范式 watch photoId 重载），
// overlay 与刻度条的增删改直接调 window.api 后 emit/调用 loadAnnotations 回流。

/** 预览底图元素：overlay 贴位与换算都以它的 getBoundingClientRect 为准 */
const stageImgRef = ref<HTMLImageElement | null>(null)

const annotationMode = ref(false)
const annotations = ref<PhotoAnnotation[]>([])
const annotationOverlayRef = ref<{ cancelEditorIfOpen: () => boolean } | null>(null)

async function loadAnnotations(): Promise<void> {
  const id = props.photo?.id
  if (!id) {
    annotations.value = []
    return
  }
  try {
    const items = await window.api.annotations.list(id)
    // await 期间可能已切换素材：过期响应不得写进当前列表（审查 P2-16 同口径）
    if (props.photo?.id === id) annotations.value = items
  } catch {
    /* 读不到就当没有：标注加载失败不该盖掉整个预览（照检查器口径） */
  }
}
// 注意：这个 watch 放在本段末尾（紧邻下方）——immediate 回调引用 videoNoteOpen 等
// 后置 const，提前声明会踩 TDZ（setup 期间同步执行直接 ReferenceError）

// —— M2 · 视频时间点笔记 ——
// 09-26 刚修过 NaN clamp：时长一律「元素 duration 有限且 >0 才认」，否则退库里
// 探测值，再不行就 0——0 的语义是「不可用」，刻度不渲染、笔记键禁用，不硬造位置。
const videoDurationSec = ref(0)

// F-07：A/B 循环。A/B 都是绝对秒；≤30 秒片段在设 B 时自动开循环
const videoLoopStart = ref<number | null>(null)
const videoLoopEnd = ref<number | null>(null)
const videoAbEnabled = ref(false)
const VIDEO_AB_AUTO_LOOP_SEC = 30

const videoAbSpan = computed(() => {
  const a = videoLoopStart.value
  const b = videoLoopEnd.value
  return a != null && b != null && b > a ? b - a : null
})
const videoAbLoop = computed(() => videoAbEnabled.value && videoAbSpan.value != null)

function formatVideoTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = Math.floor(safe % 60)
  const tenths = Math.floor((safe % 1) * 10)
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}.${tenths}` : `${minutes}:${ss}.${tenths}`
}

function currentVideoTime(): number | null {
  const v = videoRef.value
  if (!v || !Number.isFinite(v.currentTime)) return null
  return Math.max(0, v.currentTime)
}

function setVideoLoopStart(): void {
  const t = currentVideoTime()
  if (t == null) return
  videoLoopStart.value = t
  if (videoLoopEnd.value != null && videoLoopEnd.value <= t) videoLoopEnd.value = null
  videoAbEnabled.value = false
}

function setVideoLoopEnd(): void {
  const t = currentVideoTime()
  const a = videoLoopStart.value
  if (t == null || a == null) return
  if (t <= a) {
    useToast().error('B 点需在 A 点之后', { description: '先把播放头移到 A 之后，再设终点' })
    return
  }
  videoLoopEnd.value = t
  videoAbEnabled.value = t - a <= VIDEO_AB_AUTO_LOOP_SEC
}

function clearVideoLoop(): void {
  videoLoopStart.value = null
  videoLoopEnd.value = null
  videoAbEnabled.value = false
}

function refreshVideoDuration(): void {
  const d = videoRef.value?.duration
  // typeof 收窄 + isFinite 双保险：undefined / NaN / Infinity 都进不了赋值分支
  if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
    videoDurationSec.value = d
    return
  }
  const db = (props.photo?.durationMs ?? 0) / 1000
  videoDurationSec.value = Number.isFinite(db) && db > 0 ? db : 0
}

function onVideoMeta(): void {
  refreshVideoDuration()
}

function onVideoTime(): void {
  // 元数据晚到时 timeupdate 先来：补一次时长探测
  if (!(videoDurationSec.value > 0)) refreshVideoDuration()
  // F-07：A/B 循环只在播放中回跳，暂停时拖到 B 之后不会被强行拉回
  const v = videoRef.value
  const a = videoLoopStart.value
  const b = videoLoopEnd.value
  if (v && videoAbLoop.value && a != null && b != null && !v.paused && v.currentTime >= b) {
    v.currentTime = a
  }
}

const videoNoteOpen = ref(false)
const videoNoteDraft = ref('')
const videoNoteBusy = ref(false)
const videoNoteInputRef = ref<HTMLInputElement | null>(null)

function openVideoNoteEditor(): void {
  if (!(videoDurationSec.value > 0)) return
  videoNoteDraft.value = ''
  videoNoteOpen.value = true
}

async function commitVideoNote(): Promise<void> {
  const p = props.photo
  const v = videoRef.value
  if (!p || !v || videoNoteBusy.value) return
  const body = videoNoteDraft.value.trim()
  if (!body) {
    videoNoteOpen.value = false
    return
  }
  const t = Number.isFinite(v.currentTime) ? Math.max(0, v.currentTime) : 0
  const check = normalizeAnnotationInput({ body, atMs: Math.round(t * 1000) })
  if (!check.ok) {
    useToast().error('笔记没存上', { description: check.error })
    return
  }
  videoNoteBusy.value = true
  try {
    const r = await window.api.annotations.create(p.id, check.value)
    if (!r.ok) {
      useToast().error('笔记没存上', { description: r.error ?? '保存失败' })
      return
    }
    videoNoteDraft.value = ''
    videoNoteOpen.value = false
    await loadAnnotations()
  } catch (error) {
    useToast().error('笔记没存上', { description: (error as Error).message })
  } finally {
    videoNoteBusy.value = false
  }
}

function seekVideoToMs(atMs: number): void {
  const v = videoRef.value
  if (!v) return
  // clamp 与 stepFrame 同口径：duration 没探到（NaN）时上界放开，下界钳 0
  const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity
  v.currentTime = Math.min(Math.max(0, atMs / 1000), duration)
}

// —— M2 · 音频时间点笔记（AudioPlayer 最小增补了 getTimeSec / seekToSec）——
const audioDurationSec = computed(() => {
  const db = (props.photo?.durationMs ?? 0) / 1000
  return Number.isFinite(db) && db > 0 ? db : 0
})

const audioNoteOpen = ref(false)
const audioNoteDraft = ref('')
const audioNoteBusy = ref(false)
const audioNoteInputRef = ref<HTMLInputElement | null>(null)

function openAudioNoteEditor(): void {
  if (!(audioDurationSec.value > 0)) return
  audioNoteDraft.value = ''
  audioNoteOpen.value = true
}

async function commitAudioNote(): Promise<void> {
  const p = props.photo
  if (!p || audioNoteBusy.value) return
  const body = audioNoteDraft.value.trim()
  if (!body) {
    audioNoteOpen.value = false
    return
  }
  const atMs = Math.round(Math.max(0, audioPlayerRef.value?.getTimeSec() ?? 0) * 1000)
  const check = normalizeAnnotationInput({ body, atMs })
  if (!check.ok) {
    useToast().error('笔记没存上', { description: check.error })
    return
  }
  audioNoteBusy.value = true
  try {
    const r = await window.api.annotations.create(p.id, check.value)
    if (!r.ok) {
      useToast().error('笔记没存上', { description: r.error ?? '保存失败' })
      return
    }
    audioNoteDraft.value = ''
    audioNoteOpen.value = false
    await loadAnnotations()
  } catch (error) {
    useToast().error('笔记没存上', { description: (error as Error).message })
  } finally {
    audioNoteBusy.value = false
  }
}

function seekAudioToMs(atMs: number): void {
  audioPlayerRef.value?.seekToSec(atMs / 1000)
}

/** 谓词收窄：atMs 一定有值，模板里不必 `!`（TS 不跟丢） */
const videoAtMsAnnotations = computed(() =>
  annotations.value.filter((a): a is PhotoAnnotation & { atMs: number } => a.atMs !== undefined)
)
const audioAtMsAnnotations = computed(() =>
  annotations.value.filter((a): a is PhotoAnnotation & { atMs: number } => a.atMs !== undefined)
)

// 换素材：列表重载；时间点输入框与视频时长都是旧素材的残留，一并清掉
watch(
  () => props.photo?.id,
  () => {
    annotations.value = []
    videoNoteOpen.value = false
    audioNoteOpen.value = false
    videoDurationSec.value = 0
    clearVideoLoop()
    void loadAnnotations()
  },
  { immediate: true }
)

// 时间点输入框弹出即聚焦，省一次点击
watch([videoNoteOpen, audioNoteOpen], async ([v, a]) => {
  if (!v && !a) return
  await nextTick()
  ;(v ? videoNoteInputRef.value : audioNoteInputRef.value)?.focus()
})

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
}

const formatDate = (timestamp: number): string => {
  const date = new Date(timestamp)
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/** 底部常驻的那一行元数据摘要：尺寸 · 大小 · 格式 · 时间（完整信息与 EXIF 收在 ⓘ 之后） */
const metaLine = computed((): string => {
  const p = props.photo
  if (!p) return ''
  const bits: string[] = []
  if (p.width && p.height) bits.push(`${p.width}×${p.height}`)
  bits.push(formatFileSize(p.fileSize))
  const ext = p.fileName.includes('.') ? (p.fileName.split('.').pop() as string).toUpperCase() : ''
  if (ext) bits.push(ext)
  bits.push(formatDate(p.takenAt ?? p.createdAt))
  return bits.join(' · ')
})
</script>

<style scoped>
.photo-preview {
  backdrop-filter: blur(10px);
}
/* 顶栏是 48px 高的 -webkit-app-region: drag 条，而本外框 p-5 让工具栏落在 y=20..52：
   ✕ 的命中点正落在拖拽带里——那段区域不向页面派发 mousemove/点击，鼠标停在上面
   既唤不醒淡出的外框、点击也被当成拖窗，表现就是「只有左上角那个键点了没反应」。
   app-region 不继承，必须连子元素一起声明 no-drag */
.photo-preview,
.photo-preview * {
  -webkit-app-region: no-drag;
}

/* 预览条的图标键：Eagle 的预览顶栏是 32px 纯图标，不放带文字的按钮 */
.pv-icon {
  @apply flex size-8 shrink-0 items-center justify-center rounded-md text-white/70 transition-colors duration-fast hover:bg-white/15 hover:text-white;
}
.pv-icon:disabled {
  @apply cursor-not-allowed opacity-30 hover:bg-transparent;
}
/* 状态类只能写成 .pv-icon.x 并排在后面：scoped 会把 .pv-icon 编译成
   .pv-icon[data-v-*]（0-2-0），同元素上直接挂 Tailwind 工具类（0-1-0）永远压不过它
   ——收藏点亮不变琥珀色、小键 size 不生效都是这个原因 */
.pv-icon.is-fav {
  @apply text-amber-400;
}
.pv-icon.is-on {
  @apply bg-white/20 text-white;
}
.pv-icon--sm {
  @apply size-6;
}
.pv-hud {
  @apply flex size-6 items-center justify-center rounded text-white/85 transition-colors hover:bg-white/15;
}
/* 边缘翻页键：平时透明，指针进入侧边带即浮现（要命中键必然先经过带，浮现与点击同时发生） */
.pv-edge {
  @apply pointer-events-auto flex size-10 items-center justify-center rounded-full bg-black/45 text-white/75 opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100 hover:bg-black/70 hover:text-white;
}
/* 注释框随内容自增高（Chromium ≥123 的 field-sizing），rows=1 是初始高度 */
.pv-note {
  @apply border border-transparent;
  field-sizing: content;
  max-height: 5.5rem;
  resize: none;
}
.pv-note:focus {
  @apply border-white/20;
}
/* 快捷键提示只在建框时浮一次，不常驻占掉工具栏一整列 */
.pv-hint {
  animation: pv-hint-fade 5s ease-out forwards;
}
@keyframes pv-hint-fade {
  0%,
  60% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

/* F4：Markdown 预览排版（v-html 内容需 :deep 穿透 scoped）。
   颜色一律走语义 token：这里曾写 bg-white + text-gray-800，而 --gray-800 在暗色端
   被 tokens.css 反转成浅灰前景（#d5dae1），于是白底配近白字、整篇像蒙了层灰 */
.leaf-md :deep(h1),
.leaf-md :deep(h2),
.leaf-md :deep(h3),
.leaf-md :deep(h4),
.leaf-md :deep(h5),
.leaf-md :deep(h6) {
  color: var(--text-primary);
  font-weight: 700;
  line-height: 1.3;
}
.leaf-md :deep(h1) {
  font-size: 1.6em;
  margin: 0.8em 0 0.5em;
}
.leaf-md :deep(h2) {
  font-size: 1.35em;
  margin: 0.9em 0 0.45em;
}
.leaf-md :deep(h3) {
  font-size: 1.15em;
  font-weight: 600;
  margin: 0.8em 0 0.4em;
}
/* h4~h6 此前没有规则，被 Tailwind preflight 拍平成正文大小，读起来像丢了层级 */
.leaf-md :deep(h4) {
  font-size: 1.05em;
  font-weight: 600;
  margin: 0.7em 0 0.35em;
}
.leaf-md :deep(h5),
.leaf-md :deep(h6) {
  font-size: 1em;
  font-weight: 600;
  margin: 0.6em 0 0.3em;
  color: var(--text-secondary);
}
.leaf-md :deep(p) {
  margin: 0.5em 0;
}
.leaf-md :deep(ul),
.leaf-md :deep(ol) {
  padding-left: 1.4em;
  margin: 0.5em 0;
}
.leaf-md :deep(ul) {
  list-style: disc;
}
.leaf-md :deep(ol) {
  list-style: decimal;
}
.leaf-md :deep(li) {
  margin: 0.2em 0;
}
.leaf-md :deep(li)::marker {
  color: var(--text-muted);
}
.leaf-md :deep(strong) {
  font-weight: 650;
  color: var(--text-primary);
}
.leaf-md :deep(hr) {
  margin: 1.1em 0;
  border: 0;
  border-top: 1px solid var(--border-subtle);
}
.leaf-md :deep(blockquote) {
  border-left: 3px solid var(--border-default);
  padding-left: 0.8em;
  margin: 0.6em 0;
  color: var(--text-secondary);
}
.leaf-md :deep(code) {
  background: var(--surface-hover);
  border-radius: 4px;
  padding: 0.1em 0.35em;
  font-size: 0.9em;
  font-family: var(--font-mono);
}
.leaf-md :deep(pre) {
  background: var(--surface-0);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  padding: 0.9em 1.1em;
  overflow-x: auto;
  margin: 0.6em 0;
  line-height: 1.55;
}
.leaf-md :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
}
.leaf-md :deep(a) {
  color: var(--text-brand);
  text-decoration: underline;
}
.leaf-md :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
/* 宽表格横向滚，不把卡片撑破 */
.leaf-md :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 0.6em 0;
}
.leaf-md :deep(th),
.leaf-md :deep(td) {
  border: 1px solid var(--border-subtle);
  padding: 0.35em 0.7em;
  text-align: left;
}
.leaf-md :deep(th) {
  background: var(--surface-hover);
  font-weight: 600;
  color: var(--text-primary);
}
/* GFM 任务列表：markdown-it 输出的是 disabled checkbox */
.leaf-md :deep(li input[type='checkbox']) {
  margin-right: 0.4em;
  accent-color: var(--brand-500);
}
/* highlight.js token 配色：只用既有语义色，不新增 hex */
.leaf-md :deep(.hljs-comment),
.leaf-md :deep(.hljs-quote) {
  color: var(--text-muted);
  font-style: italic;
}
.leaf-md :deep(.hljs-keyword),
.leaf-md :deep(.hljs-selector-tag),
.leaf-md :deep(.hljs-doctag) {
  color: var(--brand-500);
}
.leaf-md :deep(.hljs-string),
.leaf-md :deep(.hljs-regexp),
.leaf-md :deep(.hljs-addition) {
  color: var(--color-success);
}
.leaf-md :deep(.hljs-number),
.leaf-md :deep(.hljs-literal),
.leaf-md :deep(.hljs-symbol),
.leaf-md :deep(.hljs-bullet) {
  color: var(--color-warning);
}
.leaf-md :deep(.hljs-title),
.leaf-md :deep(.hljs-section),
.leaf-md :deep(.hljs-name) {
  color: var(--text-primary);
  font-weight: 600;
}
.leaf-md :deep(.hljs-type),
.leaf-md :deep(.hljs-class .hljs-title),
.leaf-md :deep(.hljs-built_in) {
  color: var(--color-info);
}
.leaf-md :deep(.hljs-attr),
.leaf-md :deep(.hljs-attribute),
.leaf-md :deep(.hljs-variable),
.leaf-md :deep(.hljs-property) {
  color: var(--accent-500);
}
.leaf-md :deep(.hljs-meta),
.leaf-md :deep(.hljs-deletion) {
  color: var(--text-tertiary);
}
.leaf-md :deep(.hljs-emphasis) {
  font-style: italic;
}
.leaf-md :deep(.hljs-strong) {
  font-weight: 650;
}
</style>
