import { z } from 'zod'

const line = (max: number) => z.string().trim().min(1).max(max)
const id = z.uuid()
export const documentSchema = z.object({
  id,
  title: line(120),
  text: line(100000),
  included: z.boolean()
})
export const glossarySchema = z.object({ from: line(80), to: line(150), target: line(64) })
export const projectSchema = z.object({
  id,
  name: line(48),
  instructions: z.string().trim().max(1800),
  terms: z.array(glossarySchema).max(300),
  documents: z.array(documentSchema).max(16),
  revision: id
})
export const cardInput = z
  .object({
    sentence: line(3000),
    focus: line(256),
    definition: line(4000),
    reading: z.string().trim().max(512),
    language: z
      .string()
      .regex(/^[a-z]{2,3}$/)
      .optional(),
    sample: z.string().trim().max(3000).optional(),
    origin: z.enum(['selection', 'caption', 'manual']),
    time: z.string().max(32).optional(),
    confirmed: z.boolean()
  })
  .refine((c) => c.sentence.includes(c.focus) && (c.origin !== 'caption' || c.confirmed))
export const cardSchema = z.intersection(
  cardInput,
  z.object({
    id,
    created: z.number().positive(),
    project: z.string().max(50)
  })
)
export const notebookSchema = z.object({
  version: z.literal(1),
  current: z.string().max(50),
  projects: z.array(projectSchema).max(40),
  cards: z.array(cardSchema).max(5000)
})
export type CardDraft = z.infer<typeof cardInput>
export type Card = z.infer<typeof cardSchema>
export type Project = z.infer<typeof projectSchema>
export type Notebook = z.infer<typeof notebookSchema>
export type Doc = z.infer<typeof documentSchema>
export type Glossary = z.infer<typeof glossarySchema>
export const blankBook = (): Notebook => ({ version: 1, current: '', projects: [], cards: [] })
export const activeProject = (n: Notebook) => n.projects.find((p) => p.id === n.current)
export const scope = (p?: Project) => (p ? p.id + '.' + p.revision : '')
const canonical = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim()
export function isDuplicate(a: CardDraft, b: CardDraft) {
  return (
    canonical(a.sentence) === canonical(b.sentence) &&
    canonical(a.focus) === canonical(b.focus) &&
    (a.language || 'und') === (b.language || 'und') &&
    (a.focus !== a.sentence || canonical(a.definition) === canonical(b.definition))
  )
}
export function addCard(n: Notebook, draft: CardDraft, id: string, now: number) {
  const data = cardInput.parse(draft)
  if (n.cards.some((c) => c.project === n.current && isDuplicate(c, data))) return false
  if (n.cards.length >= 5000) throw Error('LIMIT')
  n.cards.unshift({ ...data, project: n.current, id, created: now })
  return true
}
export const blanked = (card: CardDraft) =>
  card.sentence === card.focus ? card.focus : card.sentence.split(card.focus).join('＿＿＿')
const safeField = (s: string) => {
  const v = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  return /^[=+\-@＝＋－＠]/.test(v) ? "'" + v : v
}
export function ankiTsv(cards: Card[]) {
  const rows = cards
    .filter((c) => c.confirmed)
    .map((c) => {
      const context = c.time ? ' · ' + c.time : ''
      return [
        blanked(c) + context,
        [c.focus, c.reading, c.definition, c.sample || c.sentence].filter(Boolean).join(' ｜ ')
      ]
        .map(safeField)
        .join('\t')
    })
  if (!rows.length) throw Error('INPUT')
  return '#separator:Tab\n#html:false\n' + rows.join('\n') + '\n'
}
export function matchingTerms(
  project: Pick<Project, 'terms'> | undefined,
  material: string,
  target: string
) {
  if (!project) return []
  return project.terms
    .filter((t) => canonical(t.target) === canonical(target) && material.includes(t.from))
    .sort((a, b) => b.from.length - a.from.length)
    .slice(0, 32)
    .map(({ from, to }) => ({ from, to }))
}
export function termConflicts(terms: Glossary[]) {
  const keys = terms.map((t) => canonical(t.from) + '\t' + canonical(t.target))
  return new Set(keys).size !== keys.length
}

export type Reference = { document: string; title: string; offset: number; passage: string }
export type ProjectContext = {
  rules?: string
  terms?: Pick<Glossary, 'from' | 'to'>[]
  references?: Reference[]
  hasLibrary?: boolean
}
const features = (text: string) => {
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[\p{L}\p{N}_-]{2,}/gu) || []
  const tokens = new Set<string>()
  for (const w of words) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w)) {
      for (let i = 0; i + 1 < w.length; i++) tokens.add(w.slice(i, i + 2))
      if (w.length === 1) tokens.add(w)
    } else tokens.add(w)
    if (tokens.size > 80) break
  }
  return [...tokens].slice(0, 80)
}
// Rank short overlapping local passages. Never open directories or attach files
// automatically. Only the excerpts displayed by the composer are eligible.
export function retrieve(project: Project | undefined, query: string): Reference[] {
  if (!project) return []
  const tokens = features(query.slice(0, 1800))
  if (!tokens.length) return []
  const result: Array<Reference & { score: number }> = []
  for (const doc of project.documents) {
    if (!doc.included) continue
    for (let offset = 0; offset < doc.text.length; offset += 540) {
      const passage = doc.text.slice(offset, offset + 680)
      const hay = passage.normalize('NFKC').toLowerCase()
      const score = tokens.reduce((n, s) => n + (hay.includes(s) ? Math.min(s.length, 10) : 0), 0)
      if (score) result.push({ score, document: doc.id, title: doc.title, passage, offset })
    }
  }
  const chosen: Reference[] = []
  for (const { score: _, ...section } of result.sort((a, b) => b.score - a.score)) {
    if (chosen.some((s) => s.document === section.document && Math.abs(s.offset - section.offset) <= 540))
      continue
    chosen.push(section)
    if (chosen.length >= 4) break
  }
  return chosen
}
export function makeContext(
  project: Project | undefined,
  question: string,
  text: string,
  target: string,
  withFiles: boolean
): ProjectContext | undefined {
  if (!project) return
  const terms = matchingTerms(project, text || question, target)
  const references = withFiles ? retrieve(project, question + '\n' + text) : []
  return { terms, references, rules: withFiles ? project.instructions : '', hasLibrary: withFiles }
}

const exchangeText = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .refine((s) => !s.includes('\0'))
const bundleSchema = z.object({
  format: z.literal('lingo-cards'),
  version: z.literal(1),
  entries: z
    .array(
      z.object({
        term: exchangeText(256).refine(Boolean),
        reading: exchangeText(512).optional(),
        language: z
          .string()
          .regex(/^[a-z]{2,3}$/)
          .optional(),
        definition: exchangeText(4000).refine(Boolean),
        example: exchangeText(3000).optional()
      })
    )
    .min(1)
    .max(2000)
})
export const cardLimit = 4 * 1024 * 1024
export function exportBundle(cards: Card[]) {
  const entries = cards
    .filter((c) => c.confirmed)
    .map((c) => ({
      term: c.focus,
      reading: c.reading,
      definition: c.definition,
      language: c.language || 'und',
      example: c.sample || (c.focus === c.sentence ? '' : c.sentence)
    }))
  const data = JSON.stringify(bundleSchema.parse({ format: 'lingo-cards', version: 1, entries }))
  if (new TextEncoder().encode(data).length > cardLimit) throw Error('LIMIT')
  return data
}
export function parseBundle(input: string): CardDraft[] {
  if (new TextEncoder().encode(input).length > cardLimit) throw Error('LIMIT')
  const data = bundleSchema.parse(JSON.parse(input))
  return data.entries.map(({ example, term, reading, definition, language }) => ({
    origin: 'manual',
    confirmed: true,
    focus: term,
    definition,
    language: language || 'und',
    reading: reading || '',
    sentence: example?.includes(term) ? example : term,
    sample: example || ''
  }))
}
