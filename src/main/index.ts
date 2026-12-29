import { packs, packNames, type Pack, type PackStatus } from '../shared/caption'
import { translationFiles } from '../audio/packs'
import { OfflineTranslation, packFolder } from '../audio/local-translation'
import { appearanceSchema } from './validate'
import { LiveTranslations } from '../harness/translate'
import { app, clipboard, dialog, ipcMain, net, session, shell } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type Skill } from '../shared/skills'
import {
  Library,
  generateSkill,
  nameSchema,
  parseSkill,
  readSkill,
  skillSchema,
  writeNew
} from '../harness/skills'
import { lstat, readFile, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { installModel, modelAvailable } from '../audio/model'
import { CaptionSession } from '../audio/session'
import { availableModels, discover, runTask } from '../harness'
import { setCliProxyResolver } from '../harness/local-cli-environment'
import { errorCode } from '../shared/errors'
import { actions, engines, MAX_ANSWER, PROJECT_URL, MODEL_INFO, MODEL_TERMS } from '../shared/types'
import { exportCues } from '../shared/time'
import type { Commands, Setup, View, EventData, QuickSelection } from '../shared/events'
import { Storage } from './storage'
import { Windows } from './windows'
import { saveSchema, historySchema, taskSchema, validate } from './validate'

app.setName('LingoSpan')
app.setAppUserModelId('io.github.seihn2.lingospan')
import { availableOCR } from './ocr'
import { ScreenService } from './screen-service'
import { screenFlowSchema } from './validate'
let painter: ScreenService
let db: Storage
let windows: Windows
let progress: number | undefined
let transfer: AbortController | undefined
let live: CaptionSession | undefined
const running = new Map<View, { id: string; ctrl: AbortController }>()
let library: Library
let skills: Skill[] = []
let skillWork: AbortController | undefined
let quick: QuickSelection | null = null
async function refreshLibrary() {
  skills = await library.list()
  windows.pinned = skills
    .filter((s) => s.pinned)
    .slice(0, 3)
    .map(({ name, title, description, pinned }) => ({ name, title, description, pinned }))
  desk({ type: 'skills', skills })
}
let quitting = false
const transmit: typeof fetch = async (url, options) =>
  net.fetch(url as RequestInfo, { ...options, credentials: 'omit', bypassCustomProtocolHandlers: true })
const desk = (e: EventData) => windows.send('desk', e)
const state = async () => ({
  captionKey: windows.captionKey,
  floating: windows.floating,
  packStatus: await packStatus(),
  interpreting: { target: liveTarget, waiting },
  settings: db.settings,
  hasKey: db.hasKey,
  installed: await modelAvailable(db.model),
  progress,
  shortcut: windows.shortcut,
  selectionReady: windows.selection.ready,
  system: (process.platform === 'darwin'
    ? 'darwin'
    : process.platform === 'win32'
      ? 'win32'
      : 'other') as Setup['system'],
  screenKey: painter.keys.start,
  appVersion: app.getVersion(),
  historyError: db.configError
})
async function download(option: 'online' | 'choose' | 'stop') {
  if (option === 'stop') {
    transfer?.abort()
    return
  }
  if (transfer || (live && live.info.status !== 'idle')) throw new Error('BUSY')
  let src: string | undefined
  if (option === 'choose') {
    const res = await dialog.showOpenDialog(windows.owner(), {
      title: '选择 SenseVoice 模型文件夹',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return
    src = res.filePaths[0]
  }
  if (transfer) throw new Error('BUSY')
  transfer = new AbortController()
  progress = 0
  desk({ type: 'download', installed: false, progress })
  let error: string | undefined
  try {
    await installModel(
      db.model,
      AbortSignal.any([transfer.signal, AbortSignal.timeout(1200000)]),
      (p) => {
        progress = p
        desk({ type: 'download', installed: false, progress: p })
      },
      src,
      transmit
    )
  } catch (e) {
    if (!transfer.signal.aborted) error = errorCode(e, 'DOWNLOAD_FAILED')
  } finally {
    transfer = undefined
    progress = undefined
    desk({ type: 'download', installed: await modelAvailable(db.model), progress: null, error })
  }
}

let packDownload: { target: Pack; ctrl: AbortController; percent: number } | undefined
async function packStatus(): Promise<PackStatus> {
  const slots = await Promise.all(
    packs.map(async (p) => ((await modelAvailable(packFolder(p), false, translationFiles[p])) ? p : null))
  )
  return {
    installed: slots.filter((p): p is Pack => p !== null),
    downloading: packDownload?.target,
    percent: packDownload?.percent
  }
}
async function downloadPack(target: Pack | 'stop') {
  if (target === 'stop') {
    packDownload?.ctrl.abort()
    return
  }
  if (packDownload || transfer || liveTranslation) throw new Error('BUSY')
  const job = { target, ctrl: new AbortController(), percent: 0 }
  packDownload = job
  let error: string | undefined
  try {
    const status = await packStatus()
    desk({ type: 'packs', status })
    await installModel(
      packFolder(target),
      AbortSignal.any([job.ctrl.signal, AbortSignal.timeout(600000)]),
      (p) => {
        job.percent = p
        desk({ type: 'packs', status: { ...status, percent: p } })
      },
      undefined,
      transmit,
      translationFiles[target]
    )
  } catch (e) {
    if (!job.ctrl.signal.aborted) error = errorCode(e, 'DOWNLOAD_FAILED')
  } finally {
    packDownload = undefined
    desk({ type: 'packs', status: await packStatus(), error })
  }
}

let liveTranslation: LiveTranslations | undefined
let engine: OfflineTranslation | undefined
let liveTarget = ''
let waiting = 0
let deactivated = false
function finishTranslation(error?: string) {
  const pending = liveTranslation
  liveTranslation = undefined
  liveTarget = ''
  waiting = 0
  engine?.close()
  engine = undefined
  pending?.stop()
  desk({ type: 'interpreting', waiting, target: '', error })
}
function changeSubtitles(enabled: boolean) {
  if (!enabled) {
    finishTranslation()
    return
  }
  if (liveTranslation) return
  if (!live || live.info.status !== 'listening') throw new Error('AUDIO_FAILED')
  const stream = live
  const mode = db.settings.captionEngine
  if (packDownload) throw new Error('BUSY')
  // Local translation does not unlock a secret or initialize any provider.
  const cfg = mode === 'model' ? db.runtime() : { engine: db.settings.engine, target: packNames[mode] }
  if (mode !== 'model') {
    try {
      engine = new OfflineTranslation(mode, (code) => finishTranslation(code))
    } catch {
      throw new Error('LOCAL_TRANSLATION')
    }
  }
  liveTarget = cfg.target
  deactivated = false
  const queue: LiveTranslations = new LiveTranslations(
    cfg,
    (index, text) => {
      if (stream !== live || queue !== liveTranslation) return
      const cue = stream.lines[index]
      if (!cue) return
      cue.translation = text
      const event: EventData = { type: 'translated', index, cue }
      desk(event)
      windows.send('caption', event)
    },
    (count, error) => {
      if (queue !== liveTranslation) return
      waiting = count
      if (error || (!count && deactivated)) {
        finishTranslation(error)
        return
      }
      desk({ type: 'interpreting', waiting, target: liveTarget })
    },
    engine ? undefined : transmit,
    engine?.translate,
    engine ? 0 : 150
  )
  liveTranslation = queue
  desk({ type: 'interpreting', waiting, target: liveTarget })
}
function capture(option: string) {
  if (option === 'stop') {
    live?.stop()
    return
  }
  if (transfer || (live && live.info.status !== 'idle')) throw new Error('BUSY')
  changeSubtitles(false)
  live = new CaptionSession(db.model, (info, cue) => {
    const evt: EventData = { type: 'audio', state: info, cue }
    windows.setRecording(info.status !== 'idle')
    desk(evt)
    windows.send('caption', evt)
    if (cue && liveTranslation) liveTranslation.push(info.count - 1, cue)
    if (info.status === 'idle') {
      windows.setFloat(false)
      deactivated = true
      if (!waiting || info.error) changeSubtitles(false)
    }
    if (info.status === 'listening' && !info.count && !opened) {
      opened = true
      if (db.settings.subtitles) windows.setFloat(true)
    }
  })
  let opened = false
  live.start()
}

async function command(view: View, name: keyof Commands, data: unknown) {
  if (
    view !== 'desk' &&
    !(
      name === 'window' ||
      (view === 'quick' && ['quickInit', 'handoff', 'start', 'cancel', 'copy'].includes(name)) ||
      (view === 'selection' && name === 'pick') ||
      (view === 'caption' && name === 'capture' && data === 'stop')
    )
  )
    throw new Error('INPUT')
  switch (name) {
    case 'ocrLanguages':
      return availableOCR()
    case 'translateScreen': {
      if (data === null) {
        painter.close()
        return
      }
      const flow = validate(screenFlowSchema, data)
      void painter.capture(flow, true)
      return
    }
    case 'window':
      return windows.control(
        view,
        validate(z.enum(['close', 'minimize', 'zoom', 'show', 'open-captions', 'quit']), data)
      )
    case 'createSkill': {
      if (skillWork) throw new Error('BUSY')
      const intent = validate(z.string().trim().min(1).max(4000), data)
      const controller = new AbortController()
      skillWork = controller
      try {
        const draft = await generateSkill(db.runtime(), intent, controller.signal, transmit)
        controller.signal.throwIfAborted()
        const added = await library.add(draft, true)
        await refreshLibrary()
        return added
      } finally {
        skillWork = undefined
      }
    }
    case 'cancelSkill':
      skillWork?.abort()
      return
    case 'editSkill': {
      const s = await library.save(validate(skillSchema, data))
      await refreshLibrary()
      return s
    }
    case 'removeSkill':
      await library.remove(validate(nameSchema, data))
      await refreshLibrary()
      return
    case 'importSkill': {
      const open = await dialog.showOpenDialog(windows.owner(), {
        title: '导入纯文本 Skill',
        properties: ['openFile'],
        filters: [{ name: 'SKILL.md', extensions: ['md'] }]
      })
      if (open.canceled || !open.filePaths.length) return null
      const file = open.filePaths[0]
      if ((await lstat(file)).size > 65536) throw new Error('INVALID_SKILL')
      const entry = await library.add({ ...parseSkill(await readFile(file, 'utf8')), pinned: false })
      await refreshLibrary()
      return entry
    }
    case 'publishSkill': {
      const req = validate(z.object({ name: nameSchema, target: z.enum(['codex', 'folder']) }), data)
      const s = await readSkill(library.root, req.name)
      let root = join(homedir(), '.agents', 'skills')
      if (req.target === 'folder') {
        const d = await dialog.showOpenDialog(windows.owner(), {
          title: '选择保存 Skill 的文件夹',
          properties: ['openDirectory', 'createDirectory']
        })
        if (d.canceled || !d.filePaths.length) return false
        root = d.filePaths[0]
      }
      await writeNew(root, s)
      return true
    }
    case 'quickInit':
      return view === 'quick' ? quick : null
    case 'handoff': {
      if (view !== 'quick') throw new Error('INPUT')
      const [thread] = validate(historySchema, [data])
      windows.show()
      desk({ type: 'handoff', thread })
      windows.control('quick', 'close')
      return
    }
    case 'pick': {
      if (view !== 'selection') throw new Error('INPUT')
      const choice = validate(
        z.object({ id: z.uuid(), action: z.enum(actions), skill: nameSchema.optional() }),
        data
      )
      const text = windows.selection.take(choice.id)
      const skill = choice.skill ? windows.pinned.find((s) => s.name === choice.skill) : undefined
      if (choice.skill && !skill) throw new Error('INVALID_SKILL')
      if (running.has('quick')) {
        windows.show()
        desk({ type: 'picked', action: choice.action, text, skill: choice.skill })
      } else {
        quick = { text, action: choice.action, skill, settings: db.settings }
        windows.showQuick(quick)
      }
      return
    }
    case 'icon': {
      if (!(data instanceof Uint8Array) || data.byteLength !== 64 * 64 * 4) throw new Error('INPUT')
      windows.updateIcon(Buffer.from(data))
      return
    }
    case 'init': {
      const info: Setup = { ...(await state()), history: [], skills }
      try {
        info.history = db.loadHistory()
      } catch {
        info.historyError = 'HISTORY'
      }
      if (live) {
        info.cues = live.lines
        info.audio = live.info
      }
      return info
    }
    case 'scan':
      return discover(AbortSignal.timeout(20000))
    case 'models':
      return availableModels(validate(z.enum(engines), data), AbortSignal.timeout(52000))
    case 'save': {
      const args = validate(saveSchema, data)
      const prompt =
        args.settings.autoSelection && (!db.settings.autoSelection || !windows.selection.ready)
      const changed =
        JSON.stringify(args.settings.models) !== JSON.stringify(db.settings.models) ||
        args.key !== undefined ||
        ['engine', 'baseURL', 'protocol', 'target'].some(
          (key) => args.settings[key as 'engine'] !== db.settings[key as 'engine']
        )
      const modeChanged = args.settings.captionEngine !== db.settings.captionEngine
      db.save(args.settings, args.key)
      if ((modeChanged || (changed && !engine)) && liveTranslation) changeSubtitles(false)
      windows.configure(db.settings, prompt)
      return state()
    }
    case 'remember':
      return db.remember(validate(historySchema, data))
    case 'start': {
      const { id, task, engine } = validate(taskSchema, data)
      if (running.has(view)) throw new Error('BUSY')
      const config = db.runtime(view === 'quick' ? engine : undefined)
      const ctrl = new AbortController()
      running.set(view, { id, ctrl })
      const done = (error?: string) => {
        if (running.get(view)?.id !== id) return
        running.delete(view)
        windows.send(view, { type: 'finish', id, error })
      }
      const run = async () => {
        const rules = task.skill ? (await readSkill(library.root, task.skill)).instructions : undefined
        await runTask(
          config,
          task,
          (text) => {
            if (!ctrl.signal.aborted && running.get(view)?.id === id)
              windows.send(view, { type: 'delta', id, text })
          },
          ctrl.signal,
          transmit,
          rules
        )
      }
      void run().then(
        () => done(),
        (e) => done(errorCode(e))
      )
      return
    }
    case 'cancel':
      if (running.get(view)?.id === validate(z.uuid(), data)) running.get(view)?.ctrl.abort()
      return
    case 'captionStyle':
      return windows.setCaptionStyle(validate(appearanceSchema.partial().strict(), data))
    case 'previewCaption':
      return windows.previewCaption(validate(appearanceSchema.omit({ through: true }).strict(), data))
    case 'getPack':
      return downloadPack(validate(z.enum(['stop', ...packs]), data))
    case 'download':
      return download(validate(z.enum(['online', 'choose', 'stop']), data))
    case 'interpret':
      return changeSubtitles(validate(z.boolean(), data))
    case 'capture':
      return capture(validate(z.enum(['start', 'stop']), data))
    case 'float': {
      const on = validate(z.boolean(), data)
      if (on && live?.info.status !== 'listening') throw new Error('AUDIO_FAILED')
      windows.setFloat(on)
      if (on && live) windows.send('caption', { type: 'audio', state: live.info })
      return
    }
    case 'export': {
      const format = validate(z.enum(['srt', 'vtt', 'txt']), data)
      if (!live?.lines.length) throw new Error('EXPORT')
      const fileContent = exportCues(live.lines, format)
      const result = await dialog.showSaveDialog(windows.owner(), {
        defaultPath: 'LingoSpan-' + new Date().toISOString().slice(0, 10) + '.' + format,
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      })
      if (result.canceled || !result.filePath) return false
      await writeFile(result.filePath, fileContent, 'utf8').catch(() => {
        throw new Error('EXPORT')
      })
      return true
    }
    case 'copy':
      clipboard.writeText(validate(z.string().max(MAX_ANSWER), data))
      return
    case 'link': {
      const key = validate(z.enum(['model', 'terms', 'project', 'permissions']), data)
      if (key === 'permissions') return windows.permissions()
      return shell.openExternal({ model: MODEL_INFO, terms: MODEL_TERMS, project: PROJECT_URL }[key])
    }
    default:
      throw new Error('INPUT')
  }
}

async function start() {
  db = new Storage()
  library = new Library(join(app.getPath('userData'), 'skills'))
  windows = new Windows(db, () => {
    quick = null
    running.get('quick')?.ctrl.abort()
  })
  await refreshLibrary()
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  setCliProxyResolver((url) => session.defaultSession.resolveProxy(url))
  ipcMain.handle('lingospan:command', async (evt, name, data) => {
    const view = windows.isAllowed(evt.sender)
    if (!view || evt.senderFrame !== evt.sender.mainFrame) return { ok: false, error: 'INPUT' }
    try {
      return { ok: true, value: await command(view, name, data) }
    } catch (e) {
      return { ok: false, error: errorCode(e) }
    }
  })
  windows.start()
  painter = new ScreenService(windows, db, transmit)
  painter.start()
  app.on('activate', () => windows.show())
  app.on('second-instance', () => windows.show())
  app.on('before-quit', () => {
    if (quitting) return
    quitting = true
    transfer?.abort()
    packDownload?.ctrl.abort()
    for (const job of running.values()) job.ctrl.abort()
    skillWork?.abort()
    painter.close(false)
    changeSubtitles(false)
    live?.close()
    windows.shutdown()
  })
}
if (app.requestSingleInstanceLock()) void app.whenReady().then(start)
else app.quit()
