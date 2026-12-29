import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installModel, modelAvailable } from '../src/audio/model'
import { translationFiles } from '../src/audio/packs'
import { LiveTranslations } from '../src/harness/translate'
import { settingsSchema, appearanceSchema } from '../src/main/validate'
import { defaultCaptionStyle, packs } from '../src/shared/caption'
import { initialPreferences } from '../src/shared/types'

test('previous settings migrate without losing user choices, opacity numbers are bounded', () => {
  const { captionEngine, captionStyle, ...older } = initialPreferences
  const updated = settingsSchema.parse({ ...older, theme: 'light', subtitles: false })
  assert.equal(updated.theme, 'light')
  assert.equal(updated.subtitles, false)
  assert.deepEqual(updated.captionStyle, defaultCaptionStyle)
  assert.equal(updated.captionEngine, 'model')
  assert(
    appearanceSchema.safeParse({ ...captionStyle, background: 100, text: 80, through: false }).success
  )
  for (const patch of [
    { text: 100 },
    { text: -1 },
    { background: 101 },
    { text: 0.5 },
    { through: 'yes' }
  ]) {
    assert(!appearanceSchema.safeParse({ ...captionStyle, ...patch }).success)
  }
  assert(!settingsSchema.safeParse({ ...updated, captionEngine: 'https://example.com' }).success)
})

test('each offline pack has four pinned assets and a known HTTPS origin', () => {
  for (const pack of packs) {
    const files = translationFiles[pack]
    assert.deepEqual(files.map((f) => f.name).sort(), ['lex', 'model', 'srcvocab', 'trgvocab'])
    for (const f of files) {
      assert.match(f.hash, /^[a-f0-9]{64}$/)
      assert.equal(new URL(f.url!).origin, 'https://firefox-settings-attachments.cdn.mozilla.net')
      assert(f.bytes > 0)
    }
  }
})

test('incorrect pack bytes fail closed without replacing a good installation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lingospan-pack-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const target = join(dir, 'language')
  const files = ['lex', 'model'].map((name) => ({
    name,
    bytes: name.length,
    hash: createHash('sha256').update(name).digest('hex'),
    url: 'https://example.invalid/' + name
  }))
  let corrupt = false
  const fetcher: typeof fetch = async (url, opts) => {
    assert.equal(opts?.credentials, 'omit')
    const key = String(url).split('/').at(-1)!
    return new Response(corrupt && key === 'model' ? 'error' : key)
  }
  const install = () =>
    installModel(target, new AbortController().signal, () => {}, undefined, fetcher, files)
  await install()
  assert(await modelAvailable(target, true, files))
  corrupt = true
  await assert.rejects(install, /MODEL_INVALID/)
  assert.equal((await readFile(join(target, 'model'))).toString(), 'model')
  assert.deepEqual(await readdir(dir), ['language'])
  await writeFile(join(target, 'model'), 'error')
  assert(!(await modelAvailable(target, true, files)))
})

test('an offline failure cancels only that translation queue without ever using HTTP', async () => {
  const translated: string[] = []
  let count = 0
  const error = await new Promise<string>((resolve) => {
    const queue = new LiveTranslations(
      { engine: 'api', target: '简体中文' },
      (_i, s) => translated.push(s),
      (_n, e) => {
        if (e) resolve(e)
      },
      async () => {
        count++
        throw Error('network')
      },
      async () => {
        throw new Error('LOCAL_TRANSLATION')
      },
      0
    )
    queue.push(0, { start: 10, end: 20, text: 'a' })
  })
  assert.equal(count, 0)
  assert.equal(error, 'LOCAL_TRANSLATION')
  assert.deepEqual(translated, [])
})
