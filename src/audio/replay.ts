import type { Segment } from './segments'

// The capture transport is 16 kHz, mono, signed 16 bit. A session only retains
// complete final clips inside the last 30 seconds. Expiry also runs in silence.
export const BYTES_PER_MS = 32
const keep = 30_000
export class ReplayBuffer {
  enabled = false
  private after = 0
  private clips = new Map<number, { start: number; end: number; data: Buffer }>()
  private mutedUntil = 0
  private playing = ''
  get size() {
    return this.clips.size
  }
  get indexes() {
    return [...this.clips.keys()]
  }
  get token() {
    return this.playing
  }
  set(on: boolean, elapsed: number) {
    if (!on || !this.enabled) {
      this.clear()
      this.enabled = on
      this.after = elapsed
    }
  }
  clear() {
    this.enabled = false
    for (const clip of this.clips.values()) clip.data.fill(0)
    this.clips.clear()
    this.playing = ''
    this.mutedUntil = 0
  }
  evict(elapsed: number) {
    for (const [key, clip] of this.clips) {
      if (clip.start >= elapsed - keep) continue
      clip.data.fill(0)
      this.clips.delete(key)
    }
  }
  add(index: number, segment: Segment, now: number) {
    if (!this.enabled || !segment.final || segment.start < this.after || segment.start < now - keep)
      return
    const n = Math.min(segment.pcm.byteLength, Math.floor((segment.end - segment.start) * BYTES_PER_MS))
    if (n <= 0 || n > keep * BYTES_PER_MS) return
    this.evict(now)
    this.clips.set(index, {
      start: segment.start,
      end: segment.end,
      data: Buffer.from(segment.pcm.subarray(0, n))
    })
  }
  begin(index: number, previous: boolean, now: number, speed: 1 | 0.8, token: string) {
    this.evict(now)
    const current = this.clips.get(index)
    const prior = previous ? this.clips.get(index - 1) : undefined
    if (!this.enabled || !current || (previous && !prior)) throw Error('REPLAY_GONE')
    const result = prior
      ? Buffer.concat([prior.data, Buffer.alloc(BYTES_PER_MS * 110), current.data])
      : current.data
    this.playing = token
    this.mutedUntil = now + result.length / BYTES_PER_MS / speed + 2000
    return Uint8Array.from(result)
  }
  finish(token: string, now: number) {
    if (this.playing !== token || !token) return
    this.mutedUntil = now + 400
    this.playing = ''
  }
  muted(now: number) {
    return now < this.mutedUntil
  }
}
