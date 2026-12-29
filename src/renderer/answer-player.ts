import type { AudioAsset } from '../shared/answer'
import { voiceRate, type CodexEngine } from '../shared/voice'
import { errorCode } from '../shared/errors'
import { stopPlayback } from './audio-playback'
import { readVoice } from './voice-client'

export type Source = {
  key: string
  text: string
  cantonese: boolean
  engine?: CodexEngine
  audio?: AudioAsset
}
export type PlayerState = {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'failed'
  position: number
  duration: number
  bars: number[]
  rate: number
  error?: string
  more?: boolean
}
export const idle: PlayerState = { status: 'idle', position: 0, duration: 0, bars: [], rate: 1 }
const cache = new Map<string, { clips: AudioBuffer[]; size: number }>()
let selected: Player | undefined
export function stopReading(clear = false) {
  selected?.end()
  if (clear) cache.clear()
}
function remember(key: string, clips: AudioBuffer[]) {
  const size = clips.reduce((sum, clip) => sum + clip.length * clip.numberOfChannels * 4, 0)
  const limit = 24 * 1024 * 1024
  if (!size || size > limit) return
  cache.delete(key)
  let total = size
  for (const item of cache.values()) total += item.size
  while (cache.size && (total > limit || cache.size >= 10)) {
    const oldest = cache.keys().next().value!
    total -= cache.get(oldest)!.size
    cache.delete(oldest)
  }
  cache.set(key, { size, clips })
}
function peaks(clips: AudioBuffer[]) {
  const size = clips.reduce((n, c) => n + c.length, 0)
  const points = new Array<number>(56).fill(0)
  let previous = 0
  for (const clip of clips) {
    const data = clip.getChannelData(0)
    const step = Math.max(1, Math.floor(size / 50000))
    for (let i = 0; i < data.length; i += step) {
      const k = Math.floor(((previous + i) * points.length) / size)
      points[k] = Math.max(points[k], Math.abs(data[i]))
    }
    previous += data.length
  }
  const max = Math.max(0.01, ...points)
  return points.map((v) => Math.sqrt(v / max))
}
export class Player {
  private ctx?: AudioContext
  private scheduled = new Set<AudioBufferSourceNode>()
  private until = 0
  private abort = new AbortController()
  private clips: AudioBuffer[] = []
  private state = idle
  private t0 = 0
  private p0 = 0
  private timer?: ReturnType<typeof setInterval>
  constructor(private notify: (s: PlayerState) => void) {}
  private patch(part: Partial<PlayerState>) {
    this.state = { ...this.state, ...part }
    this.notify(this.state)
  }
  async start(item: Source, speed = 1) {
    stopReading()
    stopPlayback()
    selected = this
    this.patch({ ...idle, status: 'loading', more: true, rate: speed })
    const { signal } = this.abort
    try {
      // Skip opening an output device entirely for a cancelled voice request.
      const open = async () => {
        signal.throwIfAborted()
        const ctx = (this.ctx = new AudioContext({ sampleRate: voiceRate }))
        if (ctx.state !== 'running') await ctx.resume()
        signal.throwIfAborted()
        return ctx
      }
      const hit = cache.get(item.key)
      if (hit) {
        await open()
        this.collect(hit.clips)
      } else if (item.audio) {
        const ctx = await open()
        const buf = await ctx.decodeAudioData(new Uint8Array(item.audio.bytes).buffer)
        signal.throwIfAborted()
        if (!Number.isFinite(buf.duration) || buf.duration <= 0 || buf.duration > 600)
          throw Error('VOICE_FORMAT')
        this.collect([buf])
      } else if (item.engine) {
        for await (const clip of readVoice(item.engine, item.text, item.cantonese, signal)) {
          if (!this.ctx) await open()
          signal.throwIfAborted()
          if (this.state.duration + clip.duration > 600) throw Error('VOICE_LONG')
          this.collect([...this.clips, clip])
        }
      }
      if (!this.clips.length) throw Error('VOICE_SILENT')
      remember(item.key, this.clips)
      this.patch({ more: false })
      this.pump()
    } catch (e) {
      if (!signal.aborted) {
        this.end()
        this.patch({
          ...idle,
          status: 'failed',
          error: errorCode(e, item.audio ? 'VOICE_FORMAT' : 'VOICE_UNAVAILABLE')
        })
      }
    }
  }
  private collect(clips: AudioBuffer[]) {
    this.clips = clips
    this.patch({ duration: clips.reduce((n, c) => n + c.duration, 0), bars: peaks(clips) })
    this.pump()
  }
  private position() {
    return this.scheduled.size && this.ctx
      ? Math.min(this.until, this.p0 + Math.max(0, this.ctx.currentTime - this.t0) * this.state.rate)
      : this.state.position
  }
  private pump() {
    if (!this.ctx || this.state.status === 'paused') return
    const ctx = this.ctx
    if (!this.scheduled.size) {
      if (this.state.position >= this.state.duration - 0.0001) {
        if (!this.state.more) this.end()
        else this.patch({ status: 'loading' })
        return
      }
      this.p0 = this.until = this.state.position
      this.t0 = ctx.currentTime + 0.025
      this.timer = setInterval(() => this.patch({ position: this.position() }), 85)
    }
    // Schedule contiguous blocks on the audio clock. Starting the next
    // block in onended would add a renderer-sized gap at every boundary.
    let from = 0
    for (const clip of this.clips) {
      const end = from + clip.duration
      if (end > this.until + 0.0001) {
        const node = ctx.createBufferSource()
        node.buffer = clip
        node.playbackRate.value = this.state.rate
        node.connect(ctx.destination)
        this.scheduled.add(node)
        node.onended = () => {
          if (!this.scheduled.delete(node)) return
          node.disconnect()
          if (this.scheduled.size) return
          clearInterval(this.timer)
          this.patch({ position: this.until })
          this.pump()
        }
        const when = this.t0 + (this.until - this.p0) / this.state.rate
        if (when < ctx.currentTime) this.t0 += ctx.currentTime - when
        node.start(Math.max(when, ctx.currentTime), Math.max(0, this.until - from))
        this.until = end
      }
      from = end
    }
    if (this.state.status !== 'playing') this.patch({ status: 'playing' })
  }
  private disconnect() {
    clearInterval(this.timer)
    for (const node of this.scheduled) {
      node.onended = null
      node.stop()
      node.disconnect()
    }
    this.scheduled.clear()
  }
  pause() {
    const position = this.position()
    this.disconnect()
    this.patch({ position, status: 'paused' })
  }
  resume() {
    this.patch({ status: 'playing' })
    this.pump()
  }
  seek(value: number, rate = this.state.rate) {
    this.disconnect()
    this.patch({ position: Math.min(this.state.duration, Math.max(0, value)), rate })
    this.pump()
  }
  end() {
    if (selected === this) selected = undefined
    this.abort.abort()
    this.disconnect()
    void this.ctx?.close().catch(() => {})
    this.ctx = undefined
    this.clips = []
    this.patch({ status: 'idle', position: 0, more: false })
  }
}
