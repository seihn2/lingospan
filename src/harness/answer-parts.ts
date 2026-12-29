import { matchesReading } from '../shared/voice'
import { type ReplyAsset, maxAssetBytes } from '../shared/answer'

function base64(data: unknown, limit: number) {
  if (
    typeof data !== 'string' ||
    !data ||
    data.length > 4 * Math.ceil(limit / 3) ||
    data.length % 4 === 1 ||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)
  )
    return
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length && bytes.length <= limit) return bytes
}
function wave(pcm: Buffer) {
  if (pcm.length % 2) return
  const b = Buffer.alloc(44)
  b.write('RIFF')
  b.writeUInt32LE(36 + pcm.length, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(24000, 24)
  b.writeUInt32LE(48000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([b, pcm])
}
function sound(bytes: Buffer, format: string) {
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return bytes
  if (
    bytes.toString('ascii', 0, 3) === 'ID3' ||
    // PCM16 frequently begins with 0xffff (a sample of -1). A frame
    // sync prefix is only meaningful when the stream isn't raw PCM.
    (format !== 'pcm16' && bytes[0] === 255 && (bytes[1] & 224) === 224) ||
    ['OggS', 'fLaC'].includes(bytes.toString('ascii', 0, 4)) ||
    bytes.toString('ascii', 4, 8) === 'ftyp' ||
    bytes.readUInt32BE(0) === 0x1a45dfa3
  )
    return bytes
  if (format === 'pcm16') return wave(bytes)
}
type Pending = {
  offset: number
  whole: boolean
  chunks: Buffer[]
  transcript: string
  format: string
  invalid?: boolean
}
// Use the provider's typed answer parts. Do not scrape HTML, interpret model
// text as bytes, resolve remote URLs, or retain the raw protocol messages.
export class AnswerParts {
  private audio = new Map<string, Pending>()
  private answerId = 'answer'
  private images = new Map<string, ReplyAsset>()
  private remaining = maxAssetBytes
  private used = 0
  private bytes(data: unknown) {
    if (this.remaining <= 0 || this.used >= 6000) return
    const b = base64(data, this.remaining)
    if (b) {
      this.remaining -= b.length
      this.used++
    }
    return b
  }
  private add(id: string, p: any, offset: number, whole: boolean, stream: boolean) {
    if (!p || typeof p !== 'object' || id.length > 200) return
    let item = this.audio.get(id)
    if (!item) {
      if (this.audio.size >= 8) return
      item = { offset, whole, chunks: [], transcript: '', format: stream ? 'pcm16' : '' }
      this.audio.set(id, item)
    }
    if (typeof p.format === 'string') item.format = p.format.slice(0, 20).toLowerCase()
    if (typeof p.transcript === 'string')
      item.transcript = ((stream ? item.transcript : '') + p.transcript).slice(0, 48000)
    if (item.invalid || !p.data || (!stream && item.chunks.length)) return
    const chunk = this.bytes(p.data)
    if (!chunk) item.invalid = true
    else item.chunks.push(chunk)
  }
  private picture(id: string, data: unknown, offset: number) {
    if (this.images.has(id) || id.length > 200 || this.images.size >= 6) return
    const bytes = this.bytes(data)
    if (!bytes) return
    const sig = bytes.toString('hex', 0, 8)
    const type =
      sig === '89504e470d0a1a0a'
        ? 'png'
        : sig.startsWith('ffd8ff')
          ? 'jpeg'
          : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
            ? 'webp'
            : null
    if (type)
      this.images.set(id, { kind: 'image', offset, mime: 'image/' + type, bytes: new Uint8Array(bytes) })
  }
  consume(chunk: unknown, offset: number) {
    const raw = chunk as any
    if (!raw || typeof raw !== 'object') return
    const first = raw.choices?.[0]
    const part = first?.delta ?? first?.message
    if (part?.audio) {
      if (typeof part.audio.id === 'string' && part.audio.id) this.answerId = 'answer.' + part.audio.id
      this.add(this.answerId, part.audio, offset, true, !!first.delta)
    }
    const id = String(raw.item_id ?? raw.output_index ?? 0) + '.' + String(raw.content_index ?? 0)
    switch (raw.type) {
      case 'response.audio.delta':
      case 'response.output_audio.delta':
        this.add(id, { data: raw.delta, format: raw.format }, offset, false, true)
        break
      case 'response.audio_transcript.delta':
      case 'response.output_audio_transcript.delta':
        this.add(id, { transcript: raw.delta }, offset, false, true)
        break
      case 'response.audio_transcript.done':
      case 'response.output_audio_transcript.done':
        this.add(id, { transcript: raw.transcript }, offset, false, false)
        break
      case 'response.content_part.done':
        if (raw.part?.type === 'output_audio' || raw.part?.type === 'audio')
          this.add(id, raw.part, offset, false, false)
        break
      case 'response.output_item.done':
        if (raw.item?.type === 'image_generation_call')
          this.picture(String(raw.item.id ?? id), raw.item.result, offset)
        if (raw.item?.type === 'message' && Array.isArray(raw.item.content)) {
          // Some adapters only send the completed message. Use the same
          // identity as the delta stream and never concatenate the final copy.
          for (const [index, part] of raw.item.content.slice(0, 32).entries()) {
            if (part?.type !== 'output_audio' && part?.type !== 'audio') continue
            this.add(
              String(raw.item.id ?? raw.output_index ?? 0) + '.' + index,
              part,
              offset,
              false,
              false
            )
          }
        }
        break
    }
  }
  transcript() {
    return [...this.audio.values()]
      .map((p) => p.transcript.trim())
      .filter(Boolean)
      .join('\n')
  }
  finish(text = '') {
    const media = [...this.images.values()]
    for (const entry of this.audio.values()) {
      if (entry.invalid || !entry.chunks.length) continue
      const b = Buffer.concat(entry.chunks)
      if (b.length < 4) continue
      const data = sound(b, entry.format)
      if (!data) continue
      const whole =
        entry.whole &&
        this.audio.size === 1 &&
        (!text.trim() || matchesReading(entry.transcript, text) || (!entry.transcript && !entry.offset))
      media.push({
        kind: 'audio',
        whole,
        transcript: entry.transcript,
        offset: entry.offset,
        bytes: new Uint8Array(data)
      })
    }
    return media.sort((a, b) => a.offset - b.offset)
  }
}
