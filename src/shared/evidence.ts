import { stamp } from './time'
import type { Cue } from './types'

// One physical line per original cue. A translation is not a quote of the speaker.
export function originals(cues: Cue[]) {
  return cues
    .map((c) => '[' + stamp(c.start) + '] ' + c.text.replace(/[\r\n\u2028\u2029]+/g, ' ').trim())
    .join('\n')
}
export type Row = { time: string; text: string }
export function parseCues(source: string): Row[] {
  const out: Row[] = []
  for (const line of source.split(/\r?\n/)) {
    const m = /^\[((?:\d{2,3}:)?[0-5]\d:[0-5]\d)\]\s+(.+)$/.exec(line)
    if (m) out.push({ time: m[1], text: m[2] })
  }
  return out
}
// A timestamp is navigation only. Verification requires a unique literal quote
// in a single source cue at that same time. Never treat this as proof of a claim.
export function verifyClaims(answer: string, rows: Row[]) {
  const index = new Map<string, Row[]>()
  for (const r of rows) {
    const a = index.get(r.time) || []
    a.push(r)
    index.set(r.time, a)
  }
  const results: { claim: string; time: string; row?: Row; quote?: string }[] = []
  let missing = 0
  for (const line of answer.split(/\r?\n/)) {
    let claim = line.replace(/^(?:[-#*>•\s]+|\d+[.、)]\s*)+/u, '').trim()
    if (!claim) continue
    const times = Array.from(claim.matchAll(/\[((?:\d{2,3}:)?[0-5]\d:[0-5]\d)\]/g), (m) => m[1])
    const quotes = Array.from(
      claim.matchAll(/「([^」\n]{2,200})」|“([^”\n]{2,200})”|"([^"\n]{2,200})"/g),
      (m) => m[1] || m[2] || m[3]
    )
    if (times.length !== 1 || quotes.length !== 1) {
      missing++
      continue
    }
    const quote = quotes[0].trim()
    const found =
      quote.length >= 2 ? (index.get(times[0]) || []).filter((r) => r.text.includes(quote)) : []
    const row = found.length === 1 ? found[0] : undefined
    if (!row) missing++
    else if (results.length < 100)
      results.push({ claim: claim.slice(0, 440), row, quote, time: times[0] })
  }
  return { matches: results, missing }
}
export type Check = { time: string; explanation: string; value?: number }
export function ratioCheck(r: Row): Check | undefined {
  const s = r.text.normalize('NFKC').trim()
  const uncertain = { time: r.time, explanation: '请核对统计范围、分母和单位。' }
  if (
    !/(?:邀请|邀請|invitations?)/i.test(s) ||
    !/(?:回[复覆應应]|答复|repl(?:y|ies)|responses?)/i.test(s)
  )
    return
  if (
    /(?:约|約|超过|超過|不足|可能|估计|估計|多于|多於|未|不|(?:上|下|本|今|昨|前|去|明|这|這)[周週月天日年季]|not\b|about\b|last\b|this\b|over\b|[.]\d|[+-]\s*\d)/i.test(
      s
    )
  )
    return uncertain
  const counts = s.replace(/\d+(?:\.\d+)?\s*%/g, '').match(/\d+/g)
  if (counts?.length !== 2) return uncertain
  const zh =
    /(\d{1,8})\s*(份|封|条|條|个|個|张|張|次)邀[请請](?:函)?[\s,、]*(?:其中|共|有|收到|收[回到]了|获得|獲得|得到|已|总共|總共|发出|发出后|\s|,){0,6}(\d{1,8})\s*\2(?:的)?(?:回[复覆應应]|答复)/u.exec(
      s
    )
  const en =
    /\b(\d{1,8})\s+invitations?\b[\s,:-]*(?:(?:we |and |had |got |received |with |resulted in |yielded |produced ){0,3})(\d{1,8})\s+(?:repl(?:y|ies)|responses?)\b/i.exec(
      s
    )
  if (!zh && !en) return uncertain
  const total = Number(zh?.[1] ?? en?.[1]),
    parts = Number(zh?.[3] ?? en?.[2])
  if (total <= 0 || parts > total || parts !== Number(counts[1]) || total !== Number(counts[0]))
    return uncertain
  const value = Math.round((10000 * parts) / total) / 100
  return { time: r.time, value, explanation: '回复率 · ' + parts + ' ÷ ' + total + ' = ' + value + '%' }
}
export function evidenceFor(answer: string, source: string) {
  const rows = parseCues(source)
  const claims = verifyClaims(answer, rows)
  const checks = rows.map(ratioCheck).filter((r): r is Check => !!r)
  const owner =
    /(?:由|交给|交給|指派给|指派給)\s*[\p{L}]{1,16}\s*(?:负责|負責|跟进|跟進)|(?:\bassigned to\b|\bwill own\b|\bresponsible for\b)|(?:负责人|負責人)\s*[:：]\s*[\p{L}]{1,16}/iu
  return { ...claims, checks, unassigned: !rows.some((r) => owner.test(r.text)), rows }
}
