export interface UiAPI {
  notification: {
    // 通用通知
    show: (
      type: string,
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 番茄钟通知
    pomodoro: (
      type: 'start' | 'break' | 'complete' | 'pause' | 'remind',
      message?: string
    ) => Promise<number>
    // 屏幕录制通知
    recording: (type: 'start' | 'stop' | 'error', message?: string) => Promise<number>
    // 信息通知
    info: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 成功通知
    success: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 警告通知
    warning: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 错误通知
    error: (
      title: string,
      body: string,
      options?: {
        icon?: string
        sound?: boolean
        timeout?: number
      }
    ) => Promise<number>
    // 关闭通知
    close: (id: number) => Promise<void>
    // 关闭所有通知
    closeAll: () => Promise<void>
    /** 订阅通知点击/关闭事件（BUGS.md B10）；返回取消订阅函数 */
    onEvent: (cb: (e: { id: number; kind: 'click' | 'close' }) => void) => () => void
  }
  // ── 截图：主流程 API ──
  screenshot: {
    save: (req: {
      dataUrl: string
      displayId: number
      region: { x: number; y: number; width: number; height: number }
      actions: { library: boolean; clipboard: boolean; file: boolean; pin: boolean }
    }) => Promise<{
      ok: boolean
      error?: string
      filePath?: string
      photoId?: string
      pinId?: string
    }>
    getSettings: () => Promise<{
      shortcutEnabled: boolean
      format: 'png' | 'jpg'
      quality: number
      saveDir: string
      autoTag: boolean
    }>
    setSettings: (
      patch: Partial<{
        shortcutEnabled: boolean
        format: 'png' | 'jpg'
        quality: number
        saveDir: string
        autoTag: boolean
      }>
    ) => Promise<{
      shortcutEnabled: boolean
      format: 'png' | 'jpg'
      quality: number
      saveDir: string
      autoTag: boolean
    }>
    closePin: (id: string) => Promise<{ ok: boolean }>
    dragPin: (dx: number, dy: number) => Promise<{ ok: boolean }>
    getPinPayload: (id: string) => Promise<{
      ok: boolean
      dataUrl?: string
      width?: number
      height?: number
    }>
    /** 截图入库后主窗口刷新（返回取消订阅函数） */
    onImported: (cb: (p: { photoId: string; filePath?: string }) => void) => () => void
  }
}
