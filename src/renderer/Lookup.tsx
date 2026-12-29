import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, BookmarkPlus, Check, ChevronRight, Languages, Search, X } from 'lucide-react'
import { IconButton } from './ui'
import type { CardDraft } from '../shared/notebook'
import type { JapaneseResult } from '../shared/japanese'
import { message, errorCode } from '../shared/errors'
import './study.css'
const call = window.span.call

export function CardEditor({
  seed,
  scope,
  onClose
}: {
  seed: CardDraft
  scope: string
  onClose: () => void
}) {
  const [data, edit] = useState({ ...seed })
  const [status, set] = useState(''),
    [busy, lock] = useState(false),
    [done, finish] = useState(false)
  const change = (patch: Partial<CardDraft>) => {
    edit({ ...data, ...patch })
    set('')
  }
  async function save() {
    lock(true)
    try {
      const added = await call('saveCard', { scope, draft: { ...data, confirmed: true } })
      set(added ? '已加入复习卡' : '这张卡已收藏')
      finish(true)
    } catch (e) {
      set(message(errorCode(e)))
    } finally {
      lock(false)
    }
  }
  return (
    <section className="study-editor">
      <div className="study-row">
        <strong>原句复习卡</strong>
        <div className="grow" />
        <IconButton label="关闭制卡" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      {done ? (
        <div className="study-ok">
          <Check />
          {status}
        </div>
      ) : (
        <>
          <label>
            原句
            <textarea
              aria-label="复习原句"
              rows={2}
              value={data.sentence}
              maxLength={3000}
              onChange={(e) => change({ sentence: e.target.value })}
            />
          </label>
          <div className="study-row">
            <label>
              要记的部分
              <input
                aria-label="要记的部分"
                maxLength={256}
                value={data.focus}
                onChange={(e) => change({ focus: e.target.value })}
              />
            </label>
            <label>
              读音（可选）
              <input
                maxLength={512}
                value={data.reading}
                onChange={(e) => change({ reading: e.target.value })}
              />
            </label>
          </div>
          <label>
            含义或用法
            <textarea
              aria-label="含义或用法"
              rows={2}
              maxLength={4000}
              value={data.definition}
              onChange={(e) => change({ definition: e.target.value })}
            />
          </label>
          {data.focus && !data.sentence.includes(data.focus.trim()) && (
            <small>请从原句里选一个词或短语。</small>
          )}
          {seed.origin === 'caption' && (
            <label className="inline-check">
              <input
                type="checkbox"
                checked={data.confirmed}
                onChange={(e) => change({ confirmed: e.target.checked })}
              />
              我已核对这句转写
            </label>
          )}
          {status && <span role="alert">{status}</span>}
          <button
            className="primary"
            disabled={
              busy ||
              !data.sentence.trim() ||
              !data.focus.trim() ||
              !data.definition.trim() ||
              !data.sentence.includes(data.focus.trim()) ||
              (seed.origin === 'caption' && !data.confirmed)
            }
            onClick={save}
          >
            保存复习卡
          </button>
        </>
      )}
    </section>
  )
}

export function Lookup({
  text,
  scope,
  ask,
  origin = 'selection',
  time
}: {
  text: string
  scope: string
  ask?: (q: string) => void
  origin?: CardDraft['origin']
  time?: string
}) {
  const [data, set] = useState<JapaneseResult>(),
    [error, warn] = useState('')
  const [active, activate] = useState(0),
    [chosen, choose] = useState(0)
  const [editor, show] = useState<CardDraft>(),
    [preview, previewAI] = useState('')
  useEffect(() => {
    let live = true
    set(undefined)
    activate(0)
    choose(0)
    warn('')
    show(undefined)
    previewAI('')
    void call('lookup', text)
      .then((r) => {
        if (live) set(r)
      })
      .catch((e) => {
        if (live) warn(message(errorCode(e)))
      })
    return () => {
      live = false
    }
  }, [text])
  const terms = data?.terms || []
  const current = terms[active],
    reading = current?.options[chosen]
  const open = (i: number) => {
    activate(i)
    choose(0)
    show(undefined)
    previewAI('')
  }
  return (
    <section className="study-lookup">
      <div className="study-row">
        <span className="study-chip">
          <Languages /> 本机词典 · 日中
        </span>
        {terms.length > 1 && <small>点词切换</small>}
      </div>
      {error ? (
        <div role="alert">{error}</div>
      ) : !data ? (
        <small>查找读音…</small>
      ) : !current ? (
        <p>本机词典里没找到这个词。可以选短一点，或请模型解释。</p>
      ) : (
        <>
          {terms.length > 1 && (
            <div className="word-tokens">
              {terms.map((term, i) => (
                <button
                  key={term.at + term.form}
                  aria-pressed={i === active}
                  lang="ja"
                  onClick={() => open(i)}
                >
                  {term.form}
                </button>
              ))}
            </div>
          )}
          <div className="study-row baseline">
            <strong lang="ja" className="jp-word">
              {current.form}
            </strong>
            {reading.formKana && reading.formKana !== current.form && (
              <span lang="ja">{reading.formKana}</span>
            )}
            <span className="study-chip">{reading.part}</span>
            <div className="grow" />
            <button
              className="textAction"
              onClick={() =>
                show({
                  sentence: text,
                  focus: current.form,
                  definition: reading.gloss.split('\n').slice(0, 2).join('；'),
                  reading: reading.formKana || reading.kana,
                  origin,
                  language: 'ja',
                  confirmed: origin !== 'caption',
                  time
                })
              }
            >
              <BookmarkPlus />
              制卡
            </button>
          </div>
          {reading.base !== current.form && (
            <p className="lemma">
              原形 <b lang="ja">{reading.base}</b> <span lang="ja">{reading.kana}</span>
            </p>
          )}
          {current.options.length > 1 && (
            <div className="word-tokens alternates">
              {current.options.map((r, i) => (
                <button
                  key={i}
                  aria-pressed={chosen === i}
                  onClick={() => {
                    choose(i)
                    show(undefined)
                  }}
                  lang="ja"
                >
                  {r.base !== current.form ? r.base + ' · ' : ''}
                  {r.kana || r.base}
                </button>
              ))}
            </div>
          )}
          {reading.gloss ? (
            <div className="word-gloss">{reading.gloss}</div>
          ) : (
            <small>只有读音候选，暂缺中文释义。</small>
          )}
          {editor && <CardEditor seed={editor} scope={scope} onClose={() => show(undefined)} />}
        </>
      )}
      {data?.tips.map((hint, i) => (
        <p key={i} className="word-tip">
          {hint}
        </p>
      ))}
      {!!ask &&
        (!preview ? (
          <button
            className="textAction accent-text"
            onClick={() =>
              previewAI(
                '请结合所选日语原句，说明' +
                  (reading
                    ? '「' +
                      current.form +
                      '」' +
                      (reading.kana ? '（候选读音 ' + reading.kana + '）' : '')
                    : '这段话') +
                  '的实际含义、语气，并指出判断依据。读音不符时请纠正。'
              )
            }
          >
            结合语境讲解 <ChevronRight />
          </button>
        ) : (
          <div className="context-preview">
            <small>将把下面的原句和问题交给当前模型</small>
            <blockquote>{text}</blockquote>
            <textarea
              aria-label="语境问题"
              rows={3}
              maxLength={800}
              value={preview}
              onChange={(e) => previewAI(e.target.value)}
            />
            <div className="study-row">
              <button className="secondary" onClick={() => previewAI('')}>
                取消
              </button>
              <button
                className="primary"
                disabled={!preview.trim()}
                onClick={() => {
                  ask(preview.trim())
                  previewAI('')
                }}
              >
                发送给模型 <ArrowUpRight />
              </button>
            </div>
          </div>
        ))}
      <small className="lex-source">读音为候选 · IPADIC · 释义来自维基词典等，详见随附署名</small>
    </section>
  )
}
export function WordDesk({
  scope,
  ask,
  initial
}: {
  scope: string
  ask: (src: string, question: string) => void
  initial?: string
}) {
  const [draft, change] = useState(initial || '')
  const [text, lookup] = useState(initial || '')
  return (
    <>
      <form
        className="study-row search-word"
        onSubmit={(e) => {
          e.preventDefault()
          lookup(draft.trim())
        }}
      >
        <input
          aria-label="查日语"
          value={draft}
          onChange={(e) => change(e.target.value)}
          maxLength={512}
          placeholder="输入日语单词或句子"
        />
        <button className="primary" type="submit" disabled={!draft.trim()}>
          <Search /> 查词
        </button>
      </form>
      {text ? (
        <Lookup
          key={text}
          text={text}
          scope={scope}
          ask={(question) => ask(text, question)}
          origin="manual"
        />
      ) : (
        <div className="study-empty">
          <Languages />
          <h3>不用联网，也能查日语</h3>
          <p>选中日文后，点划词横条上的「解释」。</p>
          <div className="word-tokens">
            {['人気', '誤解を招きかねない。', 'お茶を飲んだ'].map((value) => (
              <button
                key={value}
                lang="ja"
                onClick={() => {
                  change(value)
                  lookup(value)
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

export function StudyModal({
  children,
  title,
  close
}: {
  children: ReactNode
  title: string
  close: () => void
}) {
  return (
    <div className="backdrop study-backdrop">
      <div className="study-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="study-head">
          <strong>{title}</strong>
          <div className="grow" />
          <IconButton label="关闭面板" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  )
}
