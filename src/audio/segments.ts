// Input comes from the Penumbra transport: signed 16-bit little endian mono, 16 kHz.
export interface Segment {
  id: number
  start: number
  end: number
  final: boolean
  pcm: Buffer
}
const frame = 640 // 20 ms
const frameMs = 20
function level(buf: Buffer) {
  let energy = 0
  for (let i = 0; i < buf.length - 1; i += 2) energy += buf.readInt16LE(i) ** 2
  return Math.sqrt(energy / (buf.length / 2 || 1))
}

export class Segmenter {
  private carry: Buffer = Buffer.alloc(0)
  private frames: Buffer[] = []
  private cursor = 0
  private voiced = 0
  private silent = 0
  private id = 0
  private lastInterim = 0
  private previousEnd = 0
  private noise = 25
  private open = false

  constructor(
    private emit: (s: Segment) => void,
    private partials = true
  ) {}
  feed(input: Uint8Array) {
    const all = this.carry.length ? Buffer.concat([this.carry, input]) : Buffer.from(input)
    let offset = 0
    for (; offset + frame <= all.length; offset += frame) this.take(all.subarray(offset, offset + frame))
    this.carry = all.subarray(offset)
  }
  private take(buf: Buffer) {
    const rms = level(buf)
    const audible = rms > Math.max(75, Math.min(320, this.noise * 3))
    this.cursor += frameMs
    if (!audible && !this.open) this.noise = 0.94 * this.noise + 0.06 * rms
    this.frames.push(buf)
    if (!this.open && !audible) {
      if (this.frames.length > 12) this.frames.shift()
      return
    }
    if (audible) {
      this.voiced++
      this.silent = 0
      this.open = true
    } else this.silent++
    const len = this.frames.length
    if (this.silent >= 20 || len >= 400 || (len >= 270 && this.silent >= 5)) this.endPhrase()
    else if (this.partials && this.voiced >= 18 && len - this.lastInterim >= 55) {
      this.lastInterim = len
      this.submit(false)
    }
  }
  private submit(final: boolean) {
    const end = Math.max(1, this.cursor - Math.max(0, this.silent - 5) * frameMs)
    const start = Math.max(this.previousEnd, this.cursor - this.frames.length * frameMs)
    this.emit({ id: this.id, start, end, final, pcm: Buffer.concat(this.frames) })
    if (final) this.previousEnd = end
  }
  private endPhrase() {
    if (this.voiced >= 5) this.submit(true)
    this.frames = []
    this.open = false
    this.id++
    this.lastInterim = this.silent = this.voiced = 0
  }
  // WASAPI can stop delivering frames entirely when no app is playing.
  syncSilence(elapsedMs: number) {
    if (elapsedMs - this.cursor < 360) return
    if (this.open) this.flush()
    this.frames = []
    this.cursor = Math.floor(elapsedMs / frameMs) * frameMs
  }
  flush() {
    if (this.carry.length > 1) {
      const last = Buffer.alloc(frame)
      this.carry.copy(last)
      this.take(last)
    }
    this.carry = Buffer.alloc(0)
    this.endPhrase()
  }
}
