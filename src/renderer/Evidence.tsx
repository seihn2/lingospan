import { useMemo, useState } from 'react'
import { BookOpen, ChevronRight } from 'lucide-react'
import { evidenceFor } from '../shared/evidence'

export function Evidence({ answer, source }: { answer: string; source: string }) {
  const data = useMemo(() => evidenceFor(answer, source), [answer, source])
  const [index, set] = useState<number>()
  const selected = index === undefined ? undefined : data.matches[index]
  if (!data.rows.length) return null
  return (
    <section className="evidence" aria-label="核对字幕">
      <div>
        <BookOpen size={16} /> 核对原话 <small>仅限本次所选的 {data.rows.length} 条字幕</small>
      </div>
      {data.checks.slice(0, 15).map((c, i) => (
        <p className="check" key={i}>
          [{c.time}] {c.explanation}
        </p>
      ))}
      {data.unassigned && <p>负责人待确认 · 没找到明确指派，请对照原话。</p>}
      {data.missing > 0 && <p>有 {data.missing} 行未能同时匹配时间和原句，请核对后再引用。</p>}
      {data.matches.length > 0 && (
        <div className="claimList">
          <div>
            {data.matches.map((r, i) => (
              <button
                type="button"
                aria-expanded={index === i}
                key={i}
                onClick={() => set(index === i ? undefined : i)}
              >
                <time>{r.time}</time>
                <span>{r.claim.replace('[' + r.time + ']', '').trim()}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          {selected?.row && (
            <aside>
              <b>原字幕 · {selected.time}</b>
              <p>
                {selected.row.text.slice(0, selected.row.text.indexOf(selected.quote!))}
                <mark>{selected.quote}</mark>
                {selected.row.text.slice(
                  selected.row.text.indexOf(selected.quote!) + selected.quote!.length
                )}
              </p>
              <small>引文已匹配。请自行判断结论是否成立。</small>
            </aside>
          )}
        </div>
      )}
      {!data.matches.length && (
        <details>
          <summary>查看所选原文</summary>
          <p>{source}</p>
        </details>
      )}
    </section>
  )
}
