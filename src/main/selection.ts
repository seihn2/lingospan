import { EditSession } from './edit-session'
import { screen, systemPreferences } from 'electron'
import { selectedTextAtPointer } from './ocr'
import { randomUUID } from 'node:crypto'
import type { SelectionHookInstance, TextSelectionData } from 'selection-hook'
import { cleanPick, exclusions } from '../shared/selection'
import { errorCode } from '../shared/errors'
import type { Preferences } from '../shared/types'

export class Selection {
  private hook?: SelectionHookInstance
  private automatic = false
  private browsing = false
  get menuOpen() {
    return this.browsing
  }
  requireSelection(id: string, menu = false) {
    if (!this.pending || this.pending.id !== id || (menu && !this.browsing))
      throw new Error('NO_SELECTION')
  }
  browse(id: string, open: boolean) {
    this.requireSelection(id)
    this.browsing = open
    clearTimeout(this.timer)
    if (open) {
      // The library has keyboard focus. Original field focus can no longer be guaranteed.
      this.pending?.edit?.dispose()
      if (this.pending) this.pending.edit = undefined
    } else this.timer = setTimeout(() => this.dismiss(), 16000)
  }
  private compat = false
  private pending?: { id: string; text: string; edit?: EditSession }
  private timer?: NodeJS.Timeout
  private suppressUntil = 0
  private manualTimer?: NodeJS.Timeout
  private manual = false
  private manualRequest?: AbortController

  constructor(
    private display: (id: string, where: Electron.Point) => void,
    private hide: () => void,
    private cursorInside: () => boolean,
    private problem: (code: string) => void,
    private focused: () => boolean
  ) {}

  get ready() {
    return !!this.automatic && !!this.hook?.isRunning()
  }
  configure(prefs: Preferences, request = false) {
    if (this.ready && prefs.autoSelection && this.compat === prefs.compatibility) return
    this.dispose()
    this.compat = prefs.compatibility
    this.automatic = prefs.autoSelection
    if (this.automatic) this.start(request)
  }
  private start(request = false) {
    if (this.hook?.isRunning()) return true
    if (process.platform === 'darwin' && !systemPreferences.isTrustedAccessibilityClient(request))
      return false
    try {
      const Hook: typeof import('selection-hook').default = require('selection-hook')
      const hook = (this.hook = new Hook())
      hook.on('error', () => this.problem('SELECTION_PERMISSION'))
      hook.on('text-selection', (data) => {
        if (
          this.automatic &&
          !this.browsing &&
          !this.manual &&
          !this.focused() &&
          Date.now() >= this.suppressUntil
        )
          this.present(
            data,
            false,
            process.platform === 'win32' && data.mousePosEnd && data.mousePosEnd.x !== -99999
              ? screen.screenToDipPoint(data.mousePosEnd)
              : screen.getCursorScreenPoint()
          )
      })
      hook.on('mouse-down', () => {
        if (this.pending && !this.cursorInside()) this.dismiss()
      })
      hook.on('mouse-wheel', () => {
        if (this.pending && !this.cursorInside()) this.dismiss()
      })
      hook.on('key-down', () => {
        if (this.pending && !this.browsing) this.dismiss()
      })
      const ok = hook.start({
        enableClipboard: this.compat,
        selectionPassiveMode: !this.automatic,
        enableMouseMoveEvent: false,
        globalFilterMode: Hook.FilterMode.EXCLUDE_LIST,
        globalFilterList: exclusions
      })
      if (!ok) {
        this.dispose()
        return false
      }
      return true
    } catch {
      this.dispose()
      return false
    }
  }
  // On-demand mode keeps no global hook running between invocations.
  manualPick() {
    if (!this.start(true)) return this.problem('SELECTION_PERMISSION')
    clearTimeout(this.manualTimer)
    this.manualRequest?.abort()
    const request = (this.manualRequest = new AbortController())
    const origin = screen.getCursorScreenPoint()
    const samePoint = () => {
      if (process.platform !== 'win32') return true
      const current = screen.getCursorScreenPoint()
      return Math.hypot(current.x - origin.x, current.y - origin.y) <= 12
    }
    this.manual = true
    this.manualTimer = setTimeout(async () => {
      try {
        if (!samePoint()) return this.problem('NO_SELECTION')
        const data =
          this.hook?.getCurrentSelection() ??
          (process.platform === 'win32'
            ? await selectedTextAtPointer(screen.dipToScreenPoint(origin), exclusions, request.signal)
            : null)
        if (request.signal.aborted) return
        if (!data || !samePoint()) this.problem('NO_SELECTION')
        else this.present(data, true, origin)
      } catch {
        if (!request.signal.aborted) this.problem('NO_SELECTION')
      } finally {
        if (this.manualRequest === request) {
          this.manualRequest = undefined
          this.manual = false
          if (!this.automatic && !this.pending) this.release()
        }
      }
    }, 180)
  }
  private present(
    data: Pick<TextSelectionData, 'text' | 'programName'>,
    explicit: boolean,
    at: Electron.Point
  ) {
    try {
      const text = cleanPick(data.text, data.programName)
      this.offer(text, at)
    } catch (e) {
      if (explicit) this.problem(errorCode(e, 'NO_SELECTION'))
    }
  }
  offer(text: string, where: Electron.Point) {
    if (this.browsing) this.dismiss()
    clearTimeout(this.timer)
    this.pending?.edit?.dispose()
    this.pending = { id: randomUUID(), text, edit: text.length <= 16000 ? new EditSession() : undefined }
    this.display(this.pending.id, where)
    this.timer = setTimeout(() => this.dismiss(), 16000)
  }
  take(id: string) {
    if (!this.pending || this.pending.id !== id) throw new Error('NO_SELECTION')
    const choice = this.pending
    this.pending = undefined
    this.suppressUntil = Date.now() + 400
    this.dismiss()
    return choice
  }
  dismiss() {
    this.browsing = false
    clearTimeout(this.timer)
    this.pending?.edit?.dispose()
    this.pending = undefined
    this.hide()
    if (!this.automatic && !this.manual) this.release()
  }
  private release() {
    const hook = this.hook
    this.hook = undefined
    hook?.stop()
    hook?.cleanup()
  }
  dispose() {
    this.manualRequest?.abort()
    this.manualRequest = undefined
    clearTimeout(this.manualTimer)
    this.manual = false
    this.dismiss()
    this.automatic = false
    this.release()
  }
}
