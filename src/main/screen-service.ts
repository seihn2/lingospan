import { globalShortcut, screen, systemPreferences } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { readScreen } from './ocr'
import { translateLines } from '../harness/translate'
import { message, errorCode } from '../shared/errors'
import type { Preferences } from '../shared/types'
import type { Label, OverlayData, ScreenFlow } from '../shared/screen'
import type { Windows } from './windows'
import type { Storage } from './storage'

export class ScreenService {
  private job?: AbortController
  private target?: Electron.Display
  private restore = false
  private hideTimer?: NodeJS.Timeout
  private flush?: NodeJS.Timeout
  private overlay?: OverlayData
  private flow?: ScreenFlow
  readonly keys = { start: false, close: false }
  constructor(
    private windows: Windows,
    private db: Storage,
    private transport: typeof fetch
  ) {}
  start() {
    // Do not silently claim an existing shortcut. The panel and tray are fallbacks.
    this.keys.start = globalShortcut.register('CommandOrControl+Shift+Y', () => {
      if (this.job && this.flow) void this.capture(this.flow, false)
      else if (!this.db.settings.screen.hotkeys) this.windows.open('screen')
      else void this.capture(this.db.settings.screen.flows[this.db.settings.screen.selected], false)
    })
    this.windows.screenAction = (action) => {
      if (action === 'stop') this.close()
      else if (this.flow) void this.capture(this.flow, false)
      else this.windows.open('screen')
    }
    const changed = () => {
      if (this.job) this.close()
    }
    screen.on('display-removed', changed)
    screen.on('display-metrics-changed', changed)
  }
  private publish() {
    if (!this.target || !this.overlay) return
    this.windows.paint(this.target, this.overlay)
  }
  async capture(flow: ScreenFlow, fromPanel: boolean) {
    if (!flow) throw new Error('INPUT')
    const target = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const restore = this.restore
    this.close(false)
    this.restore = restore || fromPanel
    this.flow = flow
    this.target = target
    this.keys.close = globalShortcut.register('CommandOrControl+Shift+L', () => this.close())
    this.windows.screenActive(true)
    this.windows.prepareCapture()
    const ctrl = (this.job = new AbortController())
    const signal = ctrl.signal
    let labels: Label[] = []
    try {
      if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') === 'denied')
        throw new Error('SCREEN_CAPTURE')
      const config = { ...this.db.runtime(), target: flow.target, glossary: this.db.project?.terms }
      await wait(320, undefined, { signal })
      labels = await readScreen(target, flow, signal)
      signal.throwIfAborted()
      const closeKey = this.keys.close
        ? process.platform === 'darwin'
          ? '⌘ ⇧ L'
          : 'Ctrl + Shift + L'
        : '托盘菜单'
      this.overlay = {
        labels: [],
        opacity: flow.opacity,
        accent: this.db.settings.accent,
        message: '正在翻译…',
        hotkey: closeKey
      }
      this.publish()
      const lines = new Map(labels.map((row) => [row.key, row.text]))
      const translated = await translateLines(
        config,
        lines,
        flow.instruction,
        signal,
        (id, text) => {
          if (signal.aborted || !this.overlay) return
          for (const label of labels) if (label.key === id) label.translation = text
          if (!this.flush)
            this.flush = setTimeout(() => {
              this.flush = undefined
              if (!this.overlay || signal.aborted) return
              this.overlay.labels = labels.filter((l) => l.translation)
              this.publish()
            }, 70)
        },
        this.transport
      )
      signal.throwIfAborted()
      this.overlay.labels = labels.filter((l) => l.translation)
      this.overlay.message =
        translated.size < lines.size
          ? '已翻译 ' + translated.size + ' / ' + lines.size + ' 处'
          : '翻译完成'
      this.publish()
      this.hideTimer = setTimeout(() => {
        if (this.overlay && !signal.aborted) {
          this.overlay.message = ''
          this.publish()
        }
      }, 3500)
    } catch (e) {
      if (signal.aborted) return
      const code = errorCode(e, 'SCREEN_CAPTURE')
      this.close(false)
      this.windows.notice(code)
      this.windows.open('screen')
    }
  }
  close(restoreWindow = true) {
    if (this.keys.close) globalShortcut.unregister('CommandOrControl+Shift+L')
    this.keys.close = false
    this.job?.abort()
    this.job = undefined
    this.flow = undefined
    this.overlay = undefined
    this.target = undefined
    clearTimeout(this.hideTimer)
    clearTimeout(this.flush)
    this.flush = undefined
    this.windows.clearPaint()
    this.windows.screenActive(false)
    if (this.restore && restoreWindow) this.windows.show()
    this.restore = false
  }
}
