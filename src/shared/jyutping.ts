export type Reading = { formal?: string; phrase: string; tones: string }
export type TextBlock = { kind: 'text'; text: string } | ({ kind: 'jyutping' } & Reading)
const clean = (s: string) =>
  s
    .trim()
    .replace(/^(?:[-*•>]\s+|\d+[.、]\s*)/u, '')
    .replace(/[*_§]/g, '')
    .replace(
      /^(?:粵拼|粤拼|粵語|粤语|廣東話|广东话|香港口語|口語|书面语|書面語|jyutping)\s*[:：]\s*/iu,
      ''
    )
    .trim()
const isHan = (s: string) =>
  /\p{Script=Han}/u.test(s) && s.length < 1000 && !/^[#|]|^~~~|^`{3}/.test(s.trim())
function tones(text: string) {
  const tokens = text.split(/[\s，,。.！!?？；;：:、…"“”‘’「」()（）\-]+/u).filter(Boolean)
  return !!tokens.length && tokens.length <= 300 && tokens.every((t) => /^[a-z]{1,8}[1-6]$/i.test(t))
}
// Recognise plain three-line answers too. Never require an invented audio
// link from the model. Keep code examples, invalid romanisation and prose.
export function readingBlocks(text: string): TextBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const result: TextBlock[] = []
  let start = 0,
    fence = ''
  const flush = (end: number) => {
    const part = lines.slice(start, end).join('\n')
    if (part.trim()) result.push({ kind: 'text', text: part })
  }
  for (let i = 0; i < lines.length; i++) {
    const token = /^\s*(`{3,}|~{3,})/.exec(lines[i])?.[1]
    if (token) {
      if (!fence) fence = token
      else if (token[0] === fence[0] && token.length >= fence.length) fence = ''
      continue
    }
    if (fence || !/[1-6]/.test(lines[i]) || lines[i].length > 2500) continue
    const roman = clean(lines[i]).replace(/^`|`$/g, '')
    if (!tones(roman)) continue
    let j = i - 1
    if (j >= start && !lines[j].trim()) j--
    if (j < start || !isHan(lines[j])) continue
    const phrase = clean(lines[j])
    const k = j - 1
    const formal =
      k >= start && isHan(lines[k]) && (k === start || !lines[k - 1].trim()) ? clean(lines[k]) : undefined
    flush(formal ? k : j)
    result.push({ kind: 'jyutping', formal, phrase, tones: roman })
    start = i + 1
  }
  flush(lines.length)
  return result
}
export function spokenAnswer(text: string) {
  const parts = readingBlocks(text)
  const chinese = parts.some((p) => p.kind === 'jyutping')
  const readable = parts
    .map((p) =>
      p.kind === 'jyutping'
        ? p.phrase
        : p.text
            .replace(/^\s*(?:```|~~~).*$/gm, '')
            .replace(/!?\[([^\]]*)\]\([^)\n]*\)/g, '$1')
            .replace(/^[\t ]*(?:#+|>|-|[*])\s+/gm, '')
            .replace(/`|[*]{1,3}|~~/g, '')
            .trim()
    )
    .filter(Boolean)
    .join('\n')
  return { text: readable, cantonese: chinese || /[嘅喺冇佢哋啲嗰啱乜咩噉咗嚟畀嘢]/u.test(readable) }
}
