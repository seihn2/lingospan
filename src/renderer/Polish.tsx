import { useEffect, useMemo, useState } from 'react'
import { Undo2, Replace } from 'lucide-react'
import { compareWriting, quantities, allowPolish } from '../shared/polish'

type Status = 'ready' | 'copy' | 'applied' | 'restored' | 'check' | 'busy'
export function Polish({ turn, source, result }: { turn: string; source: string; result: string }) {
  const comparison = useMemo(() => compareWriting(source, result), [source, result])
  const [status, set] = useState<Status>('copy')
  useEffect(() => {
    let live = true
    window.span
      .call('editSelection', { turn, op: 'status' })
      .then((s) => {
        if (live) set(s)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [turn])
  const before = quantities(source),
    after = quantities(result)
  const numbers = before.length !== after.length || before.some((q, i) => q !== after[i])
  const same = source === result
  const act = async (op: 'apply' | 'undo') => {
    set('busy')
    try {
      set(await window.span.call('editSelection', { turn, op }))
    } catch {
      set('check')
    }
  }
  if (same)
    return (
      <div className="editPreview">
        <p>{source}</p>
        <small>没有需要修改的地方。</small>
      </div>
    )
  return (
    <div className="editPreview">
      <small>原文</small>
      <p>{comparison.before.map((v, i) => (v.changed ? <del key={i}>{v.text}</del> : v.text))}</p>
      <small>改稿</small>
      <p>{comparison.after.map((v, i) => (v.changed ? <ins key={i}>{v.text}</ins> : v.text))}</p>
      {(before.length > 0 || after.length > 0) && (
        <div className={'quantities' + (numbers ? ' attention' : '')}>
          {numbers ? '请核对数字和单位' : '保留的数字和单位'}
          <div>
            {before.join(' · ') || '无'}
            {numbers && ' → ' + (after.join(' · ') || '无')}
          </div>
        </div>
      )}
      {status === 'ready' && allowPolish(source, result) ? (
        <button className="primary" onClick={() => act('apply')}>
          <Replace size={16} />
          确认替换选文
        </button>
      ) : status === 'applied' ? (
        <button className="secondary" onClick={() => act('undo')}>
          <Undo2 size={16} />
          撤销替换
        </button>
      ) : status === 'restored' ? (
        <small>已恢复原文</small>
      ) : status === 'check' ? (
        <small>无法确认原位置的状态，请回到原窗口核对。</small>
      ) : status === 'busy' ? (
        <small>正在核对原文…</small>
      ) : (
        <small>
          {numbers ? '数字或单位有变化，仅提供复制。' : '无法安全替换这段文字，可以复制改稿。'}
        </small>
      )}
    </div>
  )
}
