import { AnswerBody, AnswerSpeaker, useReplyMedia } from './Answer'
import { Polish } from './Polish'
import { routingFor, tierNames } from '../shared/routing'
import { Lookup } from './Lookup'
import { lookupCandidate } from '../shared/japanese'
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, ExternalLink, RotateCw, Square, X } from 'lucide-react'
import {
  labels,
  engines,
  actionTitles,
  MAX_HISTORY,
  MAX_INSTRUCTION,
  type Engine,
  type Turn
} from '../shared/types'
import type { QuickSelection } from '../shared/events'
import { message, errorCode } from '../shared/errors'
import { CopyButton, IconButton, useBridge } from './ui'
import { iconUrl, palette } from './theme'

const call = window.span.call
export function Quick() {
  const media = useReplyMedia()
  const [context, set] = useState<QuickSelection>()
  const [turns, history] = useState<Turn[]>([])
  const [engine, select] = useState<Engine>('codex-app')
  const [text, draft] = useState('')
  const [active, busy] = useState('')
  const [prompt, ask] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)
  const sticky = useRef(true)
  const updated = useRef(false)
  const presented = useRef<string | undefined>(undefined)
  const local = (q: QuickSelection) => q.action === 'explain' && !q.skill && lookupCandidate(q.text)
  function patch(id: string, fn: (q: Turn) => Turn) {
    history((prev) => prev.map((q) => (q.id === id ? fn(q) : q)))
  }
  function complete(id: string, error?: string) {
    busy((prev) => (prev === id ? '' : prev))
    patch(id, (q) => ({ ...q, state: error === 'ABORT' ? 'stopped' : error ? 'failed' : 'done', error }))
  }
  function start(
    q: QuickSelection,
    backend: Engine,
    previous: Turn[],
    instruction: string,
    initial = false,
    refresh = false
  ) {
    const id = crypto.randomUUID()
    const action = initial ? q.action : 'ask'
    const skill = initial ? q.skill : undefined
    const question = skill?.title || instruction || actionTitles[action]
    const source = { kind: 'selection' as const, text: q.text }
    const turn: Turn = {
      id,
      question,
      action,
      source: previous.length ? undefined : source,
      skill: skill?.name,
      engine: backend,
      model: routingFor(q.settings, backend).enabled ? '' : q.settings.models[backend],
      instruction,
      answer: '',
      created: Date.now(),
      state: 'streaming'
    }
    history([...previous, turn])
    busy(id)
    draft('')
    ask(false)
    sticky.current = true
    void call('start', {
      id,
      scope: q.scope,
      refresh,
      selectionId: q.id,
      engine: backend,
      task: {
        action,
        source,
        instruction,
        skill: skill?.name,
        history: previous
          .filter((t) => t.state === 'done')
          .slice(-MAX_HISTORY)
          .map((t) => ({ question: t.question, answer: t.answer }))
      }
    }).catch((e) => complete(id, errorCode(e)))
  }
  function present(payload: QuickSelection) {
    if (payload.id && presented.current === payload.id) return
    presented.current = payload.id
    busy('')
    ask(false)
    set(payload)
    palette(payload.settings)
    select(payload.settings.engine)
    history([])
    draft('')
    if (local(payload)) return
    if (payload.action === 'ask' && !payload.skill) {
      ask(true)
      requestAnimationFrame(() => input.current?.focus())
    } else start(payload, payload.settings.engine, [], '', true)
  }
  useEffect(() => {
    let current = true
    void call('quickInit').then((v) => {
      if (current && v && !updated.current) present(v)
    })
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void call('window', 'close')
    }
    window.addEventListener('keydown', key)
    return () => {
      current = false
      window.removeEventListener('keydown', key)
    }
  }, [])
  useBridge((e) => {
    media.receive(e)
    if (e.type === 'clearQuick' || e.type === 'quick') updated.current = true
    if (e.type === 'clearQuick') {
      presented.current = undefined
      set(undefined)
      history([])
      busy('')
      ask(false)
      draft('')
      sticky.current = true
    }
    if (e.type === 'quick') present(e.payload)
    if (e.type === 'modelUsed')
      patch(e.id, (q) => ({ ...q, model: e.model, tier: e.tier, reused: e.reused }))
    if (e.type === 'delta') patch(e.id, (q) => ({ ...q, answer: q.answer + e.text }))
    if (e.type === 'finish') complete(e.id, e.error)
  })
  useEffect(() => {
    if (context?.id) void call('quickReady', context.id)
  }, [context?.id])
  useEffect(() => {
    if (sticky.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [turns])
  if (!context) return null
  const q = context
  const submit = () => {
    if (!active && text.trim()) start(q, engine, turns, text.trim())
  }
  const again = () => {
    if (!active && last)
      start(q, engine, turns.slice(0, -1), last.instruction, !local(q) && turns.length === 1, true)
  }
  const handoff = () =>
    call('handoff', {
      id: crypto.randomUUID(),
      scope: q.scope,
      title: q.text.replace(/\s+/g, ' ').slice(0, 48),
      turns,
      updated: Date.now()
    })
  return (
    <div className="quick">
      <header>
        <img src={iconUrl(q.settings.accent)} />
        <strong>{q.skill?.title || actionTitles[q.action]}</strong>
        {q.projectName && <small>{q.projectName}</small>}
        <div className="grow" />
        <button disabled={!last || !!active} onClick={handoff}>
          <ExternalLink />
          在主窗口继续
        </button>
        <IconButton label="关闭" onClick={() => call('window', 'close')}>
          <X />
        </IconButton>
      </header>
      <details className="quote">
        <summary>{q.text.slice(0, 120)}</summary>
        <div>{q.text}</div>
      </details>
      <div
        className="quickText"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget
          sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50
        }}
      >
        {local(q) && (
          <Lookup
            key={q.id || q.text}
            text={q.text}
            scope={q.scope || ''}
            ask={!turns.length && !active ? (question) => start(q, engine, [], question) : undefined}
          />
        )}
        {prompt && <p>你想了解这段文字的什么内容？</p>}
        {turns.map((t, i) => (
          <div className="turn" key={t.id}>
            {t.instruction && <div className="user">{t.instruction}</div>}
            {(t.model || t.reused) && (
              <small className="routeTag">
                {t.reused ? '上次译文 · ' : ''}
                {t.tier && t.tier !== 'deep' ? tierNames[t.tier] + ' · ' : ''}
                {t.model}
              </small>
            )}
            {t.action === 'polish' && t.state === 'done' && i === 0 && !t.skill ? (
              <Polish result={t.answer} source={q.text} turn={t.id} />
            ) : (
              t.answer && <AnswerBody turn={t} media={media.entries.get(t.id)} />
            )}
            {t.state === 'streaming' && (
              <div className="busyDots">
                <i />
                <i />
                <i />
              </div>
            )}
            {t.error && <div className="error">{message(t.error)}</div>}
            {t.state !== 'streaming' && (
              <div className="quickActions">
                {t.answer && <CopyButton text={t.answer} />}
                {t.answer && t.state === 'done' && (
                  <AnswerSpeaker turn={t} media={media.entries.get(t.id)} />
                )}
                {i === turns.length - 1 && (
                  <button className="textAction" onClick={again}>
                    <RotateCw />
                    {engine === t.engine ? '重试' : '换模型重答'}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <footer>
        <div className="quickModel">
          <select
            value={engine}
            disabled={!!active}
            aria-label="划词模型"
            onChange={(e) => select(e.target.value as Engine)}
          >
            {engines.map((e) => (
              <option key={e} value={e} disabled={e === 'api' && !q.settings.baseURL}>
                {labels[e]}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        <input
          ref={input}
          aria-label="继续提问"
          placeholder={prompt ? '输入你的问题' : '继续提问…'}
          maxLength={MAX_INSTRUCTION}
          value={text}
          onChange={(e) => draft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
          }}
        />
        {active ? (
          <IconButton className="send" label="停止生成" onClick={() => call('cancel', active)}>
            <Square />
          </IconButton>
        ) : (
          <IconButton className="send" label="发送" disabled={!text.trim()} onClick={submit}>
            <ArrowUp />
          </IconButton>
        )}
      </footer>
    </div>
  )
}
