import { ReplayBuffer } from './replay'
import type { Listening } from '../shared/events'
import { utilityProcess, type UtilityProcess } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { childEnvironment } from '../harness/environment'
import { NativeSystemAudioCapture } from './native-capture'
import { Segmenter, type Segment } from './segments'
import { errorCode } from '../shared/errors'
import type { AudioInfo } from '../shared/events'
import type { Cue } from '../shared/types'

const audioFailure = (code: string) =>
  code === 'permission-denied'
    ? 'AUDIO_PERMISSION'
    : code === 'unsupported'
      ? 'AUDIO_UNSUPPORTED'
      : 'AUDIO_FAILED'

export class CaptionSession {
  readonly id = randomUUID()
  readonly lines: Cue[] = []
  info: AudioInfo = { status: 'idle', level: 0, count: 0, partial: '' }
  private replay = new ReplayBuffer()
  private mask: Listening['mask'] = 'show'
  private speed: Listening['speed'] = 1
  private hotkeys = false
  private playbackIndex?: number
  private elapsed() {
    return this.started ? Math.max(0, performance.now() - this.started) : 0
  }
  private practice() {
    return {
      on: this.replay.enabled,
      mask: this.mask,
      speed: this.speed,
      hotkeys: this.hotkeys,
      clips: this.replay.indexes,
      playing: this.playbackIndex
    }
  }
  setPractice(on: boolean, mask: Listening['mask'], speed: Listening['speed'], hotkeys: boolean) {
    if (this.ended || this.info.status !== 'listening') throw Error('REPLAY_GONE')
    const now = this.elapsed(),
      wasPlaying = this.replay.token
    this.replay.set(on, now)
    if (!on) {
      this.playbackIndex = undefined
      if (wasPlaying) this.suppressUntil = now + 450
    }
    this.mask = on ? mask : 'show'
    this.speed = speed
    this.hotkeys = on && hotkeys
    this.changed({})
  }
  private suppressUntil = 0
  play(index: number, previous = false) {
    if (this.info.status !== 'listening') throw Error('REPLAY_GONE')
    const token = randomUUID()
    const bytes = this.replay.begin(index, previous, this.elapsed(), this.speed, token)
    this.playbackIndex = index
    this.changed({})
    return { token, bytes, speed: this.speed }
  }
  done(token: string) {
    if (token !== this.replay.token) return
    this.replay.finish(token, this.elapsed())
    this.playbackIndex = undefined
    this.changed({})
  }
  correct(index: number, text: string) {
    const line = this.lines[index]
    if (!line) throw Error('INPUT')
    const next = {
      ...line,
      text,
      translation: text === line.text ? line.translation : undefined,
      corrected: true
    }
    this.lines[index] = next
    if (index === this.lines.length - 1) {
      this.info.last = next
      this.changed({ last: next })
    }
    return next
  }
  private segmenter = new Segmenter((s) => this.enqueue(s))
  private worker?: UtilityProcess
  private active?: Segment
  private pending: Segment[] = []
  private timer?: NodeJS.Timeout
  private watch?: NodeJS.Timeout
  private started = 0
  private lastPacket = 0
  private ended = false
  private published = 0

  constructor(
    private folder: string,
    private notify: (state: AudioInfo, cue?: Cue) => void,
    private capture: Pick<
      NativeSystemAudioCapture,
      'start' | 'activate' | 'stop'
    > = new NativeSystemAudioCapture()
  ) {}

  private changed(patch: Partial<AudioInfo>, cue?: Cue) {
    if (this.ended) return
    this.info = {
      ...this.info,
      ...patch,
      session: this.id,
      practice: this.practice(),
      count: this.lines.length
    }
    this.notify(this.info, cue)
  }

  start() {
    if (this.info.status !== 'idle' || this.ended) return
    this.changed({ status: 'loading' })
    try {
      this.worker = utilityProcess.fork(join(__dirname, 'recognizer.js'), [this.folder], {
        serviceName: 'LingoSpan ASR',
        env: childEnvironment('audio'),
        stdio: 'ignore'
      })
      this.watchdog(45000)
      this.worker.on('exit', () => {
        if (!this.ended) this.close('MODEL_LOAD')
      })
      this.worker.on('error', () => this.close('MODEL_LOAD'))
      this.worker.on('message', (msg) => {
        if (this.ended) return
        if (msg.type === 'failure') return this.close(errorCode(msg.code, 'MODEL_LOAD'))
        if (msg.type === 'ready') {
          clearTimeout(this.watch)
          void this.open()
          return
        }
        if (msg.type !== 'result' || msg.id !== this.active?.id) return
        clearTimeout(this.watch)
        const cue: Cue = msg.cue
        if (msg.final) {
          if (cue.text) {
            if (this.active) this.replay.add(this.lines.length, this.active, this.elapsed())
            this.lines.push(cue)
            this.changed({ partial: '', last: cue }, cue)
          } else this.changed({ partial: '' })
        } else if (cue.text) this.changed({ partial: cue.text })
        this.active = undefined
        this.pump()
      })
    } catch {
      this.close('MODEL_LOAD')
    }
  }

  private async open() {
    try {
      await this.capture.start(this.id, {
        onAudio: (buf) => {
          if (this.ended) return
          this.lastPacket = performance.now()
          const elapsed = this.elapsed()
          this.segmenter.feed(
            this.replay.muted(elapsed) || elapsed < this.suppressUntil
              ? new Uint8Array(buf.byteLength)
              : new Uint8Array(buf)
          )
        },
        onDiagnostics: (d) => {
          if (Date.now() - this.published > 120) {
            this.published = Date.now()
            this.changed({ level: Math.min(1, d.rms * 9) })
          }
        },
        onError: (code) => this.close(audioFailure(code))
      })
      if (this.ended) return
      this.lastPacket = this.started = performance.now()
      this.changed({ status: 'listening' })
      if (!this.capture.activate(this.id)) return this.close('AUDIO_FAILED')
      this.timer = setInterval(() => {
        // Slow callbacks and clock drift are not evidence of silence. Only
        // compensate when the OS has actually stopped delivering frames.
        const now = performance.now()
        if (this.replay.enabled) {
          const count = this.replay.size
          this.replay.evict(this.elapsed())
          const expired = this.playbackIndex !== undefined && !this.replay.muted(this.elapsed())
          if (expired) this.playbackIndex = undefined
          if (count !== this.replay.size || expired) this.changed({})
        }
        if (now - this.lastPacket >= 400) this.segmenter.syncSilence(now - this.started)
        if (Date.now() - this.published > 600 && this.info.level) this.changed({ level: 0 })
      }, 250)
    } catch (e) {
      this.close(audioFailure((e as Error).message))
    }
  }

  private watchdog(ms: number) {
    clearTimeout(this.watch)
    this.watch = setTimeout(() => this.close('MODEL_LOAD'), ms)
  }

  private enqueue(s: Segment) {
    if (this.ended) return
    // Discard stale partial revisions only. A final sentence is never
    // silently dropped to let a new utterance cut in front of it.
    this.pending = this.pending.filter((job) => job.final)
    if (this.pending.length >= 10) return this.close('AUDIO_BACKLOG')
    this.pending.push(s)
    this.pump()
  }
  private pump() {
    if (this.ended || this.active || !this.worker) return
    const next = this.pending.shift()
    if (!next) {
      if (this.info.status === 'finishing') this.close()
      return
    }
    this.active = next
    this.watchdog(30000)
    try {
      this.worker.postMessage({ ...next, pcm: Uint8Array.from(next.pcm) })
    } catch {
      this.close('MODEL_LOAD')
    }
  }
  stop() {
    if (this.ended || this.info.status === 'finishing') return
    if (this.info.status !== 'listening') return this.close()
    this.capture.stop(this.id)
    clearInterval(this.timer)
    this.replay.clear()
    this.mask = 'show'
    this.playbackIndex = undefined
    this.hotkeys = false
    this.changed({ status: 'finishing', level: 0 })
    this.segmenter.flush()
    this.pump()
  }
  close(error?: string) {
    if (this.ended) return
    this.ended = true
    clearInterval(this.timer)
    clearTimeout(this.watch)
    this.capture.stop(this.id)
    this.worker?.kill()
    this.worker = undefined
    this.segmenter = new Segmenter(() => {})
    this.pending = []
    this.active = undefined
    this.replay.clear()
    this.mask = 'show'
    this.playbackIndex = undefined
    this.hotkeys = false
    this.info = { ...this.info, practice: this.practice(), status: 'idle', level: 0, partial: '', error }
    this.notify(this.info)
  }
}
