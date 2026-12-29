export type Reading = { base: string; kana: string; formKana: string; part: string; gloss: string }
export type JapaneseTerm = { at: number; form: string; options: Reading[] }
export type JapaneseResult = { text: string; terms: JapaneseTerm[]; tips: string[] }

export const containsJapanese = (s: string) => /[\p{Script=Katakana}\p{Script=Hiragana}]/u.test(s)
export function lookupCandidate(text: string) {
  const value = text.trim()
  return (
    value.length > 0 &&
    value.length <= 512 &&
    (containsJapanese(value) || /^\p{Script=Han}{1,8}$/u.test(value))
  )
}
// A short hint is a reading aid, not an automatic translation of the passage.
const hints: [RegExp, string][] = [
  [/かねな(?:い|く|かった)|かねません/, '〜かねない　事情可能朝不希望的方向发展，有提醒或警告的意味。'],
  [/かね(?:ます|ました|る|ており)/, '〜かねる　常用来婉转表示为难、无法答应。'],
  [/ないまでも/, '〜ないまでも　即使做不到前面的程度，后面仍有希望达到的底线。'],
  [/わけではな|わけじゃな/, '〜わけではない　否定某种理解，通常留有余地。'],
  [/ざるを得|ざるをえ/, '〜ざるを得ない　受现实条件所限，只能这样做。'],
  [/にほかならな/, '〜にほかならない　强调说话人认定的原因或本质。'],
  [/に違いな|にちがいな/, '〜に違いない　根据线索作出把握很大的推断。'],
  [/にもかかわらず/, '〜にもかかわらず　后面的结果与通常预期相反。'],
  [/てしま(?:う|った|いました)/, '〜てしまう　可以表示动作彻底完成，也可能带有遗憾。'],
  [/ことにな(?:る|った|りました)/, '〜ことになる　侧重事情被决定或自然发展成的结果。'],
  [/なければなら/, '〜なければならない　表示必要或有义务做某事。']
]
export const japaneseHints = (s: string) =>
  hints
    .filter(([rx]) => rx.test(s))
    .map(([, text]) => text)
    .slice(0, 3)
