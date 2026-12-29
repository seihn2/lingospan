import { captionShortcuts, type CaptionStyle } from '../shared/caption'
import type { OverlayData } from '../shared/screen'
import type { SkillRef } from '../shared/skills'
import type { QuickSelection } from '../shared/events'
import {
  app,
  BrowserWindow,
  globalShortcut,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
  systemPreferences,
  type BrowserWindowConstructorOptions
} from 'electron'
import { join } from 'node:path'
import type { EventData, View } from '../shared/events'
import { Selection } from './selection'
import type { Preferences } from '../shared/types'
import { placeBar, fitSkillBar, barWidth, barHeight } from '../shared/selection'
import type { Storage } from './storage'

const mac = process.platform === 'darwin'

export class Windows {
  private views = new Map<View, BrowserWindow>()
  private tray?: Tray
  private closing = false
  private retireQuick?: NodeJS.Timeout
  private image = nativeImage.createFromPath(
    join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'build/generated'), 'tray.png')
  )
  private loaded = new WeakSet<BrowserWindow>()
  private latest = new Map<View, Map<string, EventData>>()
  readonly selection: Selection
  barItems: SkillRef[] = []
  private anchor?: { id: string; where: Electron.Point }
  shortcut = ''
  recording = false

  constructor(
    private db: Storage,
    private onQuickClose: () => void,
    onSelection?: () => void
  ) {
    this.selection = new Selection(
      (id, pos) => {
        this.showBar(id, pos)
        onSelection?.()
      },
      () => this.clearBar(),
      () => this.overBar(),
      (code) => this.notice(code),
      () => !!BrowserWindow.getFocusedWindow()
    )
  }

  start() {
    Menu.setApplicationMenu(
      mac
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
        : null
    )
    this.selection.configure(this.db.settings)
    const key = 'CommandOrControl+Shift+Space'
    if (globalShortcut.register(key, () => this.selection.manualPick()))
      this.shortcut = mac ? '⌘ ⇧ Space' : 'Ctrl + Shift + Space'
    if (!this.image.isEmpty()) {
      this.tray = new Tray(mac ? this.image.resize({ width: 18, height: 18 }) : this.image)
      this.tray.on('click', () => this.show())
      this.menu()
    }
    this.show()
  }

  updateIcon(bytes: Buffer) {
    const image = nativeImage.createFromBitmap(bytes, { width: 64, height: 64 })
    if (image.isEmpty()) return
    this.image = image
    if (!mac) this.views.get('desk')?.setIcon(image)
    else app.dock?.setIcon(image)
    this.tray?.setImage(mac ? image.resize({ width: 18, height: 18 }) : image)
  }

  private painted = false
  private restoreViews: View[] = []
  screenAction?: (action: 'stop' | 'start') => void
  screenActive(state: boolean) {
    if (this.painted === state) return
    this.painted = state
    this.send('desk', { type: 'painting', active: state })
    this.menu()
  }
  prepareCapture() {
    this.selection.dismiss()
    this.restoreViews = []
    for (const view of ['desk', 'quick', 'caption'] as const) {
      const win = this.views.get(view)
      if (win?.isVisible()) {
        this.restoreViews.push(view)
        win.hide()
      }
    }
  }
  paint(target: Electron.Display, data: OverlayData) {
    const win = this.obtain('layer')
    if (!win.isVisible()) {
      win.setFocusable(false)
      win.setIgnoreMouseEvents(true)
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setBounds(target.bounds, false)
      win.showInactive()
    }
    this.send('layer', { type: 'paint', data })
  }
  clearPaint() {
    this.views.get('layer')?.destroy()
    for (const view of this.restoreViews) this.views.get(view)?.showInactive()
    this.restoreViews = []
  }
  private menu() {
    this.tray?.setToolTip(this.recording ? 'LingoSpan · 正在转写系统声音' : 'LingoSpan')
    this.tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开 LingoSpan', click: () => this.show() },
        {
          label: this.recording ? '正在转写 · 查看字幕' : '视频字幕',
          click: () => this.open('captions')
        },
        {
          label: '字幕鼠标穿透',
          type: 'checkbox',
          visible: this.floating,
          checked: this.db.settings.captionStyle.through,
          click: () => this.toggleThrough()
        },
        { label: this.painted ? '刷新全屏翻译' : '全屏翻译', click: () => this.screenAction?.('start') },
        { label: '关闭全屏翻译', enabled: this.painted, click: () => this.screenAction?.('stop') },
        { label: '设置', click: () => this.open('settings') },
        { type: 'separator' },
        { label: '退出 LingoSpan', click: () => app.quit() }
      ])
    )
  }
  setRecording(state: boolean) {
    if (this.recording === state) return
    this.recording = state
    this.menu()
  }
  configure(prefs: Preferences, request: boolean) {
    this.selection.configure(prefs, request)
    this.applyCaptionStyle(prefs.captionStyle)
    this.send('caption', { type: 'display', theme: prefs.theme, accent: prefs.accent })
  }
  isAllowed(contents: Electron.WebContents) {
    for (const [key, v] of this.views) if (!v.isDestroyed() && v.webContents === contents) return key
    return undefined
  }

  private obtain(view: View) {
    const prior = this.views.get(view)
    if (prior && !prior.isDestroyed()) return prior
    const desk = view === 'desk',
      bar = view === 'selection',
      quick = view === 'quick'
    const options: BrowserWindowConstructorOptions = desk
      ? {
          title: 'LingoSpan',
          width: 1136,
          height: 760,
          minWidth: 760,
          minHeight: 538,
          ...(mac
            ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 19, y: 21 } }
            : { frame: false }),
          backgroundColor: this.db.settings.theme === 'light' ? '#ffffff' : '#101010',
          icon: this.image,
          roundedCorners: true
        }
      : view === 'layer'
        ? {
            title: 'LingoSpan · 全屏翻译',
            frame: false,
            transparent: true,
            skipTaskbar: true,
            focusable: false,
            enableLargerThanScreen: true,
            hasShadow: false,
            resizable: false,
            fullscreenable: false,
            alwaysOnTop: true,
            backgroundColor: '#00000000'
          }
        : quick
          ? {
              title: 'LingoSpan · 划词',
              width: 438,
              height: 384,
              minWidth: 368,
              minHeight: 270,
              frame: false,
              alwaysOnTop: true,
              skipTaskbar: true,
              backgroundColor: this.db.settings.theme === 'light' ? '#ffffff' : '#191919'
            }
          : {
              title: bar ? 'LingoSpan · 划词' : 'LingoSpan · 字幕',
              width: bar ? barWidth : 700,
              height: bar ? barHeight : 162,
              minWidth: bar ? 260 : 400,
              minHeight: bar ? barHeight : 90,
              maxHeight: bar ? 458 : 300,
              frame: false,
              transparent: true,
              skipTaskbar: true,
              alwaysOnTop: true,
              resizable: !bar,
              maximizable: false,
              fullscreenable: false,
              minimizable: false,
              focusable: !bar,
              hasShadow: false,
              backgroundColor: '#00000000'
            }
    const win = new BrowserWindow({
      ...options,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        additionalArguments: ['--lingospan-view=' + view]
      }
    })
    this.views.set(view, win)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('will-attach-webview', (e) => e.preventDefault())
    // Before the first navigation is committed, isLoadingMainFrame can
    // still be false. Do not dispatch the sole selection token into about:blank.
    win.webContents.on('did-start-loading', () => this.loaded.delete(win))
    win.webContents.on('did-finish-load', () => {
      this.loaded.add(win)
      const queued = this.latest.get(view)
      this.latest.delete(view)
      for (const e of queued?.values() || []) win.webContents.send('lingospan:event', e)
    })
    win.on('closed', () => {
      if (this.views.get(view) !== win) return
      if (quick) {
        clearTimeout(this.retireQuick)
        if (!this.closing) this.onQuickClose()
      }
      this.views.delete(view)
      this.latest.delete(view)
    })
    win.on('close', (event) => {
      if (this.closing) return
      if (view === 'layer') {
        event.preventDefault()
        this.screenAction?.('stop')
        return
      }
      if (quick) {
        // A new renderer is costly on every lookup. Keep an empty shell for a
        // burst of selections only. The selection, edit pipe and job end now.
        event.preventDefault()
        win.hide()
        this.onQuickClose()
        this.latest.delete('quick')
        this.send('quick', { type: 'clearQuick' })
        clearTimeout(this.retireQuick)
        this.retireQuick = setTimeout(() => {
          if (this.views.get('quick') === win && !win.isDestroyed()) win.destroy()
        }, 60_000)
        this.retireQuick.unref()
        return
      }
      if (desk && !this.tray && !mac) return app.quit()
      event.preventDefault()
      if (bar) this.selection.dismiss()
      else if (!desk) this.setFloat(false)
      else win.hide()
    })
    if (bar)
      win.on('blur', () => {
        if (this.selection.menuOpen) this.selection.dismiss()
      })
    if (!desk) win.setAlwaysOnTop(true, mac ? 'floating' : 'pop-up-menu')
    if (mac && !desk)
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    const server = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    if (server) void win.loadURL(server)
    else void win.loadFile(join(__dirname, '../renderer/index.html'))
    return win
  }

  send(view: View, data: EventData) {
    const win = this.views.get(view)
    if (!win || win.isDestroyed()) return
    if (!this.loaded.has(win)) {
      if (!this.latest.has(view)) this.latest.set(view, new Map())
      this.latest.get(view)?.set(data.type, data)
      return
    }
    win.webContents.send('lingospan:event', data)
  }
  show() {
    const win = this.obtain('desk')
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  open(page: 'captions' | 'chat' | 'settings' | 'screen') {
    this.show()
    this.send('desk', { type: 'open', page })
  }
  notice(code: string) {
    this.show()
    this.send('desk', { type: 'notice', code })
  }
  control(view: View, action: string) {
    const win = this.views.get(view)
    if (action === 'quit' && view === 'desk') return app.quit()
    if (action === 'close') {
      win?.close()
      return
    }
    if (action === 'show') return this.show()
    if (action === 'open-captions') return this.open('captions')
    if (view !== 'desk') return
    if (action === 'minimize') win?.minimize()
    if (action === 'zoom') win?.isMaximized() ? win.unmaximize() : win?.maximize()
  }
  private clearBar() {
    this.anchor = undefined
    const win = this.views.get('selection')
    if (!win || win.isDestroyed()) return
    this.latest.delete('selection')
    win.hide()
    if (win.isFocusable()) win.setFocusable(false)
    if (this.loaded.has(win)) this.send('selection', { type: 'barCleared' })
  }
  private showBar(id: string, where: Electron.Point) {
    if (this.painted) return
    this.anchor = { id, where }
    this.layoutBar(false)
  }
  private layoutBar(open: boolean) {
    if (!this.anchor) return
    const { id, where } = this.anchor
    const win = this.obtain('selection')
    const area = screen.getDisplayNearestPoint(where).workArea
    const pinned = this.barItems.filter((s) => s.pinned)
    const { width, height, count } = fitSkillBar(area, pinned.length, open)
    const point = placeBar(where, area, width, height)
    if (win.isFocusable() !== open) win.setFocusable(open)
    win.setBounds({ ...point, width, height })
    if (open) {
      this.syncBar()
      win.show()
      win.focus()
    } else {
      this.send('selection', {
        type: 'bar',
        id,
        pinned: pinned.slice(0, count),
        theme: this.db.settings.theme,
        accent: this.db.settings.accent
      })
      win.showInactive()
    }
  }
  skillBar(id: string, open: boolean) {
    if (this.anchor?.id !== id) throw Error('NO_SELECTION')
    this.selection.browse(id, open)
    this.layoutBar(open)
  }
  syncBar() {
    if (this.anchor && this.selection.menuOpen)
      this.send('selection', { type: 'barLibrary', id: this.anchor.id, items: this.barItems, open: true })
  }
  showQuick(payload: QuickSelection) {
    clearTimeout(this.retireQuick)
    const previous = this.views.get('quick')
    const win = this.obtain('quick')
    if (win.isVisible()) win.hide()
    const cursor = screen.getCursorScreenPoint()
    const [w, h] = win.getSize()
    const point = placeBar(cursor, screen.getDisplayNearestPoint(cursor).workArea, w, h)
    win.setPosition(point.x, point.y)
    if (previous) this.send('quick', { type: 'quick', payload })
  }
  revealQuick(payload: QuickSelection) {
    const win = this.views.get('quick')
    if (!win || win.isDestroyed()) return
    if (payload.action === 'ask' && !payload.skill) {
      win.show()
      win.focus()
    } else win.showInactive()
  }
  private overBar() {
    const win = this.views.get('selection')
    if (!win?.isVisible()) return false
    const b = win.getBounds(),
      p = screen.getCursorScreenPoint()
    return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
  }

  floating = false
  captionKey = ''
  private captionHotkey = 'CommandOrControl+Alt+Shift+' + captionShortcuts.through
  private toggleThrough() {
    try {
      this.setCaptionStyle({ through: !this.db.settings.captionStyle.through })
    } catch {
      this.notice('CONFIG')
    }
  }
  setCaptionStyle(patch: Partial<CaptionStyle>) {
    const next = { ...this.db.settings.captionStyle, ...patch }
    this.db.save({ ...this.db.settings, captionStyle: next })
    this.applyCaptionStyle(next)
  }
  previewCaption(value: Pick<CaptionStyle, 'text' | 'background'>) {
    this.send('caption', { type: 'captionStyle', style: { ...this.db.settings.captionStyle, ...value } })
  }
  private applyCaptionStyle(style: CaptionStyle) {
    const win = this.views.get('caption')
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(style.through)
      if (win.isFocusable() === style.through) win.setFocusable(!style.through)
      this.send('caption', { type: 'captionStyle', style })
    }
    this.send('desk', { type: 'captionStyle', style })
    this.menu()
  }
  setFloat(enabled: boolean) {
    this.floating = enabled
    if (enabled) {
      const existing = this.views.get('caption')
      const win = this.obtain('caption')
      if (!existing) {
        const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
        const [w, h] = win.getSize()
        win.setPosition(Math.round(area.x + (area.width - w) / 2), area.y + area.height - h - 68)
      }
      if (!this.captionKey && globalShortcut.register(this.captionHotkey, () => this.toggleThrough()))
        this.captionKey = (mac ? '⌘ ⌥ ⇧ ' : 'Ctrl + Alt + Shift + ') + captionShortcuts.through
      this.applyCaptionStyle(this.db.settings.captionStyle)
      this.send('caption', {
        type: 'display',
        theme: this.db.settings.theme,
        accent: this.db.settings.accent
      })
      win.showInactive()
    } else {
      if (this.captionKey) globalShortcut.unregister(this.captionHotkey)
      this.captionKey = ''
      this.restoreViews = this.restoreViews.filter((v) => v !== 'caption')
      this.views.get('caption')?.hide()
      this.menu()
    }
    this.send('desk', { type: 'float', enabled, captionKey: this.captionKey })
  }
  owner() {
    return this.views.get('desk')!
  }
  permissions() {
    if (mac) {
      systemPreferences.isTrustedAccessibilityClient(true)
      void shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
      )
    }
  }
  shutdown() {
    this.closing = true
    clearTimeout(this.retireQuick)
    this.selection.dispose()
    globalShortcut.unregisterAll()
    this.tray?.destroy()
  }
}
