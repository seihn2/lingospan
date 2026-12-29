import { join } from 'node:path'
import { modelAvailable } from './model'
import type { Cue } from '../shared/types'
import { Segmenter } from './segments'

export async function initializeASR(folder: string) {
  if (!(await modelAvailable(folder, true))) throw new Error('MODEL_INVALID')
  // Native libraries and weights live only in a dedicated utility process or the file CLI.
  const sherpa = require('sherpa-onnx-node')
  const engine = new sherpa.OfflineRecognizer({
    modelConfig: {
      senseVoice: {
        model: join(folder, 'model.int8.onnx'),
        language: 'auto',
        useInverseTextNormalization: 1
      },
      tokens: join(folder, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu'
    }
  })
  return (bytes: Uint8Array): string => {
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const samples = new Float32Array(buf.length >> 1)
    for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2) / 32768
    const stream = engine.createStream()
    stream.acceptWaveform({ samples, sampleRate: 16000 })
    engine.decode(stream)
    return String(engine.getResult(stream).text || '')
      .replace(/<\|[^|]*\|>/g, '')
      .trim()
  }
}

export async function transcribeWav(input: string, folder: string, signal: AbortSignal) {
  const { open } = await import('node:fs/promises')
  const file = await open(input, 'r')
  try {
    const header = Buffer.alloc(65536)
    const { bytesRead } = await file.read(header, 0, header.length, 0)
    const text = (p: number) => header.toString('ascii', p, p + 4)
    if (text(0) !== 'RIFF' || text(8) !== 'WAVE') throw new Error('WAV_FORMAT')
    let fmt = false,
      start = 0,
      size = 0
    for (let i = 12; i + 8 <= bytesRead;) {
      const len = header.readUInt32LE(i + 4)
      if (text(i) === 'fmt ' && len >= 16 && i + 24 <= bytesRead)
        fmt =
          header.readUInt16LE(i + 8) === 1 &&
          header.readUInt16LE(i + 10) === 1 &&
          header.readUInt32LE(i + 12) === 16000 &&
          header.readUInt16LE(i + 22) === 16
      if (text(i) === 'data') {
        start = i + 8
        size = len
        break
      }
      i += 8 + len + (len % 2)
    }
    if (!fmt || !start || !size || size % 2 || start + size > (await file.stat()).size)
      throw new Error('WAV_FORMAT')
    const recognize = await initializeASR(folder)
    const lines: Cue[] = []
    const splitter = new Segmenter(({ start, end, pcm }) => {
      const recognized = recognize(pcm)
      if (recognized) lines.push({ start, end, text: recognized })
    }, false)
    for await (const buf of file.createReadStream({
      start,
      end: start + size - 1,
      autoClose: false,
      signal
    })) {
      signal.throwIfAborted()
      splitter.feed(buf)
    }
    splitter.flush()
    return lines
  } finally {
    await file.close()
  }
}
