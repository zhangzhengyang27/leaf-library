import { app, BrowserWindow, dialog } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
// 数据存储实例
import { tagStore, preferencesStore, photoStore } from './stores'
// IPC 处理器
import {
  registerNotificationIpcHandlers,
  registerPhotoIpcHandlers,
  registerPreferencesIpcHandlers,
  registerTagIpcHandlers,
  registerAutoUpdateIpcHandlers,
  registerSystemInfoIpcHandlers,
  registerLogIpcHandlers,
  registerPlatformIpcHandlers,
  registerClipServerIpcHandlers,
  registerDeepSeekIpcHandlers,
  registerWallpaperIpcHandlers,
  registerLibrariesIpcHandlers,
  registerLibraryHealthIpcHandlers,
  registerWatchedFoldersIpcHandlers,
  registerClipboardWatchIpcHandlers,
  registerStorageIpcHandlers,
  registerBackupIpcHandlers,
  registerVectorsIpcHandlers,
  registerSearchIpcHandlers,
  registerEditIpcHandlers,
  registerMediaIpcHandlers,
  registerAnnotationIpcHandlers,
  registerPluginsIpcHandlers,
  registerScreenshotIpcHandlers,
  registerShortcutIpcHandlers,
  registerVideoIpcHandlers,
  registerPresenterIpcHandlers,
  registerLibraryMigrationIpcHandlers,
  registerTaskIpcHandlers,
  registerDisplayIpcHandlers,
  registerProxyIpcHandlers,
  registerMiniBrowserIpcHandlers
} from './ipc'
// 主进程模块
import {
  closeAllCaptureWindows,
  createAppWindow,
  createTray,
  installAppMenu,
  registerProtocols,
  registerDeepLinkHandlers,
  registerFileOpenHandlers,
  registerGlobalShortcutIpc,
  reapplyGlobalShortcuts,
  unregisterGlobalShortcuts,
  restorePinWindows,
  reapplyScreenshotShortcut,
  unregisterScreenshotShortcut
} from './modules'
import { dbPathOf, ensureRegistry, getActiveLibrary } from './modules/libraryRegistry'
// dev 下 dock 显示 Electron 默认图标（打包态由 build/icon.icns 提供），这里补设
import dockIconPath from '../../resources/icon.png?asset'
import { assetPath } from './utils/assetPath'
import { isValidWindowRoute } from './utils/windowRoute'
// SQLite 单例
import { database, installDatabase, setDatabasePath, uninstallDatabase } from './db/database'
import { installAppDatabase, uninstallAppDatabase } from './db/appDatabase'
import { registerFrondIpcHandlers } from './frond/ipc'
import { disposeFrondLauncher, initFrondLauncher } from './frond/ipc/launcher'
import { stopAllMcpServers } from './frond/services/mcp/store'
import { closeAllFloatingNotes } from './frond/windows/FloatingNoteWindowManager'
import { disposeMiniTimerWindow } from './frond/windows/MiniTimerWindowManager'
import { pomodoroRuntimeService } from './frond/services/PomodoroRuntimeService'
import { focusShieldService } from './frond/services/FocusShieldService'
import { calendarService } from './frond/services/CalendarService'
import { hyperKeyService, readHyperKeyConfig } from './frond/modules/hyperKey'
import { textExpansion } from './frond/modules/textExpansion'
import { startAutomationEngine, stopAutomationEngine } from './frond/services/AutomationService'
import { disposeDevWatchers, syncDevWatchers } from './frond/services/PluginDevService'
import { pluginMarketService } from './frond/services/PluginMarketService'
import { pluginRegistryService } from './frond/services/PluginRegistryService'
import { disposePluginWindows } from './frond/windows/PluginWindowManager'
import {
  disposeFrondReminderScheduler,
  initFrondReminderScheduler
} from './frond/services/FrondReminderScheduler'
import { openDatabaseWithRecovery } from './db/startupRecovery'
import { log, installGlobalLogHandlers, installConsoleBridge } from './services/LogService'
import { initShortcutConfig } from './modules/shortcutConfig'
import { initDisplayConfig } from './modules/displayConfig'
import { applyProxyConfig, initProxyConfig } from './modules/proxyConfig'
import { miniBrowserService } from './services/MiniBrowserService'
import { markStartup, startupSummary } from './services/StartupMetrics'
import { databaseHealthService } from './services/DatabaseHealthService'
// 素材库处理管线（缩略图/EXIF/哈希/主色）
import { AssetProcessingService } from './services/AssetProcessingService'
import { getThumbnailService } from './services/ThumbnailService'
import { logFormatCapability } from './utils/formatCapability'
import { setAssetProcessingRef } from './services/assetProcessingRef'
import { getClipServer } from './services/ClipServer'
import { watchedFoldersService } from './services/WatchedFoldersService'
import { screenshotService } from './services/ScreenshotService'
import { photoRepository } from './db/repos/PhotoRepository'
import { join } from 'node:path'

import { safeHandle } from './ipc/utils'
// K-09：electron-builder portable 目标会注入 PORTABLE_EXECUTABLE_DIR。
// 便携版把 userData（DB/缩略图/备份/密钥）放到 exe 同目录的 LeafData，随 U 盘一起带走；
// 安装版不受影响。必须在 app ready 前设置，且早于任何 app.getPath('userData') 调用。
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', join(process.env.PORTABLE_EXECUTABLE_DIR, 'LeafData'))
}

// 色彩管理：Chromium 的 --force-color-profile 只在 ready 前生效，
// 因此必须在任何窗口创建前读取 userData/display.json 并注入命令行开关。
const initialDisplayColorProfile = initDisplayConfig(
  join(app.getPath('userData'), 'display.json'),
  (key, value) => app.commandLine.appendSwitch(key, value)
)
// 网络代理：用户级配置，ready 后应用到默认会话与迷你浏览器（Node 全局 fetch 不经过该代理栈）
initProxyConfig(join(app.getPath('userData'), 'proxy.json'))

let mainWindow: BrowserWindow | null = null

// 素材库后台处理服务（installDatabase 后创建）
let assetProcessing: AssetProcessingService | null = null

// 全局异常兜底：console 留痕 + 落 LogService（旧实现只 console.error，
// 用户机器上的崩溃主进程日志永远收不到；installGlobalLogHandlers 是补充监听，不冲突）。
// 致命错误分级（审查 P3-26）：60s 窗口内 uncaughtException 连续 ≥3 次，
// 说明进程已带伤运行（DB 写入中途异常等），提示用户并主动退出而非静默腐烂
let uncaughtCount = 0
let uncaughtWindowStart = Date.now()
process.on('uncaughtException', (error) => {
  console.error('[Main] Uncaught Exception:', error)
  log.error('main', `uncaughtException: ${error.message}`, error)
  const now = Date.now()
  if (now - uncaughtWindowStart > 60_000) {
    uncaughtWindowStart = now
    uncaughtCount = 0
  }
  uncaughtCount += 1
  if (uncaughtCount >= 3 && app.isReady()) {
    dialog.showErrorBox(
      'Leaf 遇到连续错误',
      '应用遇到连续内部错误，即将退出。请重新启动；若反复出现，请导出日志反馈。'
    )
    app.quit()
  }
})
process.on('unhandledRejection', (reason) => {
  console.error('[Main] Unhandled Rejection:', reason)
  log.error('main', `unhandledRejection: ${String(reason)}`, reason)
})
installGlobalLogHandlers()
installConsoleBridge()

// 抑制 macOS 输入法相关的警告（需要在应用启动前设置）
if (process.platform === 'darwin') {
  const originalWrite = process.stderr.write.bind(process.stderr)
  process.stderr.write = ((
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | ((err?: Error) => void),
    callback?: (err?: Error) => void
  ): boolean => {
    if (typeof chunk === 'string' && chunk.includes('IMKCFRunLoopWakeUpReliable')) {
      return true
    }
    return originalWrite(chunk, encoding as never, callback as never)
  }) as typeof process.stderr.write
}

// leaf:// 深链：监听器必须挂在模块加载期——macOS 冷启动时 open-url 可能在
// whenReady 兑现之前就到，晚一步这条链接就永远丢了
registerDeepLinkHandlers(() => mainWindow)
// K-05：macOS 的 open-file 冷启动可能早于 ready，必须在这里就挂监听
registerFileOpenHandlers(() => mainWindow)

// D-013：单实例锁（重复启动聚焦已有窗口）
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = mainWindow ?? BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    } else {
      // darwin 常驻托盘、窗口全关后再次启动（审查 P3-25）：
      // 旧实现什么都不做，用户以为启动失败；重建主窗口与 activate 行为对齐
      mainWindow = createAppWindow()
      // 与 whenReady / activate 两处一致：关窗必须清空，否则下面的
      // mainWindow?.webContents.send 会对已销毁实例抛 Object has been destroyed
      mainWindow.on('closed', () => {
        mainWindow = null
      })
    }
  })

  app.whenReady().then(async () => {
    markStartup('app-ready')
    log.info('startup', `display color profile: ${initialDisplayColorProfile}`)
    // 注册协议（image:// thumb:// rawfile:// video://）
    registerProtocols()
    // G-14：全局搜索/快速导入快捷键（默认关闭，按落盘配置注册）
    registerGlobalShortcutIpc()
    reapplyGlobalShortcuts()

    // dev 补 dock 图标：macOS 26 砍了 dock 私有 API——NativeImage 形态静默失效（electron#47327），
    // 路径字符串形态在 Electron 44 可用（zhiye 同款实证）。打包态走 icns 不需要。
    if (process.platform === 'darwin' && !app.isPackaged) {
      try {
        app.dock?.setIcon(assetPath(dockIconPath, __dirname))
      } catch (e) {
        console.warn('[dock] setIcon failed:', e)
      }
    }

    // 格式能力探测：把 sharp 真实解码面写进日志，白名单与解码通道脱节时显形
    logFormatCapability()

    // D-013 多资源库：先解析激活库（首启把 userData 登记为默认库），再按其路径开库
    ensureRegistry()
    setDatabasePath(dbPathOf(getActiveLibrary()))

    // D-012 原生菜单（资源库子菜单依赖注册表就绪）
    // G-02：先读 shortcuts.json 再建菜单，菜单加速键以配置为准
    initShortcutConfig(join(app.getPath('userData'), 'shortcuts.json'))
    installAppMenu()

    // 初始化 SQLite 数据库（最早：service 层后面要拿 handle）
    // I-05：打开/迁移失败时给“用最近启动快照恢复 / 打开备份目录 / 退出”自助路径，
    // 不再让 whenReady 静默 reject。
    let dbStartError: Error | null = null
    try {
      installDatabase()
    } catch (e) {
      dbStartError = e as Error
    }
    if (dbStartError) {
      const recovery = await openDatabaseWithRecovery({
        open: installDatabase,
        dbPath: database.resolvePath(),
        userDataDir: app.getPath('userData'),
        error: dbStartError
      })
      if (!recovery.ok) {
        app.quit()
        return
      }
    }
    markStartup('db-ready')

    // Leaf × Frond：应用域数据库（leaf-app.db），与素材库库文件分离；
    // 失败不阻断素材库主流程，Frond IPC 会以明确错误返回给调用方
    try {
      installAppDatabase()
      log.info('startup', `app database ready: ${join(app.getPath('userData'), 'leaf-app.db')}`)
    } catch (error) {
      log.error('startup', '应用域数据库初始化失败', error)
    }
    try {
      log.loadTelemetryMode()
    } catch {
      /* ignore */
    }
    // H-10：60s 后跑月度 quick_check，失败通知；之后每 6h 复查是否满 30 天
    databaseHealthService.start()

    // 素材库后台处理管线：创建后恢复未完成的处理任务（断点续跑）
    assetProcessing = new AssetProcessingService({
      photos: photoRepository,
      thumbs: getThumbnailService(),
      notify: (p) => {
        mainWindow?.webContents.send('photos:processing', p)
      }
    })
    setAssetProcessingRef(assetProcessing)
    assetProcessing.bindPowerSource()

    // 浏览器剪藏服务与未完成处理任务在窗口创建后再启动（H-08：不抢首屏）

    electronApp.setAppUserModelId('com.leaf.library')

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    // 注册所有 IPC 处理器（模块化）
    registerFrondIpcHandlers()
    registerNotificationIpcHandlers()
    registerShortcutIpcHandlers()
    registerVideoIpcHandlers()
    registerPresenterIpcHandlers()
    registerLibraryMigrationIpcHandlers()
    registerTaskIpcHandlers()
    registerDisplayIpcHandlers()
    registerProxyIpcHandlers()
    registerMiniBrowserIpcHandlers()
    registerTagIpcHandlers(tagStore)
    registerPreferencesIpcHandlers(preferencesStore)
    registerPhotoIpcHandlers(
      () => mainWindow,
      photoStore,
      () => assetProcessing
    )
    registerAutoUpdateIpcHandlers()
    registerSystemInfoIpcHandlers()
    registerLogIpcHandlers()
    registerPlatformIpcHandlers(() => mainWindow)
    registerClipServerIpcHandlers()
    registerDeepSeekIpcHandlers(() => mainWindow)
    registerWallpaperIpcHandlers()
    registerLibrariesIpcHandlers()
    registerLibraryHealthIpcHandlers()
    registerWatchedFoldersIpcHandlers()
    registerPluginsIpcHandlers(() => mainWindow)
    registerScreenshotIpcHandlers(() => mainWindow)
    reapplyScreenshotShortcut()

    // 阶段 4.4：监控文件夹自动导入（偏好存各库 pref_preferences，切库 relaunch 后自动恢复）
    watchedFoldersService.init()

    // F8：剪贴板常驻监听（按偏好自启动；开关读写走 clipboardWatch:* 通道）
    registerClipboardWatchIpcHandlers()

    // F11：库存储模式 / 断链扫描（注册后 3s 静默扫描一次）
    registerStorageIpcHandlers()

    // F16：库定时备份（注册即挂到期检查；开关关闭时定时器不启动）
    registerBackupIpcHandlers(() => mainWindow)

    // G1：图像向量档（状态/下载/建索引/找相似/文搜图）
    registerVectorsIpcHandlers()

    // 中文分词取词（词典只在主进程一份，渲染层来这儿取同一套词）
    registerSearchIpcHandlers()

    // P1：图片就地编辑（旋转/翻转，编辑前先收库内副本）
    registerEditIpcHandlers()

    // P1：视频同目录字幕轨
    registerMediaIpcHandlers()

    // P1：标注 comments[]（存储 + 校验在 @shared/annotations 一份）
    registerAnnotationIpcHandlers()

    // 003：后台分批回填缺失的文件系统时间（低优先级，逐批让出事件循环）
    // 十五轮 A1：同循环顺带回填 file_size=0 的存量行；A2 补齐缺失宽高；完成后通知渲染层刷新
    // （启动时渲染层先于回填加载，存量库首启会短暂显示 0 KB / —）
    // 代码审查 P1：保存 timer 句柄，will-quit 时可终止
    let backfillTimer: NodeJS.Timeout | null = null
    let backfillHadWork = false
    const backfillFileDatesLoop = (): void => {
      void (async () => {
        try {
          const dates = photoRepository.backfillFileDates(200)
          const sizes = photoRepository.backfillFileSizes(200)
          const dims = (await assetProcessing?.backfillMissingDimensions(100)) ?? 0
          // 022：存量视频的实测帧率（逐帧步进用）；每张一次 ffmpeg -i，批次给得小
          const fps = (await assetProcessing?.backfillMissingFps(50)) ?? 0
          if (dates + sizes + dims + fps > 0) {
            backfillHadWork = true
            backfillTimer = setTimeout(backfillFileDatesLoop, 250)
          } else {
            if (backfillHadWork && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('photos:backfilled')
            }
            backfillHadWork = false
            backfillTimer = null
          }
        } catch (error) {
          console.error('[Main] backfillFileDates:', error)
          backfillTimer = null
        }
      })()
    }
    setTimeout(backfillFileDatesLoop, 3000)

    // 创建新窗口 IPC 处理
    markStartup('ipc-ready')
    safeHandle('create-new-window', (_event, route: unknown) => {
      if (!isValidWindowRoute(route)) throw new Error('无效的窗口路由')
      createAppWindow(route)
      return true
    })

    // 代理设置必须在创建窗口与后台联网服务前应用（默认会话 + 迷你浏览器分区）
    try {
      await applyProxyConfig()
    } catch (error) {
      log.warn('startup', 'apply proxy config failed', error)
    }

    mainWindow = createAppWindow()
    markStartup('window-created')

    // H-08：首屏之后再启动剪藏服务与断点续跑，避免与窗口加载抢主进程
    setTimeout(() => {
      void import('./services/ClipServer')
        .then(({ getClipServer }) => getClipServer().start())
        .catch((error) => console.error('[Main] ClipServer 启动失败:', error))
      void assetProcessing?.recoverPending().catch((error) => {
        console.error('[Main] 素材处理恢复失败:', error)
      })
    }, 0)

    mainWindow?.webContents.once('did-finish-load', () => {
      markStartup('renderer-loaded')
      log.info('startup', startupSummary())
    })

    mainWindow.on('closed', () => {
      mainWindow = null
    })

    // 确保主窗口显示（如果 ready-to-show 事件没有触发）
    if (mainWindow) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
          console.log('强制显示主窗口')
          mainWindow.show()
          mainWindow.focus()
        }
      }, 500)
    }

    // D-013：托盘（darwin 常驻；win/linux 亦创建，供快速唤起）
    // 番茄钟主进程运行态（托盘 / 迷你悬浮窗 / 护盾）需在 createTray 前初始化
    pomodoroRuntimeService.init()
    focusShieldService.init()
    calendarService.init()
    startAutomationEngine()
    // D-035：首次启动/升级时把随包内置启动器插件播种到 userData/launcher-plugins
    try {
      pluginRegistryService.list(true)
    } catch (error) {
      console.error('[Main] 内置启动器插件初始化失败:', error)
    }
    syncDevWatchers()
    pluginMarketService.startAutoUpdate()
    createTray()

    // Leaf × Frond：胶囊启动器全局快捷键（shortcuts.json 的 launcher 项）
    initFrondLauncher()
    initFrondReminderScheduler()
    // Hyper Key（macOS）：启用态在启动时重申系统重映射（不持久化 LaunchAgent）
    if (process.platform === 'darwin' && readHyperKeyConfig().enabled) {
      void hyperKeyService.enable().catch((error) => {
        console.warn('[HyperKey] 启动重申失败:', error)
      })
    }
    // 片段文本扩展：按配置订阅全局按键（无触发词时不常驻钩子）
    textExpansion.start()

    // C-12：恢复上次退出时仍开着的贴图（位置已按当前显示器工作区夹紧）
    restorePinWindows()

    app.on('activate', function () {
      // macOS 关窗后点 Dock 图标重建窗口
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createAppWindow()
        mainWindow.on('closed', () => {
          mainWindow = null
        })
        if (mainWindow) {
          setTimeout(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show()
              mainWindow.focus()
            }
          }, 100)
        }
      }
    })

    // 应用退出前清理（代码审查 P1：补齐服务停止——旧实现只关 DB）
    app.on('will-quit', () => {
      if (backfillTimer) clearTimeout(backfillTimer)
      try {
        disposeFrondReminderScheduler()
        focusShieldService.dispose()
        pomodoroRuntimeService.dispose()
        calendarService.dispose()
        stopAutomationEngine()
        pluginMarketService.stopAutoUpdate()
        disposeDevWatchers()
        disposePluginWindows()
        disposeMiniTimerWindow()
        miniBrowserService.dispose()
        disposeFrondLauncher()
        closeAllFloatingNotes()
        stopAllMcpServers()
        textExpansion.stop()
        hyperKeyService.disposeSync()
      } catch (error) {
        console.error('[Main] 关闭胶囊启动器失败:', error)
      }
      unregisterScreenshotShortcut()
      unregisterGlobalShortcuts()
      // C-12：先落盘贴图位置再销毁窗口，重启可恢复
      closeAllCaptureWindows()
      // 攒批中的错误日志落盘（正常退出路径；崩溃路径由 uncaughtException 兜底）
      log.flushPending()
      try {
        screenshotService.dispose()
      } catch (error) {
        console.error('[Main] 清理截图会话失败:', error)
      }
      try {
        watchedFoldersService.stop()
      } catch (error) {
        console.error('[Main] 停止文件夹监控失败:', error)
      }
      try {
        getClipServer().stop()
      } catch (error) {
        console.error('[Main] 停止剪藏服务失败:', error)
      }
      try {
        uninstallAppDatabase()
      } catch (error) {
        console.error('[Main] 关闭应用域数据库失败:', error)
      }
      try {
        uninstallDatabase()
      } catch (error) {
        console.error('[Main] 关闭数据库失败:', error)
      }
    })
  })

  app.on('window-all-closed', () => {
    // D-013：darwin 关窗不退出（托盘/Dock 常驻，Eagle 行为）；win/linux 维持退出
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
