import { app, BrowserWindow, type WebContents } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { CodexReader } from '../harness/codex-reader'
import { audioOnlySdp, voiceRate, passages, type ReadJob } from '../shared/voice'
import type { EventData } from '../shared/events'
import { errorCode } from '../shared/errors'
import { validate } from './validate'

type Owner = 'desk' | 'quick'
type Host = { win: BrowserWindow; ready: Promise<void> }
type Run = {
  id: string
  owner: Owner
  host: Host
  job: ReadJob
  lines: string[]
  samples: number
  offer?: (value: string) => void
  answer: Promise<string>
  timer?: NodeJS.Timeout
}

// On Windows RTCPeerConnection can synchronously block its renderer for
// seconds. Only an explicit click opens a Codex voice session. Native
// attachments and cached recordings do not need a transport.
export class VoiceRelay {
  private host?: Host
  private current?: Run
  private readonly native = new CodexReader()
  private retire?: NodeJS.Timeout
  constructor(private send: (view: Owner, event: EventData) => void) {}
  isWorker(contents: WebContents) {
    const win = this.host?.win
    return win && !win.isDestroyed() && win.webContents === contents
  }
  private create() {
    if (this.host && !this.host.win.isDestroyed()) return this.host
    const win = new BrowserWindow({
      show: false,
      width: 1,
      height: 1,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
        backgroundThrottling: false,
        additionalArguments: ['--lingospan-view=reader']
      }
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('will-attach-webview', (e) => e.preventDefault())
    const server = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
    const ready = server
      ? win.loadURL(new URL('reader.html', server).href)
      : win.loadFile(join(__dirname, '../renderer/reader.html'))
    const host = (this.host = { win, ready })
    const gone = () => {
      if (this.host !== host) return
      this.host = undefined
      if (this.current?.host === host) this.finish(this.current, 'VOICE_UNAVAILABLE')
      if (!win.isDestroyed()) win.destroy()
    }
    win.webContents.once('render-process-gone', gone)
    win.once('closed', gone)
    void ready.catch(gone)
    return host
  }
  private emit(run: Run, event: EventData) {
    if (this.host === run.host && !run.host.win.isDestroyed())
      run.host.win.webContents.send('lingospan:event', event)
  }
  private watch(run: Run, ms: number) {
    clearTimeout(run.timer)
    run.timer = setTimeout(() => this.finish(run, 'VOICE_TIMEOUT'), ms)
    run.timer.unref()
  }
  private finish(run: Run, error?: string) {
    if (this.current !== run) return
    this.current = undefined
    clearTimeout(run.timer)
    this.native.stop(run.owner, run.id)
    if (error) this.emit(run, { type: 'cancelVoice', id: run.id })
    this.send(run.owner, { type: 'voiceEnd', id: run.id, error })
    if (this.host === run.host) this.releaseLater()
  }
  private releaseLater() {
    clearTimeout(this.retire)
    this.retire = setTimeout(() => this.shutdown(), 30000)
    this.retire.unref()
  }
  // Only the explicit pronunciation skill hints that playback is likely.
  // Prepare Chromium locally while the text is being translated. Never send
  // the selection, an offer or a voice prompt, or start a second Codex.
  warmPlayback() {
    if (this.current) return
    try {
      const host = this.create()
      this.releaseLater()
      void host.ready
        .then(() => {
          if (this.host === host && !this.current && !host.win.isDestroyed())
            host.win.webContents.send('lingospan:event', { type: 'warmPlayback' })
        })
        .catch(() => {})
    } catch {
      /* Playback is optional and must not block translation. */
    }
  }
  stop(owner?: string, id?: string) {
    const run = this.current
    if (run && (!owner || run.owner === owner) && (!id || run.id === id)) this.finish(run, 'ABORT')
  }
  shutdown() {
    this.stop()
    clearTimeout(this.retire)
    const win = this.host?.win
    this.host = undefined
    if (win && !win.isDestroyed()) win.destroy()
  }
  start(owner: Owner, job: ReadJob) {
    const lines = passages(job.text)
    if (!lines.length) throw Error('VOICE_SILENT')
    this.stop()
    clearTimeout(this.retire)
    const host = this.create()
    let offer!: (value: string) => void
    const pending = new Promise<string>((yes) => {
      offer = yes
    })
    const answer = this.native.begin(owner, { id: job.id, engine: job.engine, offer: pending })
    const run = (this.current = { owner, job, id: job.id, lines, host, offer, answer, samples: 0 })
    this.watch(run, 45000)
    void answer.catch((e) => this.finish(run, errorCode(e, 'VOICE_UNAVAILABLE')))
    void host.ready
      .then(() => {
        if (this.current === run) this.emit(run, { type: 'readVoice', job })
      })
      .catch(() => this.finish(run, 'VOICE_UNAVAILABLE'))
  }
  async command(name: string, data: unknown) {
    const run = this.current
    if (!run || !data || typeof data !== 'object' || !('id' in data) || data.id !== run.id)
      throw Error('ABORT')
    const { owner, job, id } = run
    // Check the exact engine and passage chosen by the user. The renderer
    // cannot select another account, provide new prompts, or call other IPCs.
    switch (name) {
      case 'voiceOpen': {
        if (
          !run.offer ||
          !('engine' in data) ||
          data.engine !== job.engine ||
          !('offer' in data) ||
          !audioOnlySdp(data.offer)
        )
          throw Error('INPUT')
        run.offer(data.offer)
        run.offer = undefined
        const answer = await run.answer
        if (this.current !== run) throw Error('ABORT')
        this.watch(run, 32000)
        return answer
      }
      case 'voiceLine': {
        if (
          run.offer ||
          !run.lines.length ||
          !('text' in data) ||
          data.text !== run.lines[0] ||
          !('cantonese' in data) ||
          data.cantonese !== job.cantonese
        )
          throw Error('INPUT')
        const text = run.lines.shift()!
        this.watch(run, 65000 + text.length * 350)
        await this.native.line(owner, { id, text, cantonese: job.cantonese }, (key, complete) => {
          if (run === this.current) this.emit(run, { type: 'voiceProgress', id: key, complete })
        })
        if (run === this.current) this.watch(run, 30000)
        return
      }
      case 'voiceBlock': {
        if (
          run.offer ||
          !('samples' in data) ||
          !(data.samples instanceof Float32Array) ||
          !data.samples.length
        )
          throw Error('INPUT')
        run.samples += data.samples.length
        if (run.samples > 600 * voiceRate) throw Error('VOICE_LONG')
        this.send(owner, { type: 'voiceBlock', id, samples: data.samples })
        return
      }
      case 'voiceEnd': {
        const { error } = validate(
          z.object({ id: z.uuid(), error: z.string().max(64).optional() }).strict(),
          data
        )
        this.finish(
          run,
          error
            ? errorCode(error, 'VOICE_UNAVAILABLE')
            : run.lines.length || !run.samples
              ? 'VOICE_SILENT'
              : undefined
        )
        return
      }
      default:
        throw Error('INPUT')
    }
  }
}
