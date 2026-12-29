import { readFileSync, readSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { japaneseHints, type JapaneseResult, type JapaneseTerm, type Reading } from '../shared/japanese'

type Header = [first: string, offset: number, length: number]
type Form = [root: string, reading: string, pos: string, cost: number, left: number, right: number]
type NodeCost = {
  cost: number
  right: number
  start: number
  word: string
  choice?: Form
  prev?: NodeCost
}
const hira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
const partNames: Record<string, string> = {
  動詞: '动词',
  名詞: '名词',
  形容詞: '形容词',
  副詞: '副词',
  連体詞: '连体词',
  助動詞: '助动词',
  感動詞: '感叹词',
  接続詞: '连词',
  接頭詞: '前缀',
  助詞: '助词',
  接頭辞: '前缀',
  接尾辞: '后缀'
}
const readings: Record<string, [string, string][]> = {
  人気: [
    ['にんき', '受欢迎的程度、人气或声望。'],
    ['ひとけ', '人的气息、有人在的迹象。']
  ],
  生物: [
    ['せいぶつ', '生物、有生命的个体。'],
    ['なまもの', '生鲜食品、容易变质的食物。']
  ],
  市場: [
    ['しじょう', '交易市场、需求与供给的范围。'],
    ['いちば', '买卖商品的集市。']
  ],
  山道: [
    ['やまみち', '山路、山间小径。'],
    ['さんどう', '山中的道路。']
  ],
  上手: [
    ['じょうず', '擅长、手艺好。'],
    ['かみて', '舞台上从观众看去的右边等。'],
    ['うわて', '能力或手腕高于对方。']
  ],
  今日: [
    ['きょう', '今天。'],
    ['こんにち', '如今、今天，较正式。']
  ]
}

function block(fd: number, at: number, n: number) {
  if (n < 1 || n > 1024 * 1024) throw Error('LEXICON')
  const b = Buffer.allocUnsafe(n)
  if (readSync(fd, b, 0, n, at) !== n) throw Error('LEXICON')
  return b
}
class Pages<T> {
  private header: Header[]
  private start: number
  private cache = new Map<number, Map<string, T>>()
  constructor(private file: string) {
    const fd = openSync(file, 'r')
    try {
      const n = block(fd, 0, 4).readUInt32LE()
      this.header = JSON.parse(block(fd, 4, n).toString())
      this.start = 4 + n
    } finally {
      closeSync(fd)
    }
  }
  get(word: string): T | undefined {
    let a = 0,
      b = this.header.length
    while (a < b) {
      const mid = (a + b) >>> 1
      if (this.header[mid][0] <= word) a = mid + 1
      else b = mid
    }
    if (!a) return
    const page = a - 1
    let rows = this.cache.get(page)
    if (!rows) {
      const [, at, n] = this.header[page],
        fd = openSync(this.file, 'r')
      try {
        const bytes = gunzipSync(block(fd, this.start + at, n), { maxOutputLength: 2 * 1024 * 1024 })
        rows = new Map<string, T>(JSON.parse(bytes.toString('utf8')))
      } finally {
        closeSync(fd)
      }
      if (this.cache.size >= 24) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(page, rows)
    }
    return rows.get(word)
  }
}
export class JapaneseDictionary {
  private forms: Pages<Form[]>
  private meanings: Pages<string>
  private links: Int16Array
  constructor(folder: string) {
    const weights = gunzipSync(readFileSync(join(folder, 'costs.gz')), {
      maxOutputLength: 5 * 1024 * 1024
    })
    this.links = new Int16Array(weights.buffer, weights.byteOffset, weights.length / 2)
    if (this.links.length !== 2 + this.links[0] * this.links[1]) throw Error('LEXICON')
    this.forms = new Pages(join(folder, 'ipadic.dat'))
    this.meanings = new Pages(join(folder, 'glosses.dat'))
  }
  private best(run: string) {
    // Dictionary forms and their IPADIC left/right connection costs. Find the
    // least-cost path rather than guessing which contiguous kana are suffixes.
    const path: Map<number, NodeCost>[] = Array.from({ length: run.length + 1 }, () => new Map())
    path[0].set(0, { cost: 0, right: 0, start: 0, word: '' })
    const append = (start: number, word: string, choice?: Form) => {
      const [, , , cost, left, right] = choice || (['', '', '', 19000, 0, 0] as Form)
      const next = path[start + word.length]
      let cheapest = next.get(right)?.cost ?? Infinity
      for (const node of path[start].values()) {
        const score = node.cost + cost + this.links[2 + node.right * this.links[1] + left]
        if (score < cheapest) {
          cheapest = score
          next.set(right, { cost: score, prev: node, choice, right, word, start })
        }
      }
    }
    for (let i = 0; i < run.length; i++) {
      if (!path[i].size) continue
      const unit = String.fromCodePoint(run.codePointAt(i)!)
      let known = false
      for (let n = unit.length; n <= Math.min(16, run.length - i); n++) {
        const key = run.slice(i, i + n)
        const rows = this.forms.get(key)
        if (!rows) continue
        known = true
        for (const row of rows) append(i, key, row)
      }
      if (!known) append(i, unit)
    }
    let root: NodeCost | undefined,
      min = Infinity
    for (const node of path[run.length].values()) {
      const score = node.cost + this.links[2 + node.right * this.links[1]]
      if (score < min) {
        min = score
        root = node
      }
    }
    const out: NodeCost[] = []
    while (root?.prev) {
      out.push(root)
      root = root.prev
    }
    return out.reverse()
  }
  private entries(form: string, priority?: Form): Reading[] {
    const special = readings[form]
    if (Array.isArray(special))
      return special.map(([kana, gloss]) => ({ base: form, kana, formKana: kana, part: '名词', gloss }))
    const candidates = this.forms.get(form) || []
    const out: Reading[] = []
    const add = (base: string, kana: string, current: string, pos: string, definition?: string) => {
      if (
        out.length >= 12 ||
        out.some((r) => r.base === base && r.kana === kana && r.formKana === current)
      )
        return
      const gloss = definition || this.meanings.get(base) || ''
      out.push({ base, kana, formKana: current, part: partNames[pos] || pos, gloss: gloss.slice(0, 750) })
    }
    for (const [base, sound, pos] of priority ? [priority, ...candidates] : candidates) {
      const current = hira(sound)
      const roots = (this.forms.get(base) || []).filter(([stem, , part]) => stem === base && pos === part)
      const rootSound = roots.find(([, r]) => hira(r)[0] === current[0])?.[1] || roots[0]?.[1]
      add(base, base === form ? current : rootSound ? hira(rootSound) : '', current, pos)
    }
    const gloss = this.meanings.get(form)
    if (gloss && !out.some((x) => x.base === form))
      add(form, /^[ぁ-ゖァ-ヶー]+$/.test(form) ? hira(form) : '', '', '词条', gloss)
    // A verb stem can also be a noun. Preserve both readings.
    const rank = (r: Reading) =>
      Number(!!priority && r.base === priority[0] && r.formKana === hira(priority[1]))
    return out.sort(
      (a, b) =>
        rank(b) - rank(a) ||
        Number(!!b.gloss) - Number(!!a.gloss) ||
        Number(b.part === '动词' && b.base !== form) - Number(a.part === '动词' && a.base !== form)
    )
  }
  lookup(text: string): JapaneseResult {
    const terms: JapaneseTerm[] = []
    const accept = (form: string, at: number, choice?: Form) => {
      if (terms.length >= 36 || terms.some((t) => t.form === form)) return
      const options = this.entries(form, choice)
      if (options.length) terms.push({ form, at, options })
    }
    if (text.length <= 28) accept(text, 0)
    for (const run of text.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+/gu)) {
      if (terms.length >= 36) break
      for (const found of this.best(run[0])) accept(found.word, run.index! + found.start, found.choice)
    }
    return { text, terms, tips: japaneseHints(text) }
  }
}
