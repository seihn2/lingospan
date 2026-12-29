import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Segmenter, type Segment } from '../src/audio/segments'
import { NativeSystemAudioFrameParser, parseNativeSystemAudioMessage } from '../src/audio/native-protocol'
import { installModel, modelAvailable } from '../src/audio/model'
import { transcribeWav } from '../src/audio/offline'

test('PCM1 reassembles fragmented frame boundaries and rejects malformed payloads', () => {
  const header = Buffer.from([80, 67, 77, 49, 4, 0, 0, 0])
  const data = Buffer.concat([header, Buffer.from([1, 2, 3, 4]), header, Buffer.from([5, 6, 7, 8])])
  for (let i = 1; i < data.length; i++) {
    const parser = new NativeSystemAudioFrameParser()
    const frames = [...parser.push(data.subarray(0, i)), ...parser.push(data.subarray(i))]
    parser.finish()
    assert.deepEqual(
      frames.map((a) => [...a]),
      [
        [1, 2, 3, 4],
        [5, 6, 7, 8]
      ]
    )
  }
  const parser = new NativeSystemAudioFrameParser()
  parser.push(data.subarray(0, 9))
  assert.throws(() => parser.finish(), /protocol-error/)
  for (const bad of [
    Buffer.alloc(8),
    Buffer.from([80, 67, 77, 49, 3, 0, 0, 0]),
    Buffer.from([80, 67, 77, 49, 0, 64, 0, 0])
  ]) {
    assert.throws(() => new NativeSystemAudioFrameParser().push(bad), /protocol-error/)
  }
  const ready = { type: 'ready', protocol: 1, sampleRate: 16000, channels: 1, format: 'pcm_s16le' }
  assert.deepEqual(parseNativeSystemAudioMessage(JSON.stringify(ready)), ready)
  assert.throws(
    () => parseNativeSystemAudioMessage(JSON.stringify({ ...ready, channels: 2 })),
    /protocol-error/
  )
})

test('interim and final segments survive odd partial input, silence gaps and end-of-file', () => {
  const entries: Segment[] = []
  const s = new Segmenter((x) => entries.push(x))
  const pcm = Buffer.concat([Buffer.alloc(640 * 10), Buffer.alloc(640 * 66, 4), Buffer.alloc(640 * 20)])
  s.feed(pcm.subarray(0, 1111))
  s.feed(pcm.subarray(1111))
  assert.equal(entries.length, 2)
  assert(!entries[0].final)
  assert(entries[1].final)
  assert.equal(entries[0].id, entries[1].id)
  s.syncSilence(5000)
  s.feed(Buffer.alloc(640 * 11, 3))
  s.flush()
  assert.equal(entries[2].start, 5000)
  assert.equal(entries[2].end, 5220)
  s.flush()
  assert.equal(entries.length, 3)
})

test('quiet audio produces no captions, sustained speech has bounded chunks', () => {
  const items: Segment[] = []
  const s = new Segmenter((v) => items.push(v), false)
  s.feed(Buffer.alloc(640 * 450))
  assert(!items.length)
  s.feed(Buffer.alloc(640 * 900, 2))
  s.flush()
  assert.equal(items.length, 3)
  assert(items.every((x) => x.final && x.pcm.length <= 640 * 400))
  assert(items[1].start >= items[0].end)
})

test('failed or cancelled model install leaves existing files unchanged and no staging folders', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'asr-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, 'model')
  await mkdir(folder)
  await writeFile(join(folder, 'tokens.txt'), 'old')
  await writeFile(join(root, 'tokens.txt'), 'invalid')
  await assert.rejects(
    installModel(folder, new AbortController().signal, () => {}, root),
    /MODEL_INVALID/
  )
  await assert.rejects(
    installModel(folder, AbortSignal.abort(), () => {}, root),
    { name: 'AbortError' }
  )
  await assert.rejects(
    installModel(
      folder,
      new AbortController().signal,
      () => {},
      undefined,
      async () => new Response(null, { status: 502 })
    ),
    /DOWNLOAD_FAILED/
  )
  assert.equal(await readFile(join(folder, 'tokens.txt'), 'utf8'), 'old')
  assert(!(await modelAvailable(folder, true)))
  assert(!(await readdir(root)).some((x) => x.includes('.stage-')))
  await assert.rejects(
    transcribeWav(join(root, 'tokens.txt'), folder, new AbortController().signal),
    /WAV_FORMAT/
  )
})
