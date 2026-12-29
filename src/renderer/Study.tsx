import { useState, useMemo } from 'react'
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileText,
  FilePlus2,
  Folder,
  Layers,
  Plus,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { CardEditor, StudyModal, WordDesk } from './Lookup'
import {
  activeProject,
  scope,
  blanked,
  makeContext,
  type CardDraft,
  type Notebook,
  type Project,
  type Doc
} from '../shared/notebook'
import { languages } from '../shared/types'
import { errorCode, message } from '../shared/errors'
import { IconButton } from './ui'
const call = window.span.call
const uuid = () => crypto.randomUUID()
type Props = {
  book: Notebook
  target: string
  close: () => void
  change: (n: Notebook, removed?: string) => void
  ask: (src: string, question: string) => void
  notify: (m: string) => void
}
type Tab = 'words' | 'cards' | 'projects'
export type StudyEntry = { tab: Tab; text?: string }
export function Study({ entry, ...props }: Props & { entry: StudyEntry }) {
  const [tab, pick] = useState<Tab>(entry.tab)
  const p = activeProject(props.book)
  const key = scope(p),
    count = props.book.cards.filter((c) => c.project === props.book.current).length
  return (
    <StudyModal title="学习与资料" close={props.close}>
      <div className="study-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'words'} onClick={() => pick('words')}>
          <BookOpen /> 日语查词
        </button>
        <button role="tab" aria-selected={tab === 'cards'} onClick={() => pick('cards')}>
          <Layers /> 复习卡 {count || ''}
        </button>
        <button role="tab" aria-selected={tab === 'projects'} onClick={() => pick('projects')}>
          <Folder /> 项目与译名
        </button>
        <span className="grow" />
        <span className="study-label">{p?.name || '个人'}</span>
      </div>
      <div key={key + tab} className="study-body" role="tabpanel">
        {tab === 'words' ? (
          <WordDesk initial={entry.text} scope={key} ask={props.ask} />
        ) : tab === 'cards' ? (
          <Review {...props} />
        ) : (
          <Projects {...props} />
        )}
      </div>
    </StudyModal>
  )
}

function Review({ book, notify }: Props) {
  const current = scope(activeProject(book))
  const cards = book.cards.filter((c) => c.project === book.current)
  const [picked, choose] = useState<string[]>([])
  const [quiz, next] = useState<number>(),
    [answer, reveal] = useState(false),
    [draft, create] = useState(false)
  const [guess, type] = useState(''),
    [deleting, confirm] = useState('')
  const [incoming, preview] = useState<CardDraft[]>(),
    [selected, check] = useState<number[]>([])
  const [working, busy] = useState(false)
  const [query, search] = useState('')
  const visible = cards.filter((c) =>
    (c.focus + c.reading + c.sentence + c.definition).toLowerCase().includes(query.trim().toLowerCase())
  )
  const chosen = cards.filter((c) => picked.includes(c.id))
  const practice = chosen.length ? chosen : visible
  const active = quiz !== undefined ? practice[quiz] : undefined
  function run(work: () => Promise<unknown>) {
    busy(true)
    void work()
      .catch((e) => notify(message(errorCode(e))))
      .finally(() => busy(false))
  }
  function save(format: 'exchange' | 'anki') {
    run(async () => {
      if (await call('exportCards', { scope: current, ids: picked, format }))
        notify('已导出 ' + chosen.length + ' 张复习卡')
    })
  }
  if (quiz !== undefined) {
    return (
      <div className="study-quiz">
        <div className="study-row">
          <small>
            {Math.min(quiz + 1, practice.length)} / {practice.length}
          </small>
          <div className="grow" />
          <button className="secondary" onClick={() => next(undefined)}>
            结束复习
          </button>
        </div>
        {active ? (
          <div className="review-prompt">
            <small>
              {active.time ? active.time + ' · ' : ''}
              {active.focus === active.sentence ? '还记得它的意思吗？' : '空白处少了什么？'}
            </small>
            <h2>{blanked(active)}</h2>
            {!answer ? (
              <form
                className="study-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  reveal(true)
                }}
              >
                <input
                  autoFocus
                  aria-label="我的回答"
                  placeholder="写下答案，或先在心里想一遍"
                  value={guess}
                  onChange={(e) => type(e.target.value)}
                />
                <button className="primary" type="submit">
                  看答案
                </button>
              </form>
            ) : (
              <>
                {guess && <p>你的回答　{guess}</p>}
                <p>
                  <b>{active.focus}</b>　{active.reading}
                </p>
                <p>{active.definition}</p>
                {(active.sample || active.sentence !== active.focus) && (
                  <blockquote>{active.sample || active.sentence}</blockquote>
                )}
                <button
                  className="primary"
                  onClick={() => {
                    reveal(false)
                    type('')
                    next(quiz + 1)
                  }}
                >
                  下一张 <ChevronRight />
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="study-empty">
            <Check />
            <h3>这轮复习完成了</h3>
            <button className="secondary" onClick={() => next(undefined)}>
              返回复习卡
            </button>
          </div>
        )}
      </div>
    )
  }
  if (incoming)
    return (
      <>
        <div className="study-row actions">
          <button
            className="secondary"
            onClick={() => check(selected.length ? [] : incoming.map((_, i) => i))}
          >
            {selected.length ? '取消全选' : '全选'}
          </button>
          <span className="grow" />
          <button className="secondary" onClick={() => preview(undefined)}>
            取消
          </button>
          <button
            className="primary"
            disabled={working || !selected.length}
            onClick={() =>
              run(async () => {
                const n = await call('importCards', {
                  scope: current,
                  entries: incoming.filter((_, i) => selected.includes(i))
                })
                notify('新增 ' + n + ' 张，已跳过重复内容')
                preview(undefined)
                check([])
              })
            }
          >
            导入所选 {selected.length}
          </button>
        </div>
        {incoming.map((entry, i) => (
          <label key={i} className="study-item">
            <input
              type="checkbox"
              checked={selected.includes(i)}
              onChange={(e) =>
                check(e.target.checked ? [...selected, i] : selected.filter((k) => k !== i))
              }
            />
            <div>
              <b>
                {entry.focus}　{entry.reading}
              </b>
              <p>{entry.definition}</p>
              <small>{entry.sample}</small>
            </div>
          </label>
        ))}
      </>
    )
  return (
    <>
      <div className="study-row actions">
        <button
          className="primary"
          onClick={() => {
            reveal(false)
            type('')
            next(0)
          }}
          disabled={!practice.length}
        >
          开始复习 {practice.length || ''}
        </button>
        <button className="secondary" onClick={() => create(!draft)}>
          <Plus /> 制卡
        </button>
        <span className="grow" />
        <button
          className="secondary"
          disabled={working}
          onClick={() =>
            run(async () => {
              const data = await call('chooseCards')
              if (data) {
                preview(data)
                check([])
              }
            })
          }
        >
          <Upload /> 从 LingoShelf 导入
        </button>
      </div>
      {draft && (
        <CardEditor
          seed={{
            origin: 'manual',
            sentence: '',
            focus: '',
            definition: '',
            reading: '',
            confirmed: true
          }}
          scope={current}
          onClose={() => create(false)}
        />
      )}
      {!cards.length ? (
        <div className="study-empty">
          <Layers />
          <h3>先留下一句想记住的话</h3>
          <p>查日语、校对字幕时可以制卡，也能导入平板上的生词。</p>
        </div>
      ) : (
        <>
          <div className="study-row actions">
            <input
              placeholder="搜索复习卡"
              aria-label="搜索复习卡"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                choose([])
              }}
            />
            <button
              className="textAction"
              onClick={() => choose(picked.length ? [] : visible.map((c) => c.id))}
            >
              {picked.length ? '清空选择' : '全选'}
            </button>
            <button
              className="secondary"
              disabled={working || !picked.length}
              onClick={() => save('anki')}
            >
              <Download /> Anki
            </button>
            <button
              className="secondary"
              disabled={working || !picked.length}
              onClick={() => save('exchange')}
            >
              导出给 LingoShelf
            </button>
          </div>
          <small>
            {picked.length ? '已选 ' + picked.length + ' 张 · ' : ''}
            勾选要导出的卡片。只含文字，不包含声音或画面。
          </small>
          {visible.map((c) => (
            <div key={c.id} className="study-item">
              <input
                aria-label={'选择 ' + c.focus}
                type="checkbox"
                checked={picked.includes(c.id)}
                onChange={(e) =>
                  choose(e.target.checked ? [...picked, c.id] : picked.filter((k) => k !== c.id))
                }
              />
              <div>
                <strong>{c.focus}</strong>　<span>{c.reading}</span>
                <p>{c.definition}</p>
                <small>
                  {c.time && c.time + ' · '}
                  {c.sample || c.sentence}
                </small>
              </div>
              {deleting === c.id ? (
                <div className="study-row">
                  <button className="secondary" onClick={() => confirm('')}>
                    取消
                  </button>
                  <button
                    className="textAction danger"
                    onClick={() =>
                      run(async () => {
                        await call('discardCard', c.id)
                        choose(picked.filter((k) => k !== c.id))
                        confirm('')
                      })
                    }
                  >
                    确认删除
                  </button>
                </div>
              ) : (
                <IconButton label="删除复习卡" onClick={() => confirm(c.id)}>
                  <Trash2 />
                </IconButton>
              )}
            </div>
          ))}
        </>
      )}
    </>
  )
}
const blankProject = (): Project => ({
  name: '',
  id: uuid(),
  revision: uuid(),
  terms: [],
  instructions: '',
  documents: []
})
function Projects({ book, target, change, notify }: Props) {
  const selected = activeProject(book),
    key = scope(selected)
  const [project, edit] = useState<Project | undefined>(selected)
  const [dirty, touch] = useState(false),
    [busy, lock] = useState(false),
    [remove, erase] = useState(false)
  const [preview, inspect] = useState<string>()
  const update = (part: Partial<Project>) => {
    if (project) edit({ ...project, ...part })
    touch(true)
  }
  const [error, showError] = useState('')
  async function request(cmd: { select?: string; remove?: string; update?: Project }) {
    if (busy) return
    try {
      lock(true)
      const n = await call('changeProject', { scope: key, ...cmd })
      touch(false)
      change(n, cmd.remove)
      edit(activeProject(n))
      notify(
        cmd.remove
          ? '项目已移除'
          : cmd.update
            ? '已保存，接下来的问题会使用新资料'
            : '已切换到 ' + (activeProject(n)?.name || '个人')
      )
    } catch (e) {
      showError(message(errorCode(e)))
    } finally {
      lock(false)
    }
  }
  const addDoc = (doc: Doc) => {
    if (!project) return
    update({ documents: [...project.documents, doc] })
    inspect(doc.id)
  }
  const changeDoc = (patch: Partial<Doc>, id: string) =>
    update({ documents: project!.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)) })
  return (
    <>
      <div className="study-row actions">
        <select
          aria-label="当前项目"
          disabled={busy || dirty}
          value={book.current}
          onChange={(e) => request({ select: e.target.value })}
        >
          <option value="">个人 · 不引用项目资料</option>
          {book.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          disabled={busy || dirty}
          className="secondary"
          onClick={() => {
            touch(true)
            edit(blankProject())
            erase(false)
          }}
        >
          <Plus /> 新项目
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {!project ? (
        <div className="study-empty">
          <Folder />
          <h3>把不同作品的资料分开</h3>
          <p>
            给每部书、影片或客户建一个项目，保存译名和参考资料。
            <br />
            切回「个人」就不再使用这些内容。
          </p>
        </div>
      ) : (
        <>
          <div className="project-form">
            <label>
              项目名称
              <input
                maxLength={48}
                placeholder="例如 剧本 · 第一集"
                aria-label="项目名称"
                value={project.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label>
              回答要求
              <textarea
                value={project.instructions}
                onChange={(e) => update({ instructions: e.target.value })}
                maxLength={1800}
                placeholder="只用于本项目的主窗口问答。可留空。"
              />
            </label>
            <div className="study-row">
              <b>译名</b>
              <span className="grow" />
              <button
                disabled={project.terms.length >= 300}
                className="secondary"
                onClick={() => update({ terms: [...project.terms, { from: '', to: '', target }] })}
              >
                <Plus /> 添加译名
              </button>
            </div>
            <small>
              划词、模型字幕和全屏翻译只使用原文中出现的词，目标语言必须一致。离线字幕包不支持译名表。
            </small>
            {project.terms.map((t, i) => {
              const patch = (value: Partial<typeof t>) =>
                update({ terms: project.terms.map((v, j) => (i === j ? { ...v, ...value } : v)) })
              return (
                <div className="study-row" key={i}>
                  <input
                    value={t.from}
                    maxLength={80}
                    aria-label="原词"
                    placeholder="原词"
                    onChange={(e) => patch({ from: e.target.value })}
                  />
                  <ChevronRight />
                  <input
                    value={t.to}
                    maxLength={150}
                    aria-label="译名"
                    placeholder="译名"
                    onChange={(e) => patch({ to: e.target.value })}
                  />
                  <input
                    aria-label="译文语言"
                    maxLength={64}
                    list="term-languages"
                    value={t.target}
                    onChange={(e) => patch({ target: e.target.value })}
                  />
                  <IconButton
                    label="移除译名"
                    onClick={() => update({ terms: project.terms.filter((_, j) => i !== j) })}
                  >
                    <X />
                  </IconButton>
                </div>
              )
            })}
            <datalist id="term-languages">
              {languages.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
            <div className="study-row actions">
              <b>参考资料</b>
              <span className="grow" />
              <button
                className="secondary"
                disabled={project.documents.length >= 16}
                onClick={() => addDoc({ id: uuid(), text: '', title: '新资料', included: true })}
              >
                <Plus /> 粘贴文字
              </button>
              <button
                className="secondary"
                disabled={project.documents.length >= 16}
                onClick={async () => {
                  try {
                    const d = await call('importDoc')
                    if (d) addDoc(d)
                  } catch (e) {
                    showError(message(errorCode(e)))
                  }
                }}
              >
                <FilePlus2 /> 加入文件
              </button>
            </div>
            <small>
              最多 16
              份纯文字。在本机检索，提问时只附匹配片段。修改项目后会开启新对话。切换项目会切换字幕，内存只保留最近三个离开的项目，请及时导出。
            </small>
            {project.documents.map((d) => (
              <div key={d.id} className="study-doc">
                <div className="study-row">
                  <input
                    type="checkbox"
                    aria-label="允许引用"
                    checked={d.included}
                    onChange={(e) => changeDoc({ included: e.target.checked }, d.id)}
                  />
                  <button
                    className="textAction"
                    onClick={() => inspect(preview === d.id ? undefined : d.id)}
                  >
                    <FileText />
                    {d.title || '未命名'}
                  </button>
                  <span className="grow" />
                  <small>{d.text.length} 字</small>
                  <IconButton
                    label="移除资料"
                    onClick={() =>
                      update({ documents: project.documents.filter((doc) => doc.id !== d.id) })
                    }
                  >
                    <Trash2 />
                  </IconButton>
                </div>
                {preview === d.id && (
                  <>
                    <input
                      maxLength={120}
                      value={d.title}
                      aria-label="资料名称"
                      onChange={(e) => changeDoc({ title: e.target.value }, d.id)}
                    />
                    <textarea
                      rows={5}
                      maxLength={100000}
                      value={d.text}
                      aria-label="资料内容"
                      onChange={(e) => changeDoc({ text: e.target.value }, d.id)}
                    />
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="study-row actions sticky-actions">
            {selected && !dirty && (
              <button className="textAction danger" onClick={() => erase(!remove)}>
                {remove ? '取消' : '移除项目'}
              </button>
            )}
            {remove && !dirty ? (
              <>
                <small>会同时删除该项目的复习卡和对话。</small>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => request({ remove: project.id })}
                >
                  确认删除项目
                </button>
              </>
            ) : (
              <>
                <span className="grow" />
                {dirty && (
                  <button
                    className="secondary"
                    onClick={() => {
                      touch(false)
                      edit(selected)
                      showError('')
                    }}
                  >
                    取消修改
                  </button>
                )}
                <button
                  className="primary"
                  disabled={
                    !dirty ||
                    busy ||
                    !project.name.trim() ||
                    project.terms.some((t) => !t.from.trim() || !t.to.trim() || !t.target.trim()) ||
                    project.documents.some((d) => !d.title.trim() || !d.text.trim())
                  }
                  onClick={() => request({ update: project })}
                >
                  保存并使用
                </button>
              </>
            )}
          </div>
        </>
      )}
    </>
  )
}
export function SourceOverview({
  project,
  question,
  text,
  target,
  files
}: {
  project: Project
  question: string
  text: string
  target: string
  files: boolean
}) {
  const preview = useMemo(
    () => makeContext(project, question, text, target, files),
    [project, question, text, target, files]
  )
  if (!preview) return null
  return (
    <details className="source-overview">
      <summary>
        {project.name} · {preview.references?.length || 0} 处原文 · {preview.terms?.length || 0} 个译名{' '}
        {preview.rules ? '· 含回答要求' : ''}
      </summary>
      {preview.rules && <p>{preview.rules}</p>}
      {preview.terms?.map((t) => (
        <p key={t.from}>
          {t.from} → {t.to}
        </p>
      ))}
      {preview.references?.map((item, i) => (
        <div key={i}>
          <b>
            [{i + 1}] {item.title}
          </b>
          <blockquote>{item.passage}</blockquote>
        </div>
      ))}
      {preview.hasLibrary && !preview.references?.length && <small>当前项目未匹配到原文。</small>}
    </details>
  )
}
