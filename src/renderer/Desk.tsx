import { AnswerBody, AnswerSpeaker, useReplyMedia } from './Answer'
import { Evidence } from './Evidence'
import { routingFor, tierNames } from '../shared/routing'
import { playClip, stopPlayback } from './audio-playback'
import { SkillWorkshop } from './SkillWorkshop'
import { Study, SourceOverview, type StudyEntry } from './Study'
import { activeProject, blankBook, scope, type Notebook } from '../shared/notebook'
import { BookOpen } from 'lucide-react'
import { ScreenDialog } from './Screen'
import { ScanText } from 'lucide-react'
import { SkillDialog } from './Skills'
import type { Skill } from '../shared/skills'
import { Sparkles, WandSparkles } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowUp,
  AudioLines,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardCopy,
  Columns2,
  CornerDownLeft,
  Ellipsis,
  Expand,
  FileText,
  Gauge,
  Info,
  Keyboard,
  Menu,
  MessageCircle,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Power,
  Quote,
  RotateCw,
  Search,
  Settings2,
  Square,
  SquarePen,
  TextCursorInput,
  Trash2,
  X,
  Zap
} from 'lucide-react'
import type { AudioInfo, Setup } from '../shared/events'
import {
  actionTitles,
  labels,
  MAX_HISTORY,
  MAX_INSTRUCTION,
  MAX_SOURCE,
  type Action,
  type BackendStatus,
  type Cue,
  type Engine,
  type Preferences,
  type Source,
  type Thread,
  type Turn
} from '../shared/types'
import words from '../shared/zh.json'
import { errorCode, message } from '../shared/errors'
import { actionIcon, CopyButton, engineIcon, IconButton, useBridge } from './ui'
import { CaptionsPanel } from './Captions'
import { EngineMenu, Settings, type SettingsPage } from './Settings'
import { iconUrl, palette, refreshIcon } from './theme'

type Draft = { text: string; source?: Source; action: Action; skill?: string }
const blank = (): Draft => ({ text: '', action: 'ask' })
const thread = (scopeKey = ''): Thread => ({
  scope: scopeKey,
  id: crypto.randomUUID(),
  title: words.newThread,
  turns: [],
  updated: Date.now()
})
const audioIdle: AudioInfo = { status: 'idle', level: 0, partial: '', count: 0 }
const clip = (s: string, n = 40) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}
const call = window.span.call

export function Desk() {
  const media = useReplyMedia()
  const [setup, setSetup] = useState<Setup>()
  const [failure, setFailure] = useState('')
  const [runtimes, setRuntimes] = useState<BackendStatus[]>([])
  const [scanning, setScanning] = useState(false)
  const [threads, update] = useState<Thread[]>([])
  const [current, activate] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState('')
  const [left, sidebar] = useState(true)
  const [filter, search] = useState('')
  const [video, panel] = useState(false)
  const [settings, config] = useState<SettingsPage>()
  const [screenMode, screenSetup] = useState(false)
  const [painting, painted] = useState(false)
  const [book, assign] = useState<Notebook>(blankBook)
  const [study, learn] = useState<StudyEntry>()
  const project = activeProject(book)
  const scopeKey = scope(project)
  const [studio, openStudio] = useState<string>()
  const [workshop, composeSkill] = useState<Turn[]>()
  const [writing, lockStudio] = useState(false)
  const [menu, toggleMenu] = useState(false)
  const [confirm, setConfirm] = useState<{ label: string; description: string; run: () => void }>()
  const [translating, interpret] = useState({ target: '', waiting: 0 })
  const [audio, setAudio] = useState<AudioInfo>(audioIdle)
  const [float, setFloat] = useState(false)
  const [cues, setCues] = useState<Cue[]>([])
  const [toast, notify] = useState('')
  const toastTimer = useRef<number>(0)
  const edit = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const active = threads.find((t) => t.id === current)
  const draft = drafts[current] || blank()
  const prefs = setup?.settings
  const working = active?.turns.some((q) => q.id === busy)
  const voiceOn = audio.status !== 'idle'
  const skill = setup?.skills.find((s) => s.name === draft.skill)
  const slash = draft.text.startsWith('/') && !draft.text.includes(' ') && !draft.skill
  const matches = slash
    ? setup?.skills
        .filter((s) => (s.name + ' ' + s.title).toLowerCase().includes(draft.text.slice(1).toLowerCase()))
        .slice(0, 5)
    : undefined
  const prevEngine = active?.turns.at(-1)?.engine

  function note(s: string) {
    notify(s)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => notify(''), 4600)
  }
  async function scan() {
    setScanning(true)
    try {
      setRuntimes(await call('scan'))
    } catch (e) {
      note(message(errorCode(e)))
    } finally {
      setScanning(false)
    }
  }
  useEffect(() => {
    void Promise.all([
      call('init'),
      call('notebook').catch(() => {
        note(message('NOTEBOOK'))
        return blankBook()
      })
    ])
      .then(([value, notebook]) => {
        assign(notebook)
        const start = thread(scope(activeProject(notebook)))
        setSetup(value)
        update([start, ...value.history])
        activate(start.id)
        if (value.historyError) note(message(value.historyError))
        setCues(value.cues || [])
        setAudio(value.audio || audioIdle)
        setFloat(value.floating)
        if (value.interpreting) interpret(value.interpreting)
        void scan()
      })
      .catch((e) => setFailure(message(errorCode(e))))
    return () => {
      clearTimeout(toastTimer.current)
    }
  }, [])
  // Keep in-flight text out of the on-disk snapshot.
  useEffect(() => {
    if (!prefs?.saveHistory || setup?.historyError === 'HISTORY') return
    const save = () => {
      const archive = threads
        .map((t) => ({ ...t, turns: t.turns.filter((q) => q.state !== 'streaming').slice(-200) }))
        .filter((t) => t.turns.length)
        .slice(0, 50)
      void call('remember', archive).catch(() => note(message('HISTORY')))
    }
    if (busy) return
    save()
  }, [threads, prefs?.saveHistory, busy])
  const mark = iconUrl(prefs?.accent)
  useEffect(() => {
    if (prefs) palette(prefs)
  }, [prefs?.theme, prefs?.accent])
  useEffect(() => {
    if (prefs) void refreshIcon(mark).catch(() => {})
  }, [mark, !!prefs])
  useEffect(() => {
    if (log.current && stick.current) log.current.scrollTop = log.current.scrollHeight
  }, [active?.turns, video])
  useEffect(() => {
    const el = edit.current
    if (el) {
      el.style.height = '0'
      el.style.height = Math.min(164, Math.max(40, el.scrollHeight)) + 'px'
    }
  }, [draft.text, current, video, settings])
  function focus() {
    requestAnimationFrame(() => edit.current?.focus())
  }
  function useSkill(s: Skill) {
    openStudio(undefined)
    const text = slash ? '' : draft.text
    revise({ text, skill: s.name, action: 'ask' })
    focus()
  }
  function revise(part: Partial<Draft>) {
    setDrafts((old) => ({ ...old, [current]: { ...draft, ...part } }))
  }
  function openThread(id: string) {
    stick.current = true
    activate(id)
    toggleMenu(false)
    focus()
  }
  function fresh(seed?: Draft) {
    const t = thread(scopeKey)
    update((prev) => [
      t,
      ...prev.filter((c) => c.turns.length || drafts[c.id]?.text || drafts[c.id]?.source)
    ])
    if (seed) setDrafts((prev) => ({ ...prev, [t.id]: seed }))
    openThread(t.id)
    return t
  }
  function projectChanged(n: Notebook, removed?: string) {
    const next = thread(scope(activeProject(n)))
    assign(n)
    update((prev) => [
      next,
      ...prev.filter((t) => t.turns.length && (!removed || t.scope?.split('.')[0] !== removed))
    ])
    openThread(next.id)
  }
  async function save(settings: Preferences, key?: string) {
    const next = await call('save', { settings, key })
    setSetup((prev) => (prev ? { ...prev, ...next } : prev))
    if (settings.autoSelection && !next.selectionReady) note(message('SELECTION_PERMISSION'))
    return next
  }
  function launchPrefs(page: SettingsPage) {
    toggleMenu(false)
    config(page)
  }
  function change(patch: Partial<Preferences>) {
    if (prefs) void save({ ...prefs, ...patch }).catch((e) => note(message(errorCode(e))))
  }
  function patchTurn(id: string, apply: (q: Turn) => Turn) {
    update((prev) =>
      prev.map((t) =>
        t.turns.some((q) => q.id === id)
          ? { ...t, turns: t.turns.map((q) => (q.id === id ? apply(q) : q)) }
          : t
      )
    )
  }
  function finish(id: string, error?: string) {
    patchTurn(id, (q) => ({
      ...q,
      state: error === 'ABORT' ? 'stopped' : error ? 'failed' : 'done',
      error
    }))
    setBusy((q) => (q === id ? '' : q))
  }
  function submit(t = active, d = draft, skipPrevious = false) {
    if (!t || !prefs || busy) return
    if ((t.scope || '') !== scopeKey) {
      if (skipPrevious) return note('这是旧资料下的回答。请在新对话中提问。')
      const next = fresh()
      submit(next, d)
      return
    }
    const instruction = d.text.trim()
    if (!instruction && !d.source && !d.skill) return
    const recipe = setup?.skills.find((s) => s.name === d.skill)
    if (d.skill && !recipe) return note(message('INVALID_SKILL'))
    if (instruction.length > MAX_INSTRUCTION || (d.source?.text.length || 0) > MAX_SOURCE)
      return note(message('LIMIT'))
    if (t.turns.length >= 200) return note('这段对话已满，请新建对话。')
    const id = crypto.randomUUID()
    const title = clip(instruction || d.source?.text || recipe?.title || actionTitles[d.action])
    const question = recipe
      ? recipe.title + (instruction ? ' · ' + instruction : '')
      : d.action === 'ask'
        ? instruction || '解释选文'
        : actionTitles[d.action] +
          (d.action === 'translate' ? '为' + prefs.target : '') +
          (instruction ? ' · ' + instruction : '')
    const turn: Turn = {
      id,
      skill: d.skill,
      question,
      source: d.source,
      action: d.action,
      instruction,
      answer: '',
      engine: prefs.engine,
      model: routingFor(prefs, prefs.engine).enabled ? '' : prefs.models[prefs.engine],
      state: 'streaming',
      created: Date.now()
    }
    const prior = skipPrevious ? t.turns.slice(0, -1) : t.turns
    const history = prior
      .filter((q) => q.state === 'done')
      .slice(-MAX_HISTORY)
      .map((q) => ({ question: q.question, answer: q.answer, source: q.source }))
    update((prev) => [
      {
        ...t,
        title: t.turns.length ? t.title : title,
        updated: turn.created,
        turns: [...t.turns, turn]
      },
      ...prev.filter((x) => (x.id !== t.id && x.turns.length > 0) || (x.id !== t.id && !!drafts[x.id]))
    ])
    setDrafts((prev) => ({ ...prev, [t.id]: blank() }))
    setBusy(id)
    toggleMenu(false)
    stick.current = true
    void call('start', {
      id,
      scope: scopeKey,
      refresh: skipPrevious,
      task: { action: d.action, instruction, source: d.source, history, skill: d.skill }
    }).catch((e) => finish(id, errorCode(e)))
  }
  function fromText(source: Source, action: Action, skill?: string) {
    config(undefined)
    toggleMenu(false)
    const d = { source, action, skill, text: '' }
    const t = fresh(d)
    if ((action !== 'ask' || skill) && !busy) submit(t, d)
    else if (busy) note('选文已放入新对话，上一条回答完成后即可发送。')
  }
  function showVideo(on: boolean) {
    if (on && window.innerWidth < 1110) sidebar(false)
    panel(on)
    toggleMenu(false)
  }
  useBridge((e) => {
    media.receive(e)
    switch (e.type) {
      case 'notebookChanged':
        void call('notebook')
          .then(assign)
          .catch(() => note(message('NOTEBOOK')))
        break
      case 'painting':
        painted(e.active)
        break
      case 'picked':
        fromText({ kind: 'selection', text: e.text }, e.action, e.skill)
        break
      case 'skills':
        setSetup((prev) => (prev ? { ...prev, skills: e.skills } : prev))
        break
      case 'handoff':
        update((prev) => [e.thread, ...prev.filter((t) => t.id !== e.thread.id && t.turns.length)])
        openThread(e.thread.id)
        break
      case 'modelUsed':
        patchTurn(e.id, (q) => ({ ...q, model: e.model, tier: e.tier, reused: e.reused }))
        break
      case 'delta':
        patchTurn(e.id, (q) => ({ ...q, answer: q.answer + e.text }))
        break
      case 'finish':
        finish(e.id, e.error)
        break
      case 'notice':
        note(message(e.code))
        break
      case 'download':
        setSetup((prev) =>
          prev ? { ...prev, installed: e.installed, progress: e.progress ?? undefined } : prev
        )
        if (e.error) note(message(e.error))
        else if (e.progress === null && e.installed) note('语音模型已就绪')
        break
      case 'interpreting':
        interpret({ target: e.target, waiting: e.waiting })
        if (e.error) note(message(e.error))
        break
      case 'projectCues':
        stopPlayback()
        setCues(e.cues)
        setAudio(e.audio || audioIdle)
        setFloat(false)
        break
      case 'replay':
        void playClip(e.clip).catch(() => note(message('REPLAY_OUTPUT')))
        break
      case 'corrected':
        setAudio((old) => (e.index === old.count - 1 ? { ...old, last: e.cue } : old))
        setCues((old) => old.map((v, i) => (i === e.index ? e.cue : v)))
        break
      case 'translated':
        setCues((old) => old.map((cue, i) => (i === e.index ? e.cue : cue)))
        break
      case 'audio':
        if (!e.state.practice?.on || e.state.status !== 'listening') stopPlayback()
        setAudio(e.state)
        if (e.state.status === 'loading') setCues([])
        if (e.cue) setCues((old) => [...old, e.cue!])
        if (e.state.error) note(message(e.state.error))
        break
      case 'open':
        if (e.page === 'screen') {
          if (!writing) {
            config(undefined)
            openStudio(undefined)
            screenSetup(true)
          }
        } else if (e.page === 'settings') launchPrefs('selection')
        else {
          config(undefined)
          showVideo(e.page === 'captions')
        }
        break
      case 'float':
        setFloat(e.enabled)
        setSetup((prev) => (prev ? { ...prev, captionKey: e.captionKey, floating: e.enabled } : prev))
        break
      case 'packs':
        setSetup((prev) => (prev ? { ...prev, packStatus: e.status } : prev))
        if (e.error) note(message(e.error))
        break
      case 'captionStyle':
        setSetup((prev) =>
          prev ? { ...prev, settings: { ...prev.settings, captionStyle: e.style } } : prev
        )
        break
    }
  })
  useEffect(() => {
    function key(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        if (workshop) {
          if (!writing) composeSkill(undefined)
        } else if (study) learn(undefined)
        else if (screenMode) screenSetup(false)
        else if (studio !== undefined) {
          if (!writing) openStudio(undefined)
        } else if (confirm) setConfirm(undefined)
        else if (menu) toggleMenu(false)
        else if (settings) config(undefined)
        else if (video) panel(false)
        return
      }
      if (
        (!e.ctrlKey && !e.metaKey) ||
        e.isComposing ||
        settings ||
        study ||
        workshop ||
        confirm ||
        studio !== undefined ||
        screenMode
      )
        return
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault()
        fresh()
      }
      if (e.key === ',') {
        e.preventDefault()
        launchPrefs('models')
      }
      if (e.key.toLowerCase() === 'b') {
        e.preventDefault()
        sidebar(!left)
      }
      if (e.key.toLowerCase() === 'j') {
        e.preventDefault()
        showVideo(!video)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function onEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (matches?.length && (e.key === 'Tab' || e.key === 'Enter') && !e.nativeEvent.isComposing) {
      e.preventDefault()
      useSkill(matches[0])
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault()
      if (!busy) submit()
    }
  }
  if (!setup || !prefs)
    return (
      <main className="loading">
        <img src={mark} />
        {failure || 'LingoSpan'}
      </main>
    )
  const EngineIcon = engineIcon[prefs.engine]
  const codex = prefs.engine.startsWith('codex')
  const machine = setup.system === 'darwin'
  const selected = setup.selectionReady
  const history = threads.filter(
    (t) =>
      (t.scope || '').split('.')[0] === book.current &&
      t.turns.length &&
      t.title.toLowerCase().includes(filter.toLowerCase())
  )
  const switchLeft = () => {
    if (!left && video && window.innerWidth < 1110) panel(false)
    sidebar(!left)
  }
  const openShortcuts = () => launchPrefs('selection')
  const choice = actionIcon[draft.action]
  const ActionIcon = choice
  return (
    <div
      className={'app' + (machine ? ' mac' : '') + (left ? ' leftOn' : '') + (video ? ' videoOn' : '')}
    >
      {left && (
        <aside className="sidebar">
          <header className="brand">
            <img src={mark} />
            LingoSpan
            <IconButton label="收起侧栏" onClick={switchLeft}>
              <PanelLeftClose />
            </IconButton>
          </header>
          <div className="nav">
            <button className="new" onClick={() => fresh()}>
              <SquarePen />
              {words.newThread}
              <kbd>{machine ? '⌘ N' : 'Ctrl N'}</kbd>
            </button>
            <button className={video ? 'navSelected' : ''} onClick={() => showVideo(!video)}>
              <Captions />
              {words.captionsTitle}
              {voiceOn ? <i className="liveDot" /> : <kbd>{machine ? '⌘ J' : 'Ctrl J'}</kbd>}
            </button>
            <button
              className={painting ? 'navSelected' : ''}
              onClick={() => (painting ? call('translateScreen', null) : screenSetup(true))}
            >
              <ScanText />
              {painting ? '关闭全屏翻译' : '全屏翻译'}
              <kbd>{setup.screenKey ? (machine ? '⌘ ⇧ Y' : 'Ctrl ⇧ Y') : ''}</kbd>
            </button>
            <button className="skillNav" onClick={() => learn({ tab: 'words' })}>
              <BookOpen /> 学习与资料<span>{clip(project?.name || '查词 · 复习', 9)}</span>
            </button>
            <button className="skillNav" onClick={() => openStudio('')}>
              <Sparkles />
              我的 Skill<span>{setup.skills.length || '创建'}</span>
            </button>
            <button onClick={openShortcuts}>
              <TextCursorInput />
              {words.selectionTitle}
              <span className={selected ? 'on' : ''}>{selected ? '已开启' : '未开启'}</span>
            </button>
          </div>
          <div className="search">
            <Search />
            <input
              placeholder={words.searchHistory}
              aria-label={words.searchHistory}
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            {filter && (
              <IconButton label="清空搜索" onClick={() => search('')}>
                <X />
              </IconButton>
            )}
          </div>
          <div className="history">
            <h4>{prefs.saveHistory ? '最近对话' : '本次会话'}</h4>
            {history.map((t) => (
              <div className={'historyItem' + (current === t.id ? ' active' : '')} key={t.id}>
                <button onClick={() => openThread(t.id)}>
                  {t.turns.some((q) => q.state === 'streaming') ? (
                    <i className="liveDot" />
                  ) : (
                    <MessageCircle />
                  )}
                  <span>{t.title}</span>
                </button>
                <IconButton
                  label="删除对话"
                  disabled={t.turns.some((q) => q.state === 'streaming')}
                  onClick={() =>
                    setConfirm({
                      label: '删除对话',
                      description: '将删除「' + clip(t.title, 25) + '」和其中的所有消息。',
                      run: () => {
                        update((prev) => prev.filter((x) => x.id !== t.id))
                        setDrafts((prev) => {
                          const next = { ...prev }
                          delete next[t.id]
                          return next
                        })
                        if (current === t.id) fresh()
                      }
                    })
                  }
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))}
            {history.length === 0 && <p>{filter ? '没有找到匹配的对话' : '还没有对话'}</p>}
          </div>
          <div className="sidebarEnd">
            <button className="localNote" onClick={() => launchPrefs('privacy')}>
              <span className="lockDot" />
              {prefs.saveHistory ? '历史已在本机加密保存' : '退出后不保存对话'}
              <ChevronRight />
            </button>
            <div className="footBrand">
              <span>工作台</span>
              <span>v{setup.appVersion}</span>
            </div>
          </div>
        </aside>
      )}
      <main className="main">
        <header className="top">
          {!left && (
            <IconButton label="展开侧栏" onClick={switchLeft}>
              <PanelLeft />
            </IconButton>
          )}
          <strong>{active?.title || words.newThread}</strong>
          <div className="topTools">
            {(!left || voiceOn) && (
              <button
                className={voiceOn ? 'recording' : ''}
                aria-label="视频字幕"
                onClick={() => showVideo(!video)}
              >
                {voiceOn ? (
                  <>
                    <i className="liveDot" />
                    转写中
                  </>
                ) : (
                  <Captions />
                )}
              </button>
            )}
            <IconButton label="外观与主色" onClick={() => launchPrefs('appearance')}>
              <span className="accentSample" />
            </IconButton>
            <IconButton label="快捷键与划词" onClick={openShortcuts}>
              <Keyboard />
            </IconButton>
            <IconButton label="设置" onClick={() => launchPrefs('models')}>
              <Settings2 />
            </IconButton>
            {!machine && (
              <div className="systemButtons">
                <IconButton label="最小化" onClick={() => call('window', 'minimize')}>
                  <Minus />
                </IconButton>
                <IconButton label="最大化或还原" onClick={() => call('window', 'zoom')}>
                  <Square />
                </IconButton>
                <IconButton label="隐藏到托盘" onClick={() => call('window', 'close')}>
                  <X />
                </IconButton>
              </div>
            )}
          </div>
        </header>
        <div className="columns">
          <section className="chat">
            <div
              className="log"
              ref={log}
              onScroll={(e) => {
                const el = e.currentTarget
                stick.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80
              }}
            >
              {!active?.turns.length ? (
                <div className="welcome">
                  <div className="heroMark">
                    <img src={mark} />
                  </div>
                  <h1>{words.welcome}</h1>
                  <p>{words.subtitle}</p>
                  <div className="entryGrid">
                    <button
                      onClick={() => (selected ? openShortcuts() : change({ autoSelection: true }))}
                    >
                      <span className="art highlight">
                        <TextCursorInput />
                      </span>
                      <div>
                        <b>{selected ? '划词浮条已开启' : '开启划词浮条'}</b>
                        <small>
                          {selected ? '在其他应用选中文字，松开鼠标即可。' : words.selectionGuide}
                        </small>
                      </div>
                      <ChevronRight />
                    </button>
                    <button onClick={() => showVideo(true)}>
                      <span className="art sound">
                        <AudioLines />
                      </span>
                      <div>
                        <b>{words.captionsTitle}</b>
                        <small>{voiceOn ? '查看实时转写，选一句继续问。' : words.captionsGuide}</small>
                      </div>
                      <ChevronRight />
                    </button>
                    <button
                      onClick={() => (painting ? call('translateScreen', null) : screenSetup(true))}
                    >
                      <span className="art">
                        <ScanText />
                      </span>
                      <div>
                        <b>{painting ? '关闭全屏翻译' : '全屏翻译'}</b>
                        <small>{words.screenGuide}</small>
                      </div>
                      <ChevronRight />
                    </button>
                  </div>
                  <div className="skillLaunch">
                    {setup.skills.slice(0, 2).map((s) => (
                      <button key={s.name} onClick={() => useSkill(s)}>
                        <Sparkles />
                        {s.title}
                      </button>
                    ))}
                    <button onClick={() => openStudio('')}>
                      <WandSparkles />
                      一句话创建 Skill
                    </button>
                  </div>
                </div>
              ) : (
                <div className="thread">
                  {active.turns.map((turn, i) => (
                    <article key={turn.id}>
                      <div className="user">
                        {turn.source && (
                          <details className="source">
                            <summary>
                              <Quote />
                              {clip(turn.source.text, 72)}
                            </summary>
                            <div>{turn.source.text}</div>
                          </details>
                        )}
                        <div>{turn.question}</div>
                      </div>
                      <section className="response">
                        <header>
                          <img src={mark} />
                          {labels[turn.engine]}
                          {turn.reused && <small>上次译文</small>}
                          {turn.tier && turn.tier !== 'deep' && <small>{tierNames[turn.tier]}</small>}
                          {turn.model && <small>{turn.model}</small>}
                        </header>
                        {turn.answer && <AnswerBody turn={turn} media={media.entries.get(turn.id)} />}
                        {turn.state === 'done' && turn.source?.kind === 'captions' && turn.answer && (
                          <Evidence answer={turn.answer} source={turn.source.text} />
                        )}
                        {turn.state === 'streaming' && (
                          <div className="busyDots" aria-label="正在回答">
                            <i />
                            <i />
                            <i />
                          </div>
                        )}
                        {turn.state === 'stopped' && <p className="stopped">已停止生成</p>}
                        {turn.state === 'failed' && (
                          <div className="error">
                            <CircleAlert />
                            <span>{message(turn.error || 'INTERNAL')}</span>
                            <button onClick={() => launchPrefs('models')}>检查设置</button>
                          </div>
                        )}
                        {turn.state !== 'streaming' && (
                          <footer>
                            {turn.answer && <CopyButton text={turn.answer} />}
                            {turn.answer && turn.state === 'done' && (
                              <AnswerSpeaker turn={turn} media={media.entries.get(turn.id)} />
                            )}
                            {turn.state === 'done' && (
                              <button
                                className="textAction"
                                onClick={() =>
                                  composeSkill(
                                    active.turns
                                      .slice(0, i + 1)
                                      .filter((q) => q.state === 'done')
                                      .slice(-10)
                                  )
                                }
                              >
                                <WandSparkles />
                                做成 Skill
                              </button>
                            )}
                            {i === active.turns.length - 1 && (
                              <button
                                className="textAction"
                                disabled={!!busy}
                                onClick={() =>
                                  submit(
                                    active,
                                    {
                                      text: turn.instruction,
                                      action: turn.action,
                                      source: turn.source,
                                      skill: turn.skill
                                    },
                                    true
                                  )
                                }
                              >
                                <RotateCw />
                                {turn.state === 'done' ? '重新回答' : '重试'}
                              </button>
                            )}
                          </footer>
                        )}
                      </section>
                    </article>
                  ))}
                </div>
              )}
            </div>
            <div className="composerArea">
              {active && (active.scope || '') !== scopeKey && (
                <small>项目资料已更改。下一条提问会开启新对话。</small>
              )}
              {project && (
                <SourceOverview
                  project={project}
                  question={draft.text}
                  text={draft.source?.text || ''}
                  target={prefs.target}
                  files={draft.action === 'ask'}
                />
              )}
              <div className="composer">
                {draft.skill && (
                  <div className="attach skillChip">
                    <Sparkles />
                    <b>{skill?.title || draft.skill}</b>
                    <IconButton label="移除技能" onClick={() => revise({ skill: undefined })}>
                      <X />
                    </IconButton>
                  </div>
                )}
                {draft.source && (
                  <div className="attach">
                    <ActionIcon />
                    <b>
                      {draft.action === 'ask'
                        ? draft.source.kind === 'captions'
                          ? '已选字幕'
                          : '已选文字'
                        : actionTitles[draft.action]}
                    </b>
                    <span>{clip(draft.source.text, 80)}</span>
                    <IconButton
                      label="移除选文"
                      onClick={() => revise({ source: undefined, action: 'ask' })}
                    >
                      <X />
                    </IconButton>
                  </div>
                )}
                <textarea
                  ref={edit}
                  aria-label="输入问题"
                  placeholder={
                    skill
                      ? '输入要交给 Skill 的内容…'
                      : draft.source
                        ? words.contextComposer
                        : active?.turns.length
                          ? '继续提问…'
                          : words.emptyComposer
                  }
                  value={draft.text}
                  maxLength={MAX_INSTRUCTION}
                  rows={1}
                  onKeyDown={onEnter}
                  onChange={(e) => revise({ text: e.target.value })}
                />
                {matches && matches.length > 0 && (
                  <div className="slashMenu">
                    {matches.map((s) => (
                      <button key={s.name} onClick={() => useSkill(s)}>
                        <Sparkles />
                        {s.title}
                        <small>/{s.name}</small>
                      </button>
                    ))}
                  </div>
                )}
                <div className="composerBottom">
                  <button
                    className={'engineButton' + (menu ? ' active' : '')}
                    aria-label={words.switchModel}
                    aria-expanded={menu}
                    onClick={() => toggleMenu(!menu)}
                  >
                    <EngineIcon />
                    <b>{labels[prefs.engine]}</b>
                    {routingFor(prefs, prefs.engine).enabled ? (
                      <span>自动分级</span>
                    ) : (
                      prefs.models[prefs.engine] && <span>{prefs.models[prefs.engine]}</span>
                    )}
                    <ChevronDown />
                  </button>
                  {codex && (
                    <button
                      className={'fast' + (prefs.fast ? ' active' : '')}
                      aria-label="Codex Fast"
                      aria-pressed={prefs.fast}
                      onClick={() => change({ fast: !prefs.fast })}
                    >
                      <Zap />
                      Fast
                    </button>
                  )}
                  <div className="grow" />
                  <IconButton label="创建 Skill" onClick={() => openStudio(draft.text.slice(0, 4000))}>
                    <WandSparkles />
                  </IconButton>
                  <IconButton
                    label={video ? '收起字幕' : '展开字幕'}
                    className={video ? 'active' : ''}
                    onClick={() => showVideo(!video)}
                  >
                    <Captions />
                  </IconButton>
                  {working ? (
                    <IconButton
                      label="停止生成"
                      className="send halt"
                      onClick={() => call('cancel', busy)}
                    >
                      <Square fill="currentColor" />
                    </IconButton>
                  ) : (
                    <IconButton
                      label="发送"
                      className="send"
                      disabled={!!busy || (!draft.source && !draft.text.trim() && !draft.skill)}
                      onClick={() => submit()}
                    >
                      <ArrowUp />
                    </IconButton>
                  )}
                </div>
                {menu && (
                  <EngineMenu
                    setup={setup}
                    runtimes={runtimes}
                    close={() => toggleMenu(false)}
                    choose={(engine, model, automatic) => {
                      if (engine === 'api' && (!prefs.baseURL || !prefs.models.api)) {
                        launchPrefs('api')
                        return
                      }
                      change({
                        engine,
                        routes:
                          model !== undefined || automatic
                            ? {
                                ...prefs.routes,
                                [engine]: { ...routingFor(prefs, engine), enabled: !!automatic }
                              }
                            : prefs.routes,
                        models: { ...prefs.models, [engine]: model ?? prefs.models[engine] }
                      })
                      toggleMenu(false)
                    }}
                    settings={() => launchPrefs('models')}
                  />
                )}
              </div>
              <div className="below">
                {busy && !working ? (
                  <button
                    onClick={() => {
                      const t = threads.find((t) => t.turns.some((q) => q.id === busy))
                      if (t) openThread(t.id)
                    }}
                  >
                    另一对话正在回答，点击查看
                  </button>
                ) : prevEngine && prevEngine !== prefs.engine ? (
                  <span>发送后，将把本对话近期内容交给 {labels[prefs.engine]}</span>
                ) : draft.source ? (
                  <span>
                    将发送给 {labels[prefs.engine]} · {draft.source.text.length} 字
                  </span>
                ) : (
                  <button onClick={openShortcuts}>
                    {setup.shortcut ? '取词快捷键  ' + setup.shortcut : '查看划词设置'}
                  </button>
                )}
                <span>
                  Enter 发送 <CornerDownLeft />
                </span>
              </div>
            </div>
          </section>
          {video && (
            <CaptionsPanel
              key={book.current}
              change={change}
              setup={setup}
              audio={audio}
              cues={cues}
              scope={scopeKey}
              float={float}
              translating={translating}
              close={() => showVideo(false)}
              note={note}
              onUse={fromText}
              verify={(run) =>
                setConfirm({
                  label: '开始新转写',
                  description: '新转写会清空当前字幕。需要保留的话，请先导出。',
                  run
                })
              }
            />
          )}
        </div>
      </main>
      {workshop && (
        <SkillWorkshop
          turns={workshop}
          engine={labels[prefs.engine]}
          close={() => composeSkill(undefined)}
          lock={lockStudio}
          save={(s) => {
            composeSkill(undefined)
            note('已保存「' + s.title + '」，输入 / 即可使用。')
          }}
        />
      )}
      {study && (
        <Study
          book={book}
          entry={study}
          target={prefs.target}
          notify={note}
          close={() => learn(undefined)}
          change={projectChanged}
          ask={(text, question) => {
            learn(undefined)
            const d: Draft = { text: question, action: 'ask', source: { kind: 'selection', text } }
            const t = fresh(d)
            if (!busy && !project) submit(t, d)
          }}
        />
      )}
      {screenMode && (
        <ScreenDialog setup={setup} note={note} save={save} close={() => screenSetup(false)} />
      )}
      {studio !== undefined && (
        <SkillDialog
          setup={setup}
          seed={studio}
          close={() => {
            if (!writing) openStudio(undefined)
          }}
          use={useSkill}
          lock={lockStudio}
          note={note}
        />
      )}
      {settings && (
        <Settings
          setup={setup}
          page={settings}
          setPage={config}
          close={() => {
            config(undefined)
            focus()
          }}
          runtimes={runtimes}
          scanning={scanning}
          scan={scan}
          save={save}
          note={note}
        />
      )}
      {confirm && (
        <div className="backdrop" onMouseDown={() => setConfirm(undefined)}>
          <div className="confirm" role="alertdialog" onMouseDown={(e) => e.stopPropagation()}>
            <h2>{confirm.label}</h2>
            <p>{confirm.description}</p>
            <footer>
              <button className="secondary" onClick={() => setConfirm(undefined)}>
                取消
              </button>
              <button
                className="primary"
                onClick={() => {
                  confirm.run()
                  setConfirm(undefined)
                }}
              >
                {confirm.label}
              </button>
            </footer>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="toast" onClick={() => notify('')}>
          {toast}
        </div>
      )}
    </div>
  )
}
