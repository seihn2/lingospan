// Deliberately conservative. Changing a number, currency or counter always
// turns the inline edit into a copy-only preview, even for a fluent draft.
export function quantities(text: string) {
  const tokens =
    text
      .normalize('NFKC')
      .match(
        /(?:[$¥€£₹₩]|USD|HKD|RMB|CNY|JPY|EUR|GBP)?\s*[+-]?\d+(?:[.,:/\-]\d+)*(?:\s*(?:万|萬|亿|億|千|百))?\s*(?:人民币|人民幣|美元|港币|港幣|美金|港元|日元|日圓|小时|小時|分钟|分鐘|个月|個月|公斤|公里|件|份|次|枚|個|个|封|張|张|箱|年|月|日|号|號|点|點|时|時|分|秒|人|本|冊|册|元|円|圓|%|kg\b|km\b|MB\b|GB\b|USD\b|HKD\b|CNY\b|JPY\b|EUR\b|GBP\b)?|[一二三四五六七八九十零〇兩两百千万萬亿億]+\s*(?:年|月|日|元|円|圓|份|件|箱|个|個|封|張|张|次|本|冊|册|人|小时|小時|分钟|分鐘|周|週)/giu
      ) || []
  return tokens.map((s) => s.replace(/\s+/g, ''))
}
export function allowPolish(original: string, proposal: string) {
  if (
    !proposal.trim() ||
    proposal === original ||
    proposal.length > 16000 ||
    original.length > 16000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(proposal)
  )
    return false
  const a = quantities(original),
    b = quantities(proposal)
  return a.length === b.length && a.every((v, i) => v === b[i])
}
type Part = { text: string; changed: boolean }
export function compareWriting(before: string, after: string) {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const pieces = (value: string) => Array.from(segmenter.segment(value), (s) => s.segment)
  if (before.length + after.length > 32000)
    return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] }
  const x = pieces(before),
    y = pieces(after)
  let lead = 0,
    a = x.length,
    b = y.length
  while (lead < a && lead < b && x[lead] === y[lead]) lead++
  while (a > lead && b > lead && x[a - 1] === y[b - 1]) {
    a--
    b--
  }
  const left = new Set<number>(),
    right = new Set<number>()
  const w = b - lead + 1,
    h = a - lead + 1
  if (w * h <= 1500000) {
    const l = new Uint16Array(w * h)
    for (let i = h - 2; i >= 0; i--)
      for (let j = w - 2; j >= 0; j--) {
        const n = i * w + j
        l[n] = x[i + lead] === y[j + lead] ? 1 + l[n + w + 1] : Math.max(l[n + 1], l[n + w])
      }
    for (let i = 0, j = 0; i < h - 1 && j < w - 1;) {
      if (x[i + lead] === y[j + lead]) {
        left.add(i++ + lead)
        right.add(j++ + lead)
      } else if (l[i * w + j + 1] > l[(i + 1) * w + j]) j++
      else i++
    }
  }
  function mark(values: string[], end: number, matches: Set<number>) {
    const list: Part[] = []
    values.forEach((s, i) => {
      const changed = i >= lead && i < end && !matches.has(i),
        last = list.at(-1)
      if (last && last.changed === changed) last.text += s
      else list.push({ text: s, changed })
    })
    return list
  }
  return { before: mark(x, a, left), after: mark(y, b, right) }
}
