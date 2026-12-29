import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { translationFiles } from './packs'
import { packs } from '../shared/caption'

interface Pair {
  from: string
  to: string
}
interface Translator {
  initialize(options: { useNativeIntGemm: boolean; cacheSize: number }): Promise<void>
  loadTranslationModel(pair: Pair, buffers: { model: Buffer; shortlist: Buffer; vocabs: Buffer[] }): void
  translate(input: {
    models: Pair[]
    texts: Array<{ text: string; html: false; qualityScores: false }>
  }): Array<{ target: { text: string } }>
}

// Dedicated utility process. Its only inputs are the packaged engine, verified
// model files and finalized text. No CLI, API credentials or raw audio.
const port = process.parentPort
async function boot() {
  const [folder, target, engine] = process.argv.slice(2)
  const pack = packs.find((x) => x === target)
  if (!pack) throw new Error('MODEL_INVALID')
  const load = createRequire(__filename)
  const service: Translator = load(join(engine, 'engine.cjs'))
  const pair = { from: 'en', to: pack.slice(3) }
  const buffers: Record<string, Buffer> = {}
  for (const file of translationFiles[pack]) {
    const b = await readFile(join(folder, file.name))
    if (b.length !== file.bytes || createHash('sha256').update(b).digest('hex') !== file.hash)
      throw new Error('MODEL_INVALID')
    buffers[file.name] = b
  }
  await service.initialize({ useNativeIntGemm: false, cacheSize: 0 })
  service.loadTranslationModel(pair, {
    model: buffers.model,
    shortlist: buffers.lex,
    vocabs: [buffers.srcvocab, buffers.trgvocab]
  })
  const translate = (text: string) =>
    service
      .translate({ models: [pair], texts: [{ text, html: false, qualityScores: false }] })[0]
      ?.target.text.trim()
  // Warm the WASM code before the first cue, during the initial speech.
  if (!translate('Welcome.')) throw new Error('LOCAL_TRANSLATION')
  port.on('message', (event: { data: Array<[number, string]> }) => {
    try {
      for (const [id, text] of event.data) {
        const value = translate(text)
        if (!value || value.length > 4096) throw new Error('LOCAL_TRANSLATION')
        port.postMessage({ type: 'line', id, value })
      }
      port.postMessage({ type: 'done' })
    } catch {
      port.postMessage({ type: 'failure', code: 'LOCAL_TRANSLATION' })
    }
  })
  port.postMessage({ type: 'ready' })
}
void boot().catch((e) =>
  port.postMessage({
    type: 'failure',
    code: e.message === 'MODEL_INVALID' ? 'MODEL_INVALID' : 'LOCAL_TRANSLATION'
  })
)
