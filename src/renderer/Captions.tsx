import { originals } from '../shared/evidence'
import { CheckLine, ListeningBar } from './Listening'
import { PencilLine } from 'lucide-react'
import { CaptionOptions } from './CaptionOptions'
import type { CaptionEngine } from '../shared/caption'
import type { Preferences } from '../shared/types'
import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Captions,
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  Monitor,
  PanelRightClose,
  PictureInPicture2,
  Play,
  Search,
  Square,
  TextQuote,
  X
} from 'lucide-react'
import { labels, MAX_SOURCE, type Action, type Cue, type Source } from '../shared/types'
import { errorCode, message } from '../shared/errors'
import type { AudioInfo, Setup } from '../shared/events'
import { exportCues, stamp } from '../shared/time'
import words from '../shared/zh.json'
import { Toggle, IconButton } from './ui'

interface Props {
  change: (patch: Partial<Preferences>) => void
  translating: { target: string; waiting: number }
  setup: Setup
  audio: AudioInfo
  cues: Cue[]
  scope: string
  float: boolean
  close: () => void
  note: (s: string) => void
  onUse: (source: Source, action: Action, skill?: string) => void
  verify: (run: () => void) => void
}

const api = window.span
export function CaptionsPanel({
  change,
  setup,
  translating,
  audio,
  cues,
  scope,
  float,
  close,
  note,
  onUse,
  verify
}: Props) {
  const [editing, correct] = useState<number>()
  const mask = audio.practice?.on ? audio.practice.mask : 'show'
  const [recipe, pickRecipe] = useState('')
  const [selection, select] = useState<number[]>([])
  const [search, find] = useState('')
  const [format, setFormat] = useState<'srt' | 'txt' | 'vtt'>('srt')
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const loading = audio.status === 'loading',
    active = audio.status !== 'idle'
  const mode = setup.settings.captionEngine,
    packs = setup.packStatus
  const local = mode !== 'model',
    needPack = local && !packs.installed.includes(mode)
  const installing = setup.progress !== undefined
  const caught = (e: unknown) => note(message(errorCode(e)))
  const selected = selection.length ? cues.filter((_, i) => selection.includes(i)) : cues
  const asText = exportCues(selected, 'txt')
  const ready = setup.installed && !installing
  const length = cues.length
  useEffect(() => {
    const box = list.current
    if (box && !search && follow.current) box.scrollTop = box.scrollHeight
  }, [length, audio.partial, search, cues.at(-1)?.translation])
  function start() {
    const run = () => {
      select([])
      find('')
      follow.current = true
      void api.call('capture', 'start').catch(caught)
    }
    if (length) verify(run)
    else run()
  }
  function attach(action: Action) {
    const evidence = originals(selected)
    if (!evidence) return
    if (evidence.length > MAX_SOURCE) return note('字幕超过单次处理长度，请选中需要的段落。')
    onUse({ kind: 'captions', text: evidence }, action, recipe || undefined)
    select([])
  }
  const subset = cues
    .map((c, i) => ({ ...c, i }))
    .filter(
      (c) =>
        !search || (c.text + ' ' + (c.translation || '')).toLowerCase().includes(search.toLowerCase())
    )
  return (
    <aside className="captionsPanel">
      <header>
        <Captions />
        <b>视频字幕</b>
        <div className="grow" />
        <CaptionOptions
          style={setup.settings.captionStyle}
          hotkey={setup.captionKey}
          floating={float}
          note={note}
        />
        {audio.status === 'listening' && (
          <IconButton
            label={float ? '隐藏字幕浮窗' : '显示字幕浮窗'}
            className={float ? 'active' : ''}
            onClick={() => api.call('float', !float)}
          >
            <PictureInPicture2 />
          </IconButton>
        )}
        <IconButton label="收起字幕" onClick={close}>
          <PanelRightClose />
        </IconButton>
      </header>
      {ready ? (
        <div className="captureControl">
          <div className="audioMeter">
            {[0.3, 0.7, 0.5, 1, 0.58, 0.8, 0.32].map((h, i) => (
              <i key={i} style={{ height: Math.round(3 + h * (active ? audio.level * 20 + 3 : 12)) }} />
            ))}
          </div>
          <span>
            {loading
              ? '加载模型…'
              : audio.status === 'finishing'
                ? '整理字幕…'
                : active
                  ? '转写中'
                  : length
                    ? '已停止'
                    : '系统声音'}
          </span>
          {active ? (
            <button
              className="small stop"
              disabled={audio.status === 'finishing'}
              onClick={() => api.call('capture', 'stop').catch(caught)}
            >
              <Square />
              {words.stop}
            </button>
          ) : (
            <button className="small primary" onClick={start}>
              <Play />
              开始转写
            </button>
          )}
        </div>
      ) : null}
      {ready && (
        <div className="translateControl">
          <div className="translationLine">
            <b>实时传译</b>
            <div className="packSelect">
              <select
                aria-label="字幕翻译方式"
                value={mode}
                disabled={!!translating.target || !!packs.downloading}
                onChange={(e) => change({ captionEngine: e.target.value as CaptionEngine })}
              >
                <option value="model">
                  {labels[setup.settings.engine]} → {setup.settings.target}
                </option>
                <option value="en-zh-Hans">本机 · 英语 → 简体中文</option>
                <option value="en-zh-Hant">本机 · 英语 → 繁體中文</option>
              </select>
              <ChevronDown />
            </div>
            <Toggle
              label="实时传译"
              disabled={
                !(audio.status === 'listening' || translating.target) || !!packs.downloading || needPack
              }
              on={!!translating.target}
              change={(v) => {
                void api.call('interpret', v).catch(caught)
              }}
            />
          </div>
          {packs.downloading ? (
            <button className="packDownload" onClick={() => api.call('getPack', 'stop').catch(caught)}>
              <Loader2 className="spin" />
              正在下载 {packs.percent}%<span>取消</span>
            </button>
          ) : needPack ? (
            <button className="packDownload" onClick={() => api.call('getPack', mode).catch(caught)}>
              <Download />
              下载英语翻译包 · {mode === 'en-zh-Hans' ? '52' : '49'} MB
            </button>
          ) : (
            <small>
              {translating.target
                ? (translating.waiting ? '正在翻译 · ' + translating.waiting + ' 组' : '正在传译') +
                  ' · ' +
                  (local ? '仅在本机处理' : '发送至 ' + labels[setup.settings.engine])
                : local
                  ? '在本机翻译英文字幕，不发送给其他模型。'
                  : (active ? '开启后' : '开始转写并开启后') +
                    '逐句发送给 ' +
                    labels[setup.settings.engine] +
                    '，可能消耗额度。'}
            </small>
          )}
        </div>
      )}
      <ListeningBar
        audio={audio}
        index={selection.at(-1) ?? length - 1}
        mac={setup.system === 'darwin'}
        note={note}
      />
      {audio.error && <div className="error">{message(audio.error)}</div>}
      {length > 0 ? (
        <div className="transcriptSearch">
          <Search />
          <input placeholder="查找字幕" value={search} onChange={(e) => find(e.target.value)} />
          {search ? (
            <IconButton label="清空" onClick={() => find('')}>
              <X />
            </IconButton>
          ) : (
            <span>{length} 句</span>
          )}
        </div>
      ) : null}
      {ready && (length > 0 || audio.partial) ? (
        <div
          className="cues"
          ref={list}
          onScroll={(e) => {
            const b = e.currentTarget
            follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 52
          }}
        >
          {subset.map((c) => (
            <div className="cue-row" key={c.i}>
              <button
                className={selection.includes(c.i) ? 'cue picked' : 'cue'}
                key={c.i}
                aria-pressed={selection.includes(c.i)}
                onClick={() => {
                  select((prev) => (prev.includes(c.i) ? prev.filter((v) => v !== c.i) : [...prev, c.i]))
                }}
              >
                <time>{stamp(c.start)}</time>
                <span>
                  {mask === 'hidden' ? '···' : c.text}
                  {mask === 'show' && c.translation && <strong>{c.translation}</strong>}
                </span>
                {selection.includes(c.i) && <Check />}
              </button>
              {!!audio.session && (
                <IconButton label={'校对 ' + stamp(c.start)} onClick={() => correct(c.i)}>
                  {c.corrected ? <Check /> : <PencilLine />}
                </IconButton>
              )}
            </div>
          ))}
          {!subset.length && search && <p>没有匹配的字幕</p>}
          {mask !== 'hidden' && !!audio.partial && !search && (
            <div className="partial">{audio.partial}</div>
          )}
        </div>
      ) : (
        <div className="captionIntro">
          <span className="art sound">
            <AudioLines />
          </span>
          <h3>
            {installing
              ? '准备本地模型'
              : !ready
                ? '在这台电脑上转写'
                : loading
                  ? '准备转写…'
                  : active
                    ? '等待播放声音'
                    : '边看边读'}
          </h3>
          <p>{!ready ? words.download : active ? '播放一段带有对白的视频。' : words.audioEmpty}</p>
          {!ready && (
            <div className="download">
              {installing ? (
                <>
                  <progress max={100} value={setup.progress} />
                  <button className="secondary" onClick={() => api.call('download', 'stop')}>
                    取消下载 · {setup.progress}%
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="primary"
                    onClick={() => api.call('download', 'online').catch(caught)}
                  >
                    <Download />
                    下载语音模型
                  </button>
                  <button
                    className="secondary"
                    onClick={() => api.call('download', 'choose').catch(caught)}
                  >
                    <FolderOpen />
                    导入本地模型
                  </button>
                  <small>SenseVoice · 中 / 英 / 日 / 韩 / 粤</small>
                  <div className="links">
                    <button onClick={() => api.call('link', 'model')}>模型来源</button>
                    <button onClick={() => api.call('link', 'terms')}>使用许可</button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {length > 0 ? (
        <footer className="cueTasks">
          <div className="cueStats">
            {selection.length ? (
              <button onClick={() => select([])}>
                已选 {selection.length} 句 <X />
              </button>
            ) : (
              <span>点选字幕可多选</span>
            )}
            <div className="grow" />
            <select
              value={format}
              aria-label="导出格式"
              onChange={(e) => setFormat(e.target.value as typeof format)}
            >
              <option value="srt">SRT</option>
              <option value="vtt">VTT</option>
              <option value="txt">TXT</option>
            </select>
            <button
              onClick={() =>
                api
                  .call('export', format)
                  .then((saved) => {
                    if (saved) note('字幕已导出')
                  })
                  .catch(caught)
              }
            >
              <Download />
              导出全部
            </button>
          </div>
          {setup.skills.length > 0 && (
            <select
              className="recipe"
              aria-label="字幕 Skill"
              value={recipe}
              onChange={(e) => pickRecipe(e.target.value)}
            >
              <option value="">选择字幕操作</option>
              {setup.skills.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
          <div className="cueActions">
            {recipe ? (
              <button className="primary" onClick={() => attach('ask')}>
                用 Skill 处理{selection.length ? '所选' : '全部'}字幕
              </button>
            ) : (
              <>
                <button className="secondary" onClick={() => attach('ask')}>
                  <TextQuote />
                  带入提问
                </button>
                <button className="primary" onClick={() => attach('summary')}>
                  {selection.length ? '总结所选' : '总结全部'}
                </button>
              </>
            )}
          </div>
          <small>
            发送至{' '}
            {setup.settings.engine === 'api'
              ? setup.settings.models.api
              : {
                  'codex-app': 'Codex App',
                  'codex-cli': 'Codex CLI',
                  claude: 'Claude Code',
                  agy: 'Antigravity'
                }[setup.settings.engine]}
          </small>
        </footer>
      ) : (
        <footer className="audioPrivacy">
          <Monitor />
          {words.audioPrivacy}
        </footer>
      )}
      {editing !== undefined && cues[editing] && audio.session && (
        <CheckLine
          session={audio.session}
          index={editing}
          scope={scope}
          cue={cues[editing]}
          close={() => correct(undefined)}
        />
      )}
    </aside>
  )
}
