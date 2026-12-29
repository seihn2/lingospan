import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Pin,
  Layers2,
  CircleAlert,
  Plus,
  Search,
  Sparkles,
  X,
  Languages,
  BookOpen,
  ListChecks,
  ScanText,
  Mail,
  Quote,
  TextSearch,
  AudioLines,
  FileCheck2
} from 'lucide-react'
import { type SkillRef } from '../shared/skills'
import { type Tier, tierNames } from '../shared/routing'
import { starters, starterKey, matchesSkill, type Starter } from '../shared/templates'
import { message, errorCode } from '../shared/errors'
import './skill-shelf.css'

type Props = { id: string; items: SkillRef[]; pick: (name: string) => Promise<void> }
type Draft = { title: string; instructions: string; tier: Tier; pinned: boolean }
const call = window.span.call
const illustrations = [
  Languages,
  ScanText,
  BookOpen,
  TextSearch,
  Mail,
  ListChecks,
  Quote,
  FileCheck2,
  AudioLines
]

export function SkillShelf({ items, id, pick }: Props) {
  const [filter, find] = useState('')
  const [draft, edit] = useState<Draft>()
  const [notice, say] = useState('')
  const [selected, select] = useState<string[]>()
  const [failed, markError] = useState(false)
  const [busy, wait] = useState(false)
  const [mine, tab] = useState(items.length > 0)
  const search = useRef<HTMLInputElement>(null)
  const count = items.filter((s) => s.pinned).length
  const own = items.filter((item) => matchesSkill(item, filter))
  const suggestions = starters.filter((item) => matchesSkill(item, filter))
  const source = filter.trim() ? 'search' : mine ? 'mine' : 'starters'
  const hasRoom = count < 3
  const back = () => {
    if (busy) return
    say('')
    if (draft) edit(undefined)
    else if (filter) {
      find('')
      search.current?.focus()
    } else if (selected) select(undefined)
    else void call('skillBar', { id, open: false }).catch(() => {})
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    wait(true)
    markError(false)
    say('')
    try {
      await fn()
    } catch (e) {
      markError(true)
      say(message(errorCode(e)))
    } finally {
      wait(false)
    }
  }
  const start = (s?: Starter) => {
    say('')
    edit({
      title: s?.title || '',
      instructions: s?.instructions || '',
      tier: s?.tier || 'standard',
      pinned: hasRoom
    })
  }
  function toggle(key: string) {
    if (!selected || busy) return
    say('')
    if (selected.includes(key)) select(selected.filter((k) => k !== key))
    else if (selected.length < 4) select([...selected, key])
  }
  const full = (key: string) => selected?.length === 4 && !selected.includes(key)
  const order = (key: string) => (
    <b className="ss-rank" aria-hidden="true">
      {(selected?.indexOf(key) ?? -1) + 1 || ''}
    </b>
  )
  function compose() {
    if (!selected || selected.length < 2) return
    void run(async () => {
      const parts = await call('barCombine', { id, keys: selected })
      edit({ ...parts, pinned: hasRoom })
    })
  }
  const ready = !!draft?.instructions.trim() && !!draft.title.trim() && !busy
  async function create(use: boolean) {
    if (!draft || !ready) return
    await run(async () => {
      const saved = await call('barCreate', { ...draft, id })
      edit(undefined)
      select(undefined)
      tab(true)
      find('')
      if (use) await pick(saved.name)
      else say(saved.pinned ? '已固定到划词浮条' : '已加入我的 Skill')
    })
  }
  useEffect(() => {
    if (!draft) search.current?.focus()
  }, [draft === undefined])
  return (
    <section
      className="skillShelf"
      role="dialog"
      aria-label="划词 Skill"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          back()
        }
        if (e.key === 'Enter' && draft && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          void create(false)
        }
      }}
    >
      <header>
        <button
          className="ss-icon"
          disabled={busy}
          aria-label={
            draft ? '返回列表' : filter ? '清空搜索并返回' : selected ? '结束组合' : '返回划词浮条'
          }
          onClick={back}
        >
          <ArrowLeft />
        </button>
        <strong>
          {draft ? (selected ? '编辑组合' : '新建 Skill') : selected ? '组合 Skill' : '划词 Skill'}
        </strong>
        <span className="grow" />
        {!draft && (
          <button
            className="ss-combine-toggle"
            disabled={busy}
            onClick={() => {
              say('')
              select(selected ? undefined : [])
            }}
          >
            <Layers2 />
            {selected ? '取消组合' : '组合'}
          </button>
        )}
        {!draft && !selected && (
          <button disabled={busy} className="ss-new" onClick={() => start()}>
            <Plus />
            新建 Skill
          </button>
        )}
        <button className="ss-icon" aria-label="关闭" onClick={() => call('window', 'close')}>
          <X />
        </button>
      </header>
      {draft ? (
        <div className="ss-editor">
          <label>
            名称
            <input
              autoFocus
              aria-label="Skill 名称"
              placeholder="如，日语标音"
              maxLength={36}
              value={draft.title}
              onChange={(e) => edit({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            选中文字后，想让它做什么？
            <textarea
              aria-label="处理要求"
              maxLength={12000}
              placeholder="例如，标出每个日语汉字的读音，再用中文解释整句。"
              value={draft.instructions}
              onChange={(e) => edit({ ...draft, instructions: e.target.value })}
            />
          </label>
          <div className="ss-tier" role="group" aria-label="模型分级">
            <span>模型分级</span>
            {(['quick', 'standard', 'deep'] as const).map((k) => (
              <button key={k} aria-pressed={draft.tier === k} onClick={() => edit({ ...draft, tier: k })}>
                {tierNames[k]}
              </button>
            ))}
          </div>
          <p>固定模型时，仍使用你指定的模型。</p>
          <label className="ss-pin">
            <input
              type="checkbox"
              checked={draft.pinned && hasRoom}
              disabled={!hasRoom}
              onChange={(e) => edit({ ...draft, pinned: e.target.checked })}
            />
            {hasRoom ? '固定到划词浮条' : '浮条已满，保存后可在「我的」中使用'}
          </label>
          <p>「仅保存」会把 Skill 存在本机。「保存并使用」还会把选文交给模型。</p>
          {notice && <small role="status">{notice}</small>}
          <footer>
            <button disabled={!ready} className="secondary" onClick={() => create(false)}>
              仅保存
            </button>
            <button disabled={!ready} className="primary" onClick={() => create(true)}>
              保存并使用
              <ArrowUpRight />
            </button>
          </footer>
        </div>
      ) : (
        <>
          <div className="ss-search">
            <Search />
            <input
              ref={search}
              value={filter}
              maxLength={120}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.key !== 'Enter' || !filter.trim()) return
                e.preventDefault()
                if (own.length === 1) {
                  if (selected) toggle(own[0].name)
                  else void run(() => pick(own[0].name))
                } else if (!own.length && suggestions.length === 1) {
                  if (selected) toggle(starterKey(suggestions[0]))
                  else start(suggestions[0])
                }
              }}
              onChange={(e) => {
                find(e.target.value)
                say('')
              }}
              aria-label="搜索 Skill"
              placeholder="搜索我的 Skill 和模板"
            />
            {!!filter && (
              <button
                aria-label="清空搜索"
                onClick={() => {
                  find('')
                  search.current?.focus()
                }}
              >
                <X />
              </button>
            )}
          </div>
          {source !== 'search' && (
            <div className="ss-tabs" role="tablist">
              <button
                role="tab"
                aria-selected={mine}
                onClick={() => {
                  tab(true)
                  say('')
                }}
              >
                我的 <span>{items.length}</span>
              </button>
              <button
                role="tab"
                aria-selected={!mine}
                onClick={() => {
                  tab(false)
                  say('')
                }}
              >
                发现模板 <span>{starters.length}</span>
              </button>
              <span className="grow" />
              <small>已固定 {count}/3</small>
            </div>
          )}
          <div className="ss-items" key={source}>
            {source !== 'starters' &&
              own.map((s) => (
                <div className="ss-entry" key={s.name}>
                  <button
                    disabled={busy || full(s.name)}
                    onClick={() => (selected ? toggle(s.name) : run(() => pick(s.name)))}
                    className="ss-use"
                    aria-pressed={selected?.includes(s.name)}
                    aria-label={(selected ? '组合技能 ' : '使用 ') + s.title}
                  >
                    <i>
                      <Sparkles />
                    </i>
                    <span>
                      <b>{s.title}</b>
                      <em>{s.description}</em>
                    </span>
                    <small>{tierNames[s.tier || 'deep']}</small>
                    {selected && order(s.name)}
                  </button>
                  {!selected && (
                    <button
                      className="ss-icon"
                      disabled={busy}
                      aria-label={(s.pinned ? '取消固定 ' : '固定 ') + s.title}
                      aria-pressed={s.pinned}
                      onClick={() =>
                        run(async () => {
                          await call('barPin', { id, name: s.name, pinned: !s.pinned })
                          say(s.pinned ? '已从浮条移除，仍可在这里使用' : '已固定到划词浮条')
                        })
                      }
                    >
                      <Pin fill={s.pinned ? 'currentColor' : 'none'} />
                    </button>
                  )}
                </div>
              ))}
            {source === 'search' && suggestions.length > 0 && <p className="ss-category">可添加的模板</p>}
            {source !== 'mine' &&
              suggestions.map((s) => {
                const key = starterKey(s)
                const Icon = illustrations[starters.indexOf(s)] || Sparkles
                return (
                  <div key={s.title} className="ss-entry">
                    <button
                      disabled={busy || full(key)}
                      className="ss-use"
                      aria-pressed={selected?.includes(key)}
                      aria-label={(selected ? '组合模板 ' : '添加 ') + s.title}
                      onClick={() => (selected ? toggle(key) : start(s))}
                    >
                      <i>
                        <Icon />
                      </i>
                      <span>
                        <b>{s.title}</b>
                        <em>{s.label}</em>
                      </span>
                      <small>{tierNames[s.tier]}</small>
                      {selected ? order(key) : <ChevronRight />}
                    </button>
                  </div>
                )
              })}
            {!own.length && (source === 'mine' || !suggestions.length) && (
              <div className="ss-empty">
                <Sparkles />
                <b>{source === 'mine' ? '还没有自己的 Skill' : '没有符合的 Skill'}</b>
                <button
                  className="ss-new"
                  onClick={() => {
                    find('')
                    tab(false)
                  }}
                >
                  看看现成的模板
                </button>
              </div>
            )}
          </div>
          {selected ? (
            <div role="status" className={'ss-info ss-combine' + (notice && failed ? ' ss-error' : '')}>
              {notice || (
                <>
                  <span>已选 {selected.length}/4</span>
                  <span className="ss-combine-help"> · 按选择顺序合成一次提问</span>
                </>
              )}
              <button disabled={busy || selected.length < 2} className="primary" onClick={compose}>
                预览组合
                <ChevronRight />
              </button>
            </div>
          ) : (
            <div role="status" className={'ss-info' + (notice && failed ? ' ss-error' : '')}>
              {notice ? (
                <>
                  {failed ? <CircleAlert /> : <Check />}
                  {notice}
                </>
              ) : source === 'mine' ? (
                '点名称处理本次选文。右侧图钉可调整浮条。'
              ) : source === 'search' ? (
                '点自己的 Skill 直接使用，点模板先查看指令。'
              ) : (
                '选一个模板，改成自己的要求。'
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
