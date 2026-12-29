import { captionShortcuts } from '../src/shared/caption'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { JapaneseDictionary } from '../src/main/japanese'
import { classify, selectRoute, familyModel, routingFor } from '../src/shared/routing'
import { initialPreferences, type Task, type RuntimeConfig } from '../src/shared/types'
import { ShortTranslations } from '../src/main/short-translations'
import { allowPolish, quantities, compareWriting } from '../src/shared/polish'
import { editableIntent, reusableIntent } from '../src/shared/skills'
import { originals, evidenceFor, ratioCheck } from '../src/shared/evidence'
import {
  ankiTsv,
  exportBundle,
  parseBundle,
  addCard,
  blankBook,
  blanked,
  makeContext,
  retrieve,
  matchingTerms,
  termConflicts,
  scope,
  type Project,
  type CardDraft
} from '../src/shared/notebook'
import { prepareTask } from '../src/harness/context'
import { ReplayBuffer } from '../src/audio/replay'
import { settingsSchema } from '../src/main/validate'
const simple: Task = {
  action: 'translate',
  instruction: '',
  source: { kind: 'selection', text: 'The postman arrived.' },
  history: []
}
const codex: RuntimeConfig = {
  engine: 'codex-cli',
  routing: routingFor(initialPreferences, 'codex-cli'),
  target: '中文',
  model: 'base'
}
test('fresh and migrated settings use catalog-based tiers within the selected engine', () => {
  const old = settingsSchema.parse(initialPreferences)
  assert.equal(routingFor(old, 'codex-app').enabled, true)
  assert.equal(routingFor(old, 'api').enabled, false)
  assert.equal(selectRoute(codex, simple).family, 'luna')
  assert.equal(selectRoute(codex, { ...simple, action: 'summary' }).family, 'sol')
  assert.equal(
    selectRoute(codex, { ...simple, action: 'ask', instruction: '帮我对比这些观点' }).model,
    'base'
  )
  assert.equal(selectRoute(codex, { ...simple, skill: 'brief' }, 'rules').tier, 'deep')
  assert.equal(
    selectRoute(codex, { ...simple, source: { kind: 'captions', text: '[00:12] morning' } }).tier,
    'deep'
  )
  assert.equal(
    selectRoute(
      { ...codex, forcedTier: 'quick' },
      { ...simple, source: { kind: 'selection', text: '0'.repeat(4801) } }
    ).tier,
    'quick'
  )
  for (const engine of ['api', 'agy', 'claude'] as const) {
    const c = { ...codex, engine, routing: { enabled: true, quick: 'fast-local', standard: 'regular' } }
    assert.equal(selectRoute(c, simple).model, 'fast-local')
    assert.equal(selectRoute(c, { ...simple, action: 'summary' }).model, 'regular')
    assert.equal(selectRoute({ ...c, routing: undefined }, simple).model, 'base')
    assert.equal(selectRoute({ ...c, routing: undefined }, simple).family, undefined)
  }
  assert.equal(
    familyModel(['gpt-6.2-luna', 'gpt-6.11-luna', 'x-luna', 'gpt-6.3-astra'], 'luna'),
    'gpt-6.11-luna'
  )
  assert.equal(familyModel(['gpt-6-luna'], 'sol'), undefined)
  assert.equal(
    settingsSchema.safeParse({ ...old, routes: { api: { enabled: true, quick: '-bad', standard: '' } } })
      .success,
    false
  )
  assert.equal(classify({ ...simple, action: 'polish' }), 'quick')
  for (const instruction of ['Translate this', '請把這句話翻成日文', '招き是什麼意思？', '润色这句话'])
    assert.equal(classify({ ...simple, action: 'ask', instruction }), 'quick')
  assert.equal(classify({ ...simple, action: 'ask', instruction: '请翻译并逐句分析语法' }), 'deep')
  assert.equal(classify({ ...simple, action: 'ask', instruction: '今天的计划是什么？' }), 'standard')
  assert.equal(
    classify({
      ...simple,
      action: 'ask',
      context: { references: [{ document: 'a', title: 'b', offset: 0, passage: 'c' }] }
    }),
    'deep'
  )
})
test('short translation memory isolates settings and projects and discards stale completions', () => {
  const c = new ShortTranslations()
  const key = c.key(simple, codex, 'a'),
    result = { model: 'test', text: '送达', tier: 'quick' as const }
  assert(!key.includes('postman'))
  c.put(key, result)
  assert.equal(c.get(key)?.text, result.text)
  for (const override of [
    { target: 'ja' },
    { engine: 'api' as const },
    { model: 'new' },
    { routing: undefined }
  ]) {
    assert.equal(c.get(c.key(simple, { ...codex, ...override }, 'a')), undefined)
  }
  assert.equal(c.get(c.key(simple, codex, 'b')), undefined)
  assert.equal(c.key({ ...simple, action: 'polish' }, codex, 'a'), '')
  assert.equal(c.key({ ...simple, history: [{ question: '?', answer: 'x' }] }, codex, 'a'), '')
  c.clear()
  c.put(key, result)
  assert.equal(c.get(key), undefined)
})
test(
  'Japanese lookup restores the inflection and gives homograph readings locally',
  { skip: !existsSync('build/generated/japanese/ipadic.dat') },
  () => {
    const d = new JapaneseDictionary('build/generated/japanese')
    for (const [input, base] of [
      ['誤解を招きかねない。', '招く'],
      ['お茶を飲んだ', '飲む'],
      ['食べました', '食べる']
    ]) {
      assert(d.lookup(input).terms.some((t) => t.options[0]?.base === base))
    }
    assert(d.lookup('人気').terms[0].options.some((o) => o.kana === 'ひとけ'))
    assert(d.lookup('人気').terms[0].options.some((o) => o.kana === 'にんき'))
  }
)
test('the audio window starts on opt-in, combines complete lines and expires during silence', () => {
  const buffer = new ReplayBuffer()
  const seg = { id: 1, start: 200, end: 400, pcm: Buffer.alloc(6400, 2), final: true }
  buffer.add(1, seg, 500)
  assert.equal(buffer.size, 0)
  buffer.set(true, 250)
  buffer.add(1, seg, 500)
  assert.equal(buffer.size, 0)
  buffer.add(1, { ...seg, start: 300, end: 500 }, 500)
  buffer.add(2, { ...seg, start: 600, end: 800, final: false }, 810)
  assert.equal(buffer.size, 1)
  buffer.add(2, { ...seg, start: 600, end: 800 }, 810)
  assert.equal(buffer.begin(2, true, 810, 0.8, 'a').length, 6400 * 2 + 32 * 110)
  assert(buffer.muted(1300))
  buffer.finish('stale', 1500)
  assert(buffer.muted(2000))
  buffer.finish('a', 2200)
  assert(buffer.muted(2450))
  assert(!buffer.muted(2700))
  buffer.evict(30400)
  assert.deepEqual(buffer.indexes, [2])
  assert.throws(() => buffer.begin(2, true, 30400, 1, 'b'), /REPLAY_GONE/)
  buffer.set(false, 30405)
  assert.equal(buffer.size, 0)
  assert.throws(() => buffer.begin(2, false, 30406, 1, 'c'), /REPLAY_GONE/)
})
test('polish protects dates, currencies and Chinese counters and preserves graphemes', () => {
  const a = '请在 12 月 15 日发两份报价单，合计 ¥3,200。',
    b = '烦请在 12 月 15 日提供两份报价单，合计 ¥3,200。'
  assert(allowPolish(a, b))
  for (const bad of [
    b.replace('两', '三'),
    b.replace('15', '16'),
    b.replace('¥', '$'),
    b.replace('3,200', '3,000'),
    b + ' 8',
    a,
    ''
  ])
    assert(!allowPolish(a, bad))
  assert.equal(quantities('三本书').at(0), '三本')
  const delta = compareWriting('好👩🏻‍🎓，明早来', '好👩🏻‍🎓，明早见')
  assert.equal(
    delta.before
      .filter((x) => x.changed)
      .map((x) => x.text)
      .join(''),
    '来'
  )
  assert.equal(
    delta.after
      .filter((x) => x.changed)
      .map((x) => x.text)
      .join(''),
    '见'
  )
})
test('one verified focus per sentence and safe two-field text exchange', () => {
  const n = blankBook(),
    card: CardDraft = {
      origin: 'caption',
      confirmed: true,
      focus: '人気',
      reading: 'ひとけ',
      language: 'ja',
      sentence: '人気のない通り',
      definition: '人的气息',
      time: '00:12'
    }
  assert.throws(() => addCard(n, { ...card, confirmed: false }, randomUUID(), 1))
  assert(addCard(n, card, randomUUID(), 1))
  assert(!addCard(n, { ...card, definition: '人声' }, randomUUID(), 2))
  assert(!blanked(card).includes(card.focus))
  const text = ankiTsv(n.cards)
  assert.equal(text.trim().split('\n').at(-1)!.split('\t').length, 2)
  assert(text.includes('00:12'))
  const bundle = exportBundle(n.cards)
  assert(!bundle.includes('00:12'))
  assert.equal(parseBundle(bundle)[0].reading, card.reading)
  assert(!addCard(n, parseBundle(bundle)[0], randomUUID(), 3))
  assert.throws(() => parseBundle('{"version":1,"entries":[]}'))
  assert.throws(() => ankiTsv(n.cards.map((c) => ({ ...c, confirmed: false }))))
})
test('Skill preferences strip transcript material and identify the latest edit', () => {
  const note = editableIntent(
    '保留时间码\n[00:05] 这是第一份原文\n交给王先生，12月15日，user@example.org'
  )
  for (const secret of ['第一份原文', '王先生', '12月15', 'user@example']) assert(!note.includes(secret))
  const msg = reusableIntent(['不写时间', '必须保留时间码', '没有指派就写待确认'])
  assert(msg.indexOf('不写时间') < msg.indexOf('必须保留时间码'))
  assert.throws(() => reusableIntent([]))
})
test('project retrieval, revisions, glossary and language stay scoped', () => {
  const project = (target: string): Project => ({
    name: target,
    id: randomUUID(),
    revision: randomUUID(),
    terms: [{ from: 'カエデ', to: target, target: '繁體中文' }],
    instructions: '使用人名',
    documents: [{ id: randomUUID(), title: 'notes', included: true, text: 'Sam 提交 ' + target }]
  })
  const a = project('小楓'),
    b = project('楓樹')
  assert.notDeepEqual(
    retrieve(a, 'Sam').map((d) => d.passage),
    retrieve(b, 'Sam').map((d) => d.passage)
  )
  const first = scope(a)
  a.terms[0].to = '楓子'
  assert.equal(matchingTerms(a, 'カエデ', '繁體中文')[0].to, '楓子')
  assert.equal(matchingTerms(b, 'カエデ', '繁體中文')[0].to, '楓樹')
  assert.equal(matchingTerms(b, 'カエデ', 'English').length, 0)
  assert(termConflicts([...a.terms, ...a.terms]))
  assert(!JSON.stringify(makeContext(a, 'Sam', 'カエデ', '繁體中文', false)).includes('提交'))
  a.documents = []
  a.revision = randomUUID()
  assert.notEqual(scope(a), first)
  const query = prepareTask(
    {
      ...simple,
      action: 'ask',
      instruction: 'Sam?',
      context: makeContext(a, 'Sam', '', '繁體中文', true)
    },
    '繁體中文'
  )
  assert(!query.prompt.includes('提交'))
  assert(query.rules.includes('missing'))
})
test('a timestamp is not proof, count ratios require matched units and period', () => {
  const s = originals([
    { start: 3000, end: 4000, text: '25份邀请有5份回复。', translation: '[00:03] 伪造的引文' },
    { start: 44000, end: 45000, text: 'Sam 提议明天重试。' }
  ])
  const result = evidenceFor(
    '回复率 [00:03] 「25份邀请有5份回复」\n[00:03] 「伪造的引文」\n[09:00] 「Sam」\n[00:44] 「Sam 提议」',
    s
  )
  assert.equal(result.matches.length, 2)
  assert.equal(result.missing, 2)
  assert(result.unassigned)
  assert.equal(result.checks[0].value, 20)
  for (const text of [
    '25份邀请有5人回复',
    '上月25份邀请，本月5份回复',
    '0份邀请有3份回复',
    '25份邀请有27份回复',
    '邀请已发，有5份回复'
  ]) {
    assert.equal(ratioCheck({ time: '00:00', text })?.value, undefined)
  }
})

test('click-through and active listening can register together', () => {
  const keys = Object.values(captionShortcuts)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(captionShortcuts.through, 'T')
})
