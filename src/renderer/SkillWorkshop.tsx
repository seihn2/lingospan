import { useState } from 'react'
import { Sparkles, Play, Check, Plus } from 'lucide-react'
import { editableIntent, validName, type Skill } from '../shared/skills'
import { message, errorCode } from '../shared/errors'
import type { Turn } from '../shared/types'
import { StudyModal } from './Lookup'
import { Markdown } from './ui'
const call = window.span.call
type Props = {
  turns: Turn[]
  engine: string
  close: () => void
  lock: (v: boolean) => void
  save: (s: Skill) => void
}

export function SkillWorkshop({ turns, engine, close, lock, save }: Props) {
  const [steps, set] = useState(() =>
    turns.map((t) => ({ checked: false, text: editableIntent(t.instruction || t.question) }))
  )
  const [busy, wait] = useState(false),
    [error, warn] = useState(''),
    [sample, type] = useState(''),
    [result, see] = useState('')
  const [draft, edit] = useState<Skill>()
  const selected = steps.filter((s) => s.checked && s.text.trim()).map((s) => s.text.trim())
  const size = JSON.stringify(selected).length
  async function run(work: () => Promise<void>) {
    warn('')
    wait(true)
    lock(true)
    try {
      await work()
    } catch (e) {
      warn(message(errorCode(e)))
    } finally {
      lock(false)
      wait(false)
    }
  }
  const update = (patch: Partial<Skill>) => {
    if (draft) edit({ ...draft, ...patch })
    see('')
    warn('')
  }
  const change = (index: number, part: Partial<(typeof steps)[number]>) =>
    set(steps.map((s, i) => (i === index ? { ...s, ...part } : s)))
  const valid =
    draft &&
    validName(draft.name) &&
    draft.title.trim() &&
    draft.description.trim() &&
    draft.instructions.trim()
  return (
    <StudyModal
      title="把对话变成 Skill"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="study-body">
        <div className="study-row actions">
          <span className="study-chip">{draft ? '2　编辑和试跑' : '1　挑选要求'}</span>
          <span className="grow" />
          <small>{engine}</small>
        </div>
        {!draft ? (
          <>
            <p>下次还想沿用哪些要求？</p>
            <small>
              勾选后可以改写。只发送选中的文字，不附原文、字幕或回答。请检查姓名和客户信息，后面的修改优先。
            </small>
            {steps.map((s, i) => (
              <div key={i} className="study-item">
                <input
                  type="checkbox"
                  checked={s.checked}
                  aria-label={'保留第 ' + (i + 1) + ' 项'}
                  disabled={busy}
                  onChange={(e) => change(i, { checked: e.target.checked })}
                />
                <textarea
                  aria-label={'要求 ' + (i + 1)}
                  rows={Math.max(1, Math.min(4, Math.ceil(s.text.length / 40)))}
                  maxLength={1000}
                  value={s.text}
                  disabled={busy}
                  onChange={(e) => change(i, { text: e.target.value, checked: true })}
                />
              </div>
            ))}
            {steps.length < 10 && (
              <button
                className="textAction"
                disabled={busy}
                onClick={() => set([...steps, { text: '', checked: true }])}
              >
                <Plus /> 补一条要求
              </button>
            )}
          </>
        ) : (
          <div className="project-form">
            <div className="study-row">
              <label>
                菜单名称
                <input
                  maxLength={36}
                  value={draft.title}
                  disabled={busy}
                  onChange={(e) => update({ title: e.target.value })}
                />
              </label>
              <label>
                标识符
                <input
                  maxLength={63}
                  value={draft.name}
                  disabled={busy}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
            </div>
            {!validName(draft.name) && <small>标识符只能含小写英文字母、数字和连接符。</small>}
            <label>
              适用场景
              <input
                maxLength={900}
                disabled={busy}
                value={draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </label>
            <label>
              步骤和格式
              <textarea
                aria-label="步骤和格式"
                value={draft.instructions}
                rows={7}
                disabled={busy}
                maxLength={12000}
                onChange={(e) => update({ instructions: e.target.value })}
              />
            </label>
            <label>
              换一份材料试跑
              <textarea
                aria-label="试跑素材"
                rows={4}
                placeholder="粘贴另一段文字。试跑不使用原对话或项目资料。"
                value={sample}
                maxLength={12000}
                disabled={busy}
                onChange={(e) => {
                  type(e.target.value)
                  see('')
                }}
              />
            </label>
            {result && (
              <div className="study-editor">
                <b>试跑结果</b>
                <Markdown text={result} />
              </div>
            )}
            <small>只保存名称、用途和步骤。试跑结果和素材不会写进文件。保存前请确认没有私人资料。</small>
          </div>
        )}
        <div className="sticky-actions study-row actions">
          {busy ? (
            <>
              <small>正在等待 {engine}…</small>
              <span className="grow" />
              <button className="secondary" onClick={() => call('cancelSkill')}>
                停止
              </button>
            </>
          ) : draft ? (
            <>
              <button
                className="secondary"
                onClick={() => {
                  edit(undefined)
                  warn('')
                  see('')
                }}
              >
                上一步
              </button>
              <span className="grow" />
              <button
                className="secondary"
                disabled={!sample.trim() || !valid}
                onClick={() =>
                  run(async () => {
                    see('')
                    see(await call('trySkill', { draft, sample: sample.trim() }))
                  })
                }
              >
                <Play /> 试跑
              </button>
              <button
                className="primary"
                disabled={!valid || !result}
                onClick={() => run(async () => save(await call('storeDraft', draft)))}
              >
                <Check /> 确认保存
              </button>
            </>
          ) : (
            <>
              <small>
                已选 {selected.length} 项{size > 3800 ? ' · 请缩短要求' : ''}
              </small>
              <span className="grow" />
              <button
                className="primary"
                disabled={!selected.length || size > 3800}
                onClick={() => run(async () => edit(await call('draftSkill', selected)))}
              >
                <Sparkles /> 生成草稿
              </button>
            </>
          )}
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
        </div>
      </div>
    </StudyModal>
  )
}
