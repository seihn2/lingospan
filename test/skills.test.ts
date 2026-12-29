import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  Library,
  parseGenerated,
  toMarkdown,
  parseSkill,
  writeNew,
  readSkill
} from '../src/harness/skills'
import { validName } from '../src/shared/skills'
const sample = {
  name: 'word-study',
  title: '読み方',
  description: '日语单词释义 "N1" with special characters: # :',
  instructions: 'Give the kana and an example.\nKeep it brief.',
  pinned: true
}

test('SKILL.md is portable and local title and pin metadata round trip independently', () => {
  const md = toMarkdown(sample)
  assert(!md.includes('lingospan-title'))
  assert.deepEqual(parseSkill(md), { ...sample, pinned: false, title: sample.name })
  assert.deepEqual(parseSkill('\uFEFF' + toMarkdown(sample, true).replaceAll('\n', '\r\n')), sample)
  assert.deepEqual(parseGenerated('JSON\n' + JSON.stringify(sample)), sample)
})

test('reject invalid directories, malformed generated JSON, duplicate YAML keys and empty bodies', () => {
  for (const s of ['A', '../etc', 'foo/bar', 'aux', 'nul', 'lpt9', '-invalid', 'a--b', 'a'.repeat(64)]) {
    assert(!validName(s))
    assert.throws(() => toMarkdown({ ...sample, name: s }), /INVALID_SKILL/)
  }
  assert.throws(() => parseGenerated('{"name":"missing-rest"}'), /INVALID_SKILL/)
  assert.throws(() => parseSkill('---\nname: a\nname: b\ndescription: c\n---\nxyz'), /INVALID_SKILL/)
  assert.throws(() => parseSkill('---\nname: a\ndescription: b\n---\n'), /INVALID_SKILL/)
})

test('repeated creation, pin limit, editing and exports do not overwrite a skill or remove neighboring files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'skilltest-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const lib = new Library(join(root, 'lib'))
  await lib.add(sample, true)
  await assert.rejects(() => lib.add(sample), /SKILL_EXISTS/)
  const copy = await lib.add(sample, true)
  assert.equal(copy.name, 'word-study-2')
  await lib.add(sample, true)
  const last = await lib.add(sample, true)
  assert.equal(last.pinned, false)
  await assert.rejects(() => lib.save({ ...last, pinned: true }), /PIN_LIMIT/)
  await lib.save({ ...sample, title: 'Revised', pinned: false })
  assert.equal((await readSkill(lib.root, sample.name)).title, 'Revised')
  assert.equal((await readSkill(lib.root, copy.name)).title, sample.title)
  const output = await writeNew(join(root, 'export'), sample)
  await assert.rejects(
    () => writeNew(join(root, 'export'), { ...sample, instructions: 'Overwritten' }),
    /SKILL_EXISTS/
  )
  assert.equal(await readFile(join(output, 'SKILL.md'), 'utf8'), toMarkdown(sample))
  const neighbor = join(lib.root, sample.name, 'user.txt')
  await writeFile(neighbor, 'keep me')
  await lib.remove(sample.name)
  assert.equal(await readFile(neighbor, 'utf8'), 'keep me')
  await mkdir(join(lib.root, 'broken'))
  await writeFile(join(lib.root, 'broken', 'SKILL.md'), 'junk')
  assert.equal((await lib.list()).length, 3)
})
