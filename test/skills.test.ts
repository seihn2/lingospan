import { starters, matchesSkill, combineSkills, starterKey } from '../src/shared/templates'
import { fitSkillBar, placeBar } from '../src/shared/selection'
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

test('the Skill picker works without pins, finds templates and keeps tier settings local', () => {
  assert.equal(starters.length, 9)
  assert.equal(starters.find((t) => matchesSkill(t, '粵拼 jyutping'))?.tier, 'quick')
  assert.equal(starters.filter((t) => matchesSkill(t, '日語 ふりがな')).length, 1)
  assert.equal(starters.filter((t) => matchesSkill(t, 'ＴＯＤＯ')).length, 1)
  assert(matchesSkill(sample, 'N1 study'))
  for (const t of starters) {
    const record = { ...sample, title: t.title, instructions: t.instructions, tier: t.tier }
    assert.deepEqual(parseSkill(toMarkdown(record, true)), record)
    assert(!toMarkdown(record).includes('lingospan-tier'))
  }
})
test('the one-row bar and expanded library fit narrow and negatively positioned monitors', () => {
  for (const width of [320, 436, 490, 710, 1024, 2304]) {
    const area = { x: -width, y: 34, width, height: 560 }
    for (const open of [true, false]) {
      for (const pins of [0, 1, 2, 3, 11]) {
        const box = fitSkillBar(area, pins, open)
        assert(box.count <= 3 && box.count <= pins)
        assert(box.width <= width - 12)
        assert.equal(box.height, open ? 458 : 56)
        const p = placeBar({ x: -40, y: 510 }, area, box.width, box.height)
        assert(p.x >= -width && p.x + box.width <= 0)
        assert(p.y >= area.y && p.y + box.height <= area.y + area.height)
      }
    }
  }
})

test('compose saved skills and starters locally in the chosen order without saving source text', () => {
  const saved = { ...sample, tier: 'quick' as const, title: '🍙'.repeat(18) }
  const mixed = combineSkills([starterKey(starters[2]), saved.name, starterKey(starters[1])], [saved])
  assert.equal(mixed.tier, 'standard')
  assert(mixed.title.length <= 36)
  assert(!mixed.title.includes('�'))
  assert(
    mixed.instructions.indexOf(starters[2].instructions) < mixed.instructions.indexOf(saved.instructions)
  )
  assert(
    mixed.instructions.indexOf(saved.instructions) < mixed.instructions.indexOf(starters[1].instructions)
  )
  assert.equal(combineSkills(['starter/0', 'starter/2'], []).tier, 'quick')
  assert.equal(combineSkills(['starter/0', 'starter/7'], []).tier, 'deep')
  assert.equal(combineSkills(['starter/0', sample.name], [sample]).tier, 'deep')
  for (const ids of [
    [],
    ['starter/0'],
    ['starter/0', 'starter/0'],
    ['starter/-1', saved.name],
    ['x', saved.name],
    starters.map(starterKey)
  ]) {
    assert.throws(() => combineSkills(ids, [saved]), /INVALID_SKILL/)
  }
  assert.throws(
    () => combineSkills([saved.name, 'starter/1'], [{ ...saved, instructions: 'x'.repeat(12000) }]),
    /SKILL_TOO_LONG/
  )
})
