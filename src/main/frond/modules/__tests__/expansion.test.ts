import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UiohookKey } from 'uiohook-napi'

const { onKeydownMock, unsubscribeMock, getSnippetsMock, runPowerShellMock, prefsStore } =
  vi.hoisted(() => {
    const unsub = vi.fn()
    return {
      onKeydownMock: vi.fn((_cb: (e: unknown) => void) => unsub),
      unsubscribeMock: unsub,
      getSnippetsMock: vi.fn(
        () =>
          [] as Array<{
            trigger?: string | null
            contents?: Array<{ value: string; contentType?: string }>
          }>
      ),
      runPowerShellMock: vi.fn(async () => ({ stdout: '', stderr: '' })),
      prefsStore: new Map<string, unknown>()
    }
  })

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  clipboard: {
    readText: vi.fn(async () => ''),
    writeText: vi.fn(async () => {}),
    read: vi.fn(async () => []),
    write: vi.fn(async () => {}),
    clear: vi.fn()
  },
  ClipboardItem: class {
    constructor(public items: Record<string, unknown>) {}
  },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openExternal: vi.fn() }
}))

vi.mock('../globalKeys', () => ({
  globalKeyHook: {
    onKeydown: onKeydownMock,
    onKeyup: vi.fn(() => vi.fn()),
    isAvailable: vi.fn(() => true),
    isStarted: vi.fn(() => true)
  },
  hasFocusedFrondWindow: vi.fn(() => false),
  probeGlobalKeys: vi.fn(async () => ({ received: true, timeoutMs: 4000 }))
}))

vi.mock('../../db/repos/SnippetRepository', () => ({
  snippetRepository: { getSnippets: getSnippetsMock }
}))

vi.mock('../../services/FrondPreferencesService', () => ({
  frondPreferencesService: {
    getJson: (key: string, fallback: unknown) =>
      prefsStore.has(key) ? prefsStore.get(key) : fallback,
    setJson: (key: string, value: unknown) => {
      prefsStore.set(key, JSON.parse(JSON.stringify(value)))
    }
  }
}))

vi.mock('../../services/system/powershell', () => ({
  runPowerShell: runPowerShellMock
}))

vi.mock('../../../services/LogService', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { keycodeToChar, keycodeToLetter, VC_BACKSPACE, VC_MODIFIERS } from '../keycodes'
import { ExpansionBuffer, BUFFER_IDLE_RESET_MS } from '../expansionBuffer'
import {
  applyDynamicParams,
  extractDynamicParams,
  formatDate,
  htmlToPlainText,
  renderExpansionTemplate,
  renderExpansionWithCursor,
  splitFormatOffset
} from '../expansionTemplate'
import {
  buildBackspacePastePlan,
  buildBackspaceTextPlan,
  buildLeftArrowPlan,
  textExpansion
} from '../textExpansion'

const K = UiohookKey

function typeString(buffer: ExpansionBuffer, text: string): ReturnType<ExpansionBuffer['feed']>[] {
  const results: ReturnType<ExpansionBuffer['feed']>[] = []
  for (const ch of text) {
    let keycode = 0
    let shift = false
    if (ch === ';') keycode = K.Semicolon
    else if (ch === ' ') keycode = K.Space
    else if (ch === '\n') keycode = K.Enter
    else if (ch >= 'a' && ch <= 'z') keycode = K[ch.toUpperCase() as keyof typeof K] as number
    else if (ch >= 'A' && ch <= 'Z') {
      keycode = K[ch as keyof typeof K] as number
      shift = true
    } else throw new Error('unsupported char in test helper: ' + ch)
    results.push(buffer.feed(keycode, shift, 1000 + results.length))
  }
  return results
}

describe('keycodes（与 uiohook 常量对齐）', () => {
  it('字母/符号映射与 UiohookKey 常量一致', () => {
    expect(keycodeToChar(K.A, false)).toBe('a')
    expect(keycodeToChar(K.A, true)).toBe('A')
    expect(keycodeToChar(K.Semicolon, false)).toBe(';')
    expect(keycodeToChar(K.Semicolon, true)).toBe(':')
    expect(keycodeToChar(K.Space, false)).toBe(' ')
    expect(keycodeToLetter(K.Z, false)).toBe('z')
    expect(keycodeToLetter(K.Space, false)).toBeNull()
    expect(VC_MODIFIERS.has(K.Ctrl)).toBe(true)
    expect(VC_MODIFIERS.has(K.Shift)).toBe(true)
    expect(VC_MODIFIERS.has(K.Alt)).toBe(true)
    expect(UiohookKey.F18).toBe(101)
  })
})

describe('ExpansionBuffer', () => {
  const triggers = [
    { trigger: ';b', text: 'short' },
    { trigger: ';brt', text: 'be right there' }
  ]

  it('触发词后跟分隔符命中并保留尾随分隔符，多个命中取最长触发词', () => {
    const buffer = new ExpansionBuffer(triggers)
    const results = typeString(buffer, ';brt ')
    expect(results.at(-1)).toEqual({
      trigger: ';brt',
      text: 'be right there',
      trailing: ' '
    })
    expect(buffer.getText()).toBe('')
    // 回车/Tab 作为分隔符
    expect(typeString(new ExpansionBuffer([{ trigger: ';x', text: 'X' }]), ';x')[0]).toBeNull()
    const enter = typeString(new ExpansionBuffer([{ trigger: ';x', text: 'X' }]), ';x\n').at(-1)
    expect(enter).toMatchObject({ trigger: ';x', trailing: '\n' })
  })

  it('词中不误触发，退格回滚生效，停顿超时清空缓冲', () => {
    const buffer = new ExpansionBuffer([{ trigger: 'sig', text: 'signature' }])
    expect(typeString(buffer, 'design ').every((r) => r === null)).toBe(true)

    const backspaceBuf = new ExpansionBuffer([{ trigger: ';brt', text: 'ok' }])
    typeString(backspaceBuf, ';brx')
    expect(backspaceBuf.feed(VC_BACKSPACE, false, 2000)).toBeNull()
    typeString(backspaceBuf, 't')
    expect(backspaceBuf.feed(K.Space, false, 2100)).toMatchObject({
      trigger: ';brt',
      trailing: ' '
    })

    const idleBuf = new ExpansionBuffer([{ trigger: 'abc', text: 'x' }])
    typeString(idleBuf, 'ab')
    expect(idleBuf.feed(K.C, false, 1000 + BUFFER_IDLE_RESET_MS + 10)).toBeNull()
    expect(idleBuf.feed(K.Space, false, 5000)).toBeNull()
  })
})

describe('expansionTemplate', () => {
  const now = new Date(2026, 8, 6, 14, 5, 0)
  const ctx = { now, clipboardText: () => 'CLIP' }

  it('日期/时间/格式/偏移/剪贴板占位符与 HTML 转纯文本', () => {
    expect(formatDate(now, 'YYYY-MM-DD HH:mm')).toBe('2026-09-06 14:05')
    expect(renderExpansionTemplate('{date} {time}', ctx)).toBe('2026-09-06 14:05')
    expect(renderExpansionTemplate('{datetime}', ctx)).toBe('2026-09-06 14:05')
    expect(renderExpansionTemplate('{date:YYYY年MM月DD日 +7d}', ctx)).toBe('2026年09月13日')
    expect(renderExpansionTemplate('{time:HH:mm -30m}', ctx)).toBe('13:35')
    expect(renderExpansionTemplate('{date +1d}', ctx)).toBe('2026-09-07')
    expect(renderExpansionTemplate('{time -1h}', ctx)).toBe('13:05')
    expect(renderExpansionTemplate('{clipboard}-{clipboard}', ctx)).toBe('CLIP-CLIP')
    // 未知/非法占位符原样保留
    expect(renderExpansionTemplate('{unknown}', ctx)).toBe('{unknown}')
    expect(renderExpansionTemplate('{date +bogus}', ctx)).toBe('{date +bogus}')
    expect(renderExpansionTemplate('{date:YYYY-MM-DD}', ctx)).toBe('2026-09-06')
    expect(splitFormatOffset('YYYY-MM-DD +7d')).toEqual({
      format: 'YYYY-MM-DD',
      offset: { amount: 7, unit: 'd' }
    })
    expect(htmlToPlainText('<p>Hello<br><b>world</b> &amp; more</p><script>x</script>')).toBe(
      'Hello\nworld & more'
    )
  })

  it('{cursor} 按码点定位、动态参数提取与替换', () => {
    const rendered = renderExpansionWithCursor('Hi {clipboard}{cursor}!', {
      now,
      clipboardText: () => '😀abc'
    })
    expect(rendered).toEqual({ text: 'Hi 😀abc!', cursorIndex: 7 })
    expect(
      renderExpansionWithCursor('HELLO {date} {cursor}', { now, clipboardText: () => '' })
    ).toEqual({ text: 'HELLO 2026-09-06 ', cursorIndex: 17 })
    expect(renderExpansionWithCursor('plain', ctx)).toEqual({ text: 'plain', cursorIndex: null })

    expect(extractDynamicParams('{{name}} meets {{ name }} and {{title}}')).toEqual([
      'name',
      'title'
    ])
    expect(applyDynamicParams('Hi {{name}} {{missing}}', { name: 'Leaf' })).toBe(
      'Hi Leaf {{missing}}'
    )
  })
})

describe('平台注入计划（纯函数）', () => {
  it('Windows 走 PowerShell SendKeys，特殊字符转义', () => {
    const direct = buildBackspaceTextPlan('win32', 3, 'a+b\nnext')
    expect(direct.tool).toBe('powershell')
    if (direct.tool === 'powershell') {
      expect(direct.script).toContain('{BS 3}a{+}b{ENTER}next')
    }
    const paste = buildBackspacePastePlan('win32', 2)
    if (paste.tool === 'powershell') expect(paste.script).toContain('{BS 2}^v')
    const left = buildLeftArrowPlan('win32', 4)
    if (left.tool === 'powershell') expect(left.script).toContain('{LEFT 4}')
  })

  it('macOS 走 osascript，Linux 走 xdotool', () => {
    const mac = buildBackspaceTextPlan('darwin', 2, 'hi')
    expect(mac).toMatchObject({ tool: 'exec', command: 'osascript' })
    const macPaste = buildBackspacePastePlan('darwin', 2)
    expect(macPaste).toMatchObject({ tool: 'exec', command: 'osascript' })
    const linux = buildBackspaceTextPlan('linux', 2, 'hi')
    expect(linux).toMatchObject({ tool: 'exec', command: 'xdotool' })
    if (linux.tool === 'exec') {
      expect(linux.args.join(' ')).toContain('BackSpace BackSpace type --clearmodifiers')
    }
    const linuxPaste = buildBackspacePastePlan('linux', 1)
    if (linuxPaste.tool === 'exec') expect(linuxPaste.args.at(-1)).toBe('ctrl+v')
    const left = buildLeftArrowPlan('linux', 2)
    if (left.tool === 'exec') expect(left.args.filter((a) => a === 'Left')).toHaveLength(2)
  })
})

describe('textExpansion 订阅状态机与展开链路', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prefsStore.clear()
    getSnippetsMock.mockReturnValue([])
    onKeydownMock.mockReturnValue(unsubscribeMock)
    vi.stubEnv('DISPLAY', ':99')
    vi.stubEnv('XDG_SESSION_TYPE', 'x11')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('仅有 enabled 且存在触发词时才订阅；关闭或删光触发词退订', () => {
    textExpansion.stop()
    textExpansion.start()
    expect(onKeydownMock).not.toHaveBeenCalled()
    expect(textExpansion.hasActiveListener()).toBe(false)

    getSnippetsMock.mockReturnValue([{ trigger: ';brt', contents: [{ value: '文本' }] }])
    textExpansion.invalidateTriggers()
    expect(onKeydownMock).toHaveBeenCalledTimes(1)
    expect(textExpansion.hasActiveListener()).toBe(true)
    expect(textExpansion.getStatus()).toMatchObject({
      enabled: true,
      triggerCount: 1,
      listening: true,
      supported: true
    })

    textExpansion.setConfig({ enabled: false })
    expect(unsubscribeMock).toHaveBeenCalledTimes(1)
    expect(textExpansion.hasActiveListener()).toBe(false)

    textExpansion.setConfig({ enabled: true })
    expect(onKeydownMock).toHaveBeenCalledTimes(2)

    getSnippetsMock.mockReturnValue([])
    textExpansion.invalidateTriggers()
    expect(textExpansion.hasActiveListener()).toBe(false)

    const savedConfig = textExpansion.setConfig({ soundOn: true })
    expect(savedConfig).toEqual({ enabled: true, soundOn: true })
    textExpansion.stop()
  })

  it('键入触发词+空格后调用平台注入（短 ASCII 直敲不碰剪贴板）', async () => {
    // 本用例断言 PowerShell SendKeys 脚本（win32 分支）；macOS/Linux 下显式桩平台，
    // 避免跨平台 CI 假红（执行计划本身由 buildBackspaceTextPlan 的三平台单测覆盖）。
    const realPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      textExpansion.stop()
      prefsStore.clear()
      getSnippetsMock.mockReturnValue([
        { trigger: ';brt', contents: [{ value: 'hello', contentType: 'text' }] }
      ])
      textExpansion.start()
      const listener = onKeydownMock.mock.calls.at(-1)?.[0] as (e: {
        keycode: number
        ctrlKey: boolean
        metaKey: boolean
        altKey: boolean
        shiftKey: boolean
      }) => void
      expect(typeof listener).toBe('function')
      // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- 测试夹具类型由实现推导
      const keyEvent = (keycode: number) => ({
        keycode,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false
      })
      for (const keycode of [K.Semicolon, K.B, K.R, K.T, K.Space]) listener(keyEvent(keycode))
      await vi.waitFor(() => expect(runPowerShellMock).toHaveBeenCalled())
      const script = (runPowerShellMock.mock.calls[0] as unknown as [string])[0]
      expect(script).toContain('{BS 5}hello ')
      textExpansion.resetBufferForTest()
      textExpansion.stop()
    } finally {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
    }
  })
})
