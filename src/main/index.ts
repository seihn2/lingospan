import type { EditSession } from './edit-session'
let writer: EditSession | undefined
import { ShortTranslations } from './short-translations'
const recentTranslations = new ShortTranslations()
import { CodexStandby } from '../harness/codex-standby'
const standby = new CodexStandby()
import { VoiceRelay } from './voice-relay'
import { maxRead } from '../shared/voice'
const reader = new VoiceRelay((owner, event) => windows.send(owner, event))
const quickMedia = new Map<string, import('../shared/answer').ReplyAsset[]>()
function stopReading(clear = false) {
  if (clear) {
    reader.shutdown()
    quickMedia.clear()
  } else reader.stop()
  windows?.send('quick', { type: 'stopReading', clear })
  windows?.send('desk', { type: 'stopReading', clear })
}
function primeCodex() {
  if (!quitting && db.settings.warmCodex !== false && db.settings.engine.startsWith('codex'))
    void standby.prime(db.runtime())
}
import { Lexicon } from './lexicon'
import {
  scope,
  addCard,
  cardInput,
  ankiTsv,
  parseBundle,
  exportBundle,
  cardLimit,
  makeContext,
  projectSchema,
  termConflicts
} from '../shared/notebook'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
let lexicon: Lexicon | undefined
import { captionShortcuts, packs, packNames, type Pack, type PackStatus } from '../shared/caption'
import { translationFiles } from '../audio/packs'
import { OfflineTranslation, packFolder } from '../audio/local-translation'
import { appearanceSchema } from './validate'
import { LiveTranslations } from '../harness/translate'
import {
  app,
  powerMonitor,
  globalShortcut,
  clipboard,
  dialog,
  ipcMain,
  net,
  session,
  shell
} from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { reusableIntent, type Skill } from '../shared/skills'
import { combineSkills, jyutpingStarter } from '../shared/templates'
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
// Closed sessions are held only in memory. No audio survives stop.
const inactiveCaptions = new Map<string, CaptionSession>()
const running = new Map<View, { id: string; ctrl: AbortController }>()
let library: Library
let skills: Skill[] = []
let skillWork: AbortController | undefined
let quick: QuickSelection | null = null
async function refreshLibrary() {
  skills = await library.list()
  windows.barItems = skills.map(({ name, title, description, pinned, tier }) => ({
    name,
    title,
    description,
    pinned,
    tier
  }))
  windows.syncBar()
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
  const cfg =
    mode === 'model'
      ? { ...db.runtime(), glossary: db.project?.terms }
      : { engine: db.settings.engine, target: packNames[mode] }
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
      if (!cue || cue.corrected) return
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
const listeningKeys: string[] = []
function releaseKeys() {
  for (const key of listeningKeys.splice(0)) globalShortcut.unregister(key)
}
function bindListening(session: CaptionSession) {
  if (listeningKeys.length) return true
  for (const letter of [captionShortcuts.replay, captionShortcuts.previous, captionShortcuts.mask]) {
    const key = 'CommandOrControl+Alt+Shift+' + letter
    const registered = globalShortcut.register(key, () => {
      const state = session.info.practice
      if (session !== live || !state?.on) return
      try {
        if (letter === captionShortcuts.mask) {
          const mask = state.mask === 'hidden' ? 'source' : state.mask === 'source' ? 'show' : 'hidden'
          session.setPractice(true, mask, state.speed, true)
          return
        }
        const latest = session.lines.length - 1
        desk({
          type: 'replay',
          clip: session.play(letter === captionShortcuts.previous ? latest - 1 : latest)
        })
      } catch (e) {
        desk({ type: 'notice', code: errorCode(e) })
      }
    })
    if (!registered) {
      releaseKeys()
      return false
    }
    listeningKeys.push(key)
  }
  return true
}
function checkedSession(id: string) {
  if (!live || live.id !== id) throw Error('REPLAY_GONE')
  return live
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
    if (info.status === 'idle' || info.status === 'finishing') releaseKeys()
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

function sameProject(key?: string) {
  if ((key || '') !== scope(db.project)) throw Error('PROJECT_CHANGED')
}
function shareable() {
  if (db.notebookError) throw Error('NOTEBOOK')
  return db.notebook
}
const scopeInput = z.string().max(80)
async function journalCommand(name: keyof Commands, data: unknown) {
  switch (name) {
    case 'notebook':
      return shareable()
    case 'saveCard': {
      const input = validate(z.object({ draft: cardInput, scope: scopeInput }), data)
      sameProject(input.scope)
      let added = false
      db.changeBook((book) => {
        added = addCard(book, input.draft, randomUUID(), Date.now())
      })
      if (added) desk({ type: 'notebookChanged' })
      return added
    }
    case 'discardCard': {
      const id = validate(z.uuid(), data)
      db.changeBook((n) => {
        n.cards = n.cards.filter((c) => c.id !== id || c.project !== n.current)
      })
      desk({ type: 'notebookChanged' })
      return
    }
    case 'chooseCards': {
      const result = await dialog.showOpenDialog(windows.owner(), {
        title: '从 LingoShelf 导入',
        properties: ['openFile'],
        filters: [{ name: 'Lingo 复习卡', extensions: ['json'] }]
      })
      const path = result.filePaths[0]
      if (result.canceled || !path) return null
      const file = await lstat(path)
      if (!file.isFile() || file.size > cardLimit) throw Error('LIMIT')
      try {
        return parseBundle(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path)))
      } catch {
        throw Error('CARD_FILE')
      }
    }
    case 'importCards': {
      const input = validate(
        z.object({ scope: scopeInput, entries: z.array(cardInput).min(1).max(2000) }),
        data
      )
      sameProject(input.scope)
      let count = 0
      db.changeBook((n) => {
        for (const entry of input.entries) if (addCard(n, entry, randomUUID(), Date.now())) count++
      })
      desk({ type: 'notebookChanged' })
      return count
    }
    case 'exportCards': {
      const input = validate(
        z.object({
          scope: scopeInput,
          ids: z.array(z.uuid()).min(1).max(5000),
          format: z.enum(['anki', 'exchange']).optional()
        }),
        data
      )
      sameProject(input.scope)
      const notebook = shareable()
      const ids = new Set(input.ids)
      const cards = notebook.cards.filter((c) => c.project === notebook.current && ids.has(c.id))
      const portable = input.format === 'exchange'
      if (portable && cards.length > 2000) throw Error('LIMIT')
      const tsv = portable ? exportBundle(cards) : ankiTsv(cards)
      const dest = await dialog.showSaveDialog(windows.owner(), {
        title: '导出复习卡',
        defaultPath: portable ? 'LingoSpan.json' : 'LingoSpan-Anki.tsv',
        filters: portable
          ? [{ name: 'LingoShelf 复习卡', extensions: ['json'] }]
          : [{ name: 'UTF-8 文本 · Anki', extensions: ['tsv', 'txt'] }]
      })
      if (dest.canceled || !dest.filePath) return false
      sameProject(input.scope)
      try {
        await writeFile(dest.filePath, tsv, { encoding: 'utf8', mode: 0o600 })
      } catch {
        throw Error('EXPORT')
      }
      return true
    }
    case 'changeProject': {
      const req = validate(
        z.object({
          scope: scopeInput,
          select: scopeInput.optional(),
          remove: z.uuid().optional(),
          update: projectSchema.optional()
        }),
        data
      )
      sameProject(req.scope)
      if (
        running.size ||
        skillWork ||
        (live?.info.status && live?.info.status !== 'idle') ||
        liveTranslation
      )
        throw Error('PROJECT_BUSY')
      const previous = db.notebook.current
      db.changeBook((n) => {
        if (req.update) {
          const next = req.update
          const prior = n.projects.find((p) => p.id === next.id)
          if (prior && prior.revision !== next.revision) throw Error('PROJECT_CHANGED')
          if (termConflicts(next.terms)) throw Error('TERM_DUPLICATE')
          if (new Set(next.documents.map((d) => d.id)).size !== next.documents.length)
            throw Error('INPUT')
          n.projects = [
            { ...next, revision: randomUUID() },
            ...n.projects.filter((p) => p.id !== next.id)
          ]
          n.current = next.id
        } else if (req.select !== undefined) {
          if (req.select && !n.projects.some((p) => p.id === req.select)) throw Error('INPUT')
          n.current = req.select
        } else if (req.remove) {
          n.projects = n.projects.filter((p) => p.id !== req.remove)
          n.cards = n.cards.filter((c) => c.project !== req.remove)
          if (n.current === req.remove) n.current = ''
        } else throw Error('INPUT')
      })
      const current = db.notebook.current
      if (previous !== current) {
        if (live && live.lines.length && previous !== req.remove) inactiveCaptions.set(previous, live)
        live = inactiveCaptions.get(current)
        inactiveCaptions.delete(current)
        while (inactiveCaptions.size > 3) inactiveCaptions.delete(inactiveCaptions.keys().next().value!)
        windows.setFloat(false)
        desk({ type: 'projectCues', audio: live?.info, cues: live?.lines || [] })
      }
      if (req.remove) inactiveCaptions.delete(req.remove)
      recentTranslations.clear()
      if (previous !== current) {
        standby.clear()
        stopReading(true)
      }
      windows.selection.dismiss()
      painter.close()
      if (quick) windows.control('quick', 'close')
      return db.notebook
    }
    case 'importDoc': {
      const result = await dialog.showOpenDialog(windows.owner(), {
        title: '选择一份文字资料',
        properties: ['openFile'],
        filters: [{ name: 'UTF-8 文字资料', extensions: ['txt', 'md', 'srt', 'vtt', 'csv', 'tsv'] }]
      })
      const path = result.filePaths[0]
      if (result.canceled || !path) return null
      const file = await lstat(path)
      if (!file.isFile() || file.size > 400000) throw Error('LIMIT')
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path)).trim()
      if (!raw || raw.includes('\0')) throw Error('INPUT')
      if (raw.length > 100000) throw Error('LIMIT')
      return { id: randomUUID(), title: basename(path).slice(0, 120), text: raw, included: true }
    }
  }
}

async function command(view: View, name: keyof Commands, data: unknown) {
  if (
    view !== 'desk' &&
    !(
      name === 'window' ||
      (view === 'quick' &&
        [
          'voiceStart',
          'voiceClose',
          'quickInit',
          'quickReady',
          'editSelection',
          'lookup',
          'saveCard',
          'handoff',
          'start',
          'cancel',
          'copy'
        ].includes(name)) ||
      (view === 'selection' &&
        ['pick', 'skillBar', 'barCreate', 'barPin', 'barCombine'].includes(name)) ||
      (view === 'caption' && name === 'capture' && data === 'stop')
    )
  )
    throw new Error('INPUT')
  switch (name) {
    case 'voiceStart': {
      if (view !== 'desk' && view !== 'quick') throw Error('INPUT')
      const req = validate(
        z
          .object({
            id: z.uuid(),
            engine: z.enum(['codex-app', 'codex-cli']),
            text: z.string().trim().min(1).max(maxRead),
            cantonese: z.boolean()
          })
          .strict(),
        data
      )
      windows.send(view === 'desk' ? 'quick' : 'desk', { type: 'stopReading' })
      return reader.start(view, req)
    }
    case 'voiceClose':
      return reader.stop(view, validate(z.uuid(), data))
    case 'lookup': {
      const text = validate(z.string().trim().min(1).max(512), data)
      lexicon ??= new Lexicon(
        app.isPackaged
          ? join(process.resourcesPath, 'japanese')
          : join(app.getAppPath(), 'build/generated/japanese')
      )
      return lexicon.lookup(text)
    }
    case 'chooseCards':
    case 'importCards':
    case 'notebook':
    case 'saveCard':
    case 'discardCard':
    case 'exportCards':
    case 'changeProject':
    case 'importDoc':
      return journalCommand(name, data)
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
    case 'storeDraft': {
      if (skillWork) throw Error('BUSY')
      const added = await library.add(validate(skillSchema, data), true)
      await refreshLibrary()
      return added
    }
    case 'draftSkill':
    case 'trySkill': {
      if (skillWork) throw Error('BUSY')
      const controller = new AbortController()
      skillWork = controller
      try {
        const config = db.runtime()
        if (config.api) config.api = { ...config.api, tools: false }
        if (name === 'draftSkill') {
          const rules = validate(z.array(z.string().trim().min(1).max(1000)).min(1).max(10), data)
          const draft = await generateSkill(config, reusableIntent(rules), controller.signal, transmit)
          return { ...draft, pinned: false }
        }
        const { draft, sample } = validate(
          z.object({ draft: skillSchema, sample: z.string().trim().min(1).max(12000) }),
          data
        )
        return await runTask(
          config,
          { action: 'ask', instruction: '', source: { kind: 'selection', text: sample }, history: [] },
          () => {},
          controller.signal,
          transmit,
          draft.instructions
        )
      } finally {
        skillWork = undefined
      }
    }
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
    case 'editSelection': {
      if (view !== 'quick' || !quick || quick.action !== 'polish' || !writer || running.has('quick'))
        return 'copy'
      const { turn, op } = validate(
        z.object({ turn: z.uuid(), op: z.enum(['status', 'apply', 'undo']) }).strict(),
        data
      )
      sameProject(quick.scope)
      return writer.execute(turn, op)
    }
    case 'quickReady':
      if (view === 'quick' && quick && quick.id === validate(z.uuid(), data)) windows.revealQuick(quick)
      return
    case 'quickInit':
      return view === 'quick' ? quick : null
    case 'handoff': {
      if (view !== 'quick') throw new Error('INPUT')
      const [thread] = validate(historySchema, [data])
      sameProject(thread.scope)
      windows.show()
      for (const turn of thread.turns) {
        const media = quickMedia.get(turn.id)
        if (media) desk({ type: 'replyMedia', id: turn.id, media })
      }
      desk({ type: 'handoff', thread })
      windows.control('quick', 'close')
      return
    }
    case 'skillBar': {
      if (view !== 'selection') throw Error('INPUT')
      const args = validate(z.object({ id: z.uuid(), open: z.boolean() }).strict(), data)
      return windows.skillBar(args.id, args.open)
    }
    case 'barCombine': {
      if (view !== 'selection') throw Error('INPUT')
      const args = validate(
        z.object({ id: z.uuid(), keys: z.array(z.string().min(1).max(63)).min(2).max(4) }).strict(),
        data
      )
      windows.selection.requireSelection(args.id, true)
      return combineSkills(args.keys, skills)
    }
    case 'barPin': {
      if (view !== 'selection') throw Error('INPUT')
      const args = validate(
        z.object({ id: z.uuid(), name: nameSchema, pinned: z.boolean() }).strict(),
        data
      )
      windows.selection.requireSelection(args.id, true)
      const current = await readSkill(library.root, args.name)
      windows.selection.requireSelection(args.id, true)
      await library.save({ ...current, pinned: args.pinned })
      await refreshLibrary()
      return
    }
    case 'barCreate': {
      if (view !== 'selection') throw Error('INPUT')
      const args = validate(
        z
          .object({
            id: z.uuid(),
            title: skillSchema.shape.title,
            instructions: skillSchema.shape.instructions,
            tier: z.enum(['quick', 'standard', 'deep']),
            pinned: z.boolean()
          })
          .strict(),
        data
      )
      windows.selection.requireSelection(args.id, true)
      // Save only the user's own reusable instruction, never the selected material.
      const item = await library.add({
        name: 'pick-' + randomUUID().slice(0, 12).replace('-', ''),
        title: args.title,
        instructions: args.instructions,
        pinned: args.pinned,
        tier: args.tier,
        description:
          args.instructions
            .replace(/[<>\r\n]+/g, ' ')
            .trim()
            .slice(0, 160) || args.title
      })
      await refreshLibrary()
      const ref = windows.barItems.find((s) => s.name === item.name)
      if (!ref) throw Error('SKILL_WRITE')
      return ref
    }
    case 'pick': {
      if (view !== 'selection') throw new Error('INPUT')
      const choice = validate(
        z.object({ id: z.uuid(), action: z.enum(actions), skill: nameSchema.optional() }),
        data
      )
      windows.selection.requireSelection(choice.id)
      const skill = choice.skill ? windows.barItems.find((s) => s.name === choice.skill) : undefined
      if (
        choice.skill &&
        (!skill || choice.action !== 'ask' || (!skill.pinned && !windows.selection.menuOpen))
      )
        throw Error('INVALID_SKILL')
      const { text, edit } = windows.selection.take(choice.id)
      const canEdit = choice.action === 'polish' && !choice.skill && !running.has('quick')
      if (!canEdit) edit?.dispose()
      if (running.has('quick')) {
        windows.show()
        desk({ type: 'picked', action: choice.action, text, skill: choice.skill })
      } else {
        quickMedia.clear()
        reader.stop('quick')
        writer?.dispose()
        writer = canEdit ? edit : undefined
        writer?.capture(text)
        quick = {
          id: choice.id,
          text,
          scope: scope(db.project),
          projectName: db.project?.name,
          action: choice.action,
          skill,
          settings: db.settings
        }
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
        JSON.stringify(args.settings.routes) !== JSON.stringify(db.settings.routes) ||
        args.settings.fast !== db.settings.fast ||
        args.key !== undefined ||
        ['engine', 'baseURL', 'protocol', 'target'].some(
          (key) => args.settings[key as 'engine'] !== db.settings[key as 'engine']
        )
      const redoWarm =
        changed ||
        db.settings.warmCodex !== args.settings.warmCodex ||
        db.settings.autoSelection !== args.settings.autoSelection
      const modeChanged = args.settings.captionEngine !== db.settings.captionEngine
      db.save(args.settings, args.key)
      recentTranslations.clear()
      if ((modeChanged || (changed && !engine)) && liveTranslation) changeSubtitles(false)
      windows.configure(db.settings, prompt)
      if (redoWarm) {
        standby.clear()
        primeCodex()
        stopReading(true)
      }
      return state()
    }
    case 'remember':
      return db.remember(validate(historySchema, data))
    case 'start': {
      const { id, task, engine, scope: key, refresh, selectionId } = validate(taskSchema, data)
      if (view === 'quick' && (!quick || selectionId !== quick.id)) throw new Error('ABORT')
      sameProject(key)
      if (running.has(view)) throw new Error('BUSY')
      const config = db.runtime(view === 'quick' ? engine : undefined)
      let actual: { model: string; tier: import('../shared/routing').Tier } | undefined
      config.onModel = (model, tier) => {
        actual = { model, tier }
        if (running.get(view)?.id === id) windows.send(view, { type: 'modelUsed', id, model, tier })
      }
      const ctrl = new AbortController()
      running.set(view, { id, ctrl })
      let mediaAttached = false
      config.onMedia = (media) => {
        if (ctrl.signal.aborted || running.get(view)?.id !== id) return
        mediaAttached = true
        if (view === 'quick') {
          if (quickMedia.size >= 2) quickMedia.delete(quickMedia.keys().next().value!)
          quickMedia.set(id, media)
        }
        windows.send(view, { type: 'replyMedia', id, media })
      }
      const done = (error?: string) => {
        if (running.get(view)?.id !== id) return
        running.delete(view)
        windows.send(view, { type: 'finish', id, error })
      }
      const run = async () => {
        const chosen = task.skill ? await readSkill(library.root, task.skill) : undefined
        const rules = chosen?.instructions
        if (chosen?.tier) config.forcedTier = chosen.tier
        if (ctrl.signal.aborted || running.get(view)?.id !== id) return
        const input = {
          ...task,
          context: makeContext(
            db.project,
            task.instruction,
            task.source?.text || '',
            config.target,
            view === 'desk' && task.action === 'ask'
          )
        }
        const token =
          db.settings.reuseTranslations !== false ? recentTranslations.key(input, config, key || '') : ''
        const cached = token && !refresh && recentTranslations.get(token)
        if (cached) {
          windows.send(view, {
            type: 'modelUsed',
            id,
            model: cached.model,
            tier: cached.tier,
            reused: true
          })
          windows.send(view, { type: 'delta', id, text: cached.text })
          return
        }
        if (
          rules === jyutpingStarter.instructions &&
          config.engine.startsWith('codex') &&
          db.settings.warmCodex !== false
        )
          reader.warmPlayback()
        const answer = await runTask(
          config,
          input,
          (text) => {
            if (!ctrl.signal.aborted && running.get(view)?.id === id)
              windows.send(view, { type: 'delta', id, text })
          },
          ctrl.signal,
          transmit,
          rules,
          db.settings.warmCodex !== false && config.engine === db.settings.engine ? standby : undefined
        )
        if (
          view === 'quick' &&
          writer &&
          quick?.action === 'polish' &&
          input.action === 'polish' &&
          !input.skill &&
          !input.history.length &&
          !input.instruction &&
          input.source?.text === quick.text &&
          !ctrl.signal.aborted &&
          running.get(view)?.id === id
        )
          await writer.prepare(id, quick.text, answer)
        if (token && actual && !mediaAttached && !ctrl.signal.aborted)
          recentTranslations.put(token, { ...actual, text: answer })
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
    case 'practice': {
      const { session, on, speed, mask } = validate(
        z.object({
          session: z.uuid(),
          on: z.boolean(),
          speed: z.union([z.literal(1), z.literal(0.8)]),
          mask: z.enum(['show', 'source', 'hidden'])
        }),
        data
      )
      const stream = checkedSession(session)
      if (stream.info.status !== 'listening') throw Error('REPLAY_GONE')
      if (!on) releaseKeys()
      const keys = on && bindListening(stream)
      stream.setPractice(on, mask, speed, keys)
      if (on && !keys) desk({ type: 'notice', code: 'REPLAY_KEYS' })
      return
    }
    case 'replay': {
      const { session, index, previous } = validate(
        z.object({ session: z.uuid(), index: z.number().int().nonnegative(), previous: z.boolean() }),
        data
      )
      const clip = checkedSession(session).play(index, previous)
      desk({ type: 'replay', clip })
      return
    }
    case 'replayDone':
      return live?.done(validate(z.uuid(), data))
    case 'correct': {
      const { session, index, text } = validate(
        z.object({
          session: z.uuid(),
          index: z.number().int().nonnegative(),
          text: z.string().trim().min(1).max(2400)
        }),
        data
      )
      const cue = checkedSession(session).correct(index, text)
      const event: EventData = { type: 'corrected', index, cue }
      desk(event)
      windows.send('caption', event)
      return
    }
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
  const endSelection = () => {
    standby.clear()
    stopReading(true)
    recentTranslations.clear()
    windows?.selection.dismiss()
    if (quick) windows.control('quick', 'close')
  }
  powerMonitor.on('lock-screen', endSelection)
  powerMonitor.on('suspend', endSelection)
  library = new Library(join(app.getPath('userData'), 'skills'))
  windows = new Windows(
    db,
    () => {
      reader.stop('quick')
      quickMedia.clear()
      writer?.dispose()
      writer = undefined
      quick = null
      running.get('quick')?.ctrl.abort()
      running.delete('quick')
    },
    primeCodex
  )
  await refreshLibrary()
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  setCliProxyResolver((url) => session.defaultSession.resolveProxy(url))
  ipcMain.handle('lingospan:command', async (evt, name, data) => {
    if (evt.senderFrame !== evt.sender.mainFrame) return { ok: false, error: 'INPUT' }
    try {
      if (reader.isWorker(evt.sender)) return { ok: true, value: await reader.command(name, data) }
      const view = windows.isAllowed(evt.sender)
      if (!view) throw Error('INPUT')
      return { ok: true, value: await command(view, name, data) }
    } catch (e) {
      return { ok: false, error: errorCode(e) }
    }
  })
  windows.start()
  if (!db.configError) primeCodex()
  painter = new ScreenService(windows, db, transmit)
  painter.start()
  app.on('activate', () => windows.show())
  app.on('second-instance', () => windows.show())
  app.on('before-quit', () => {
    if (quitting) return
    quitting = true
    reader.shutdown()
    standby.clear()
    writer?.dispose()
    lexicon?.close()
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
