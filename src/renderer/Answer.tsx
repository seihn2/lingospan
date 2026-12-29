import { useEffect, useMemo, useState } from 'react'
import { Play, Pause, LoaderCircle, Volume2, X, RotateCcw } from 'lucide-react'
import { type Turn, labels } from '../shared/types'
import { type AudioAsset, type ReplyAsset, maxAssetBytes } from '../shared/answer'
import type { EventData } from '../shared/events'
import { message } from '../shared/errors'
import { readingBlocks, spokenAnswer } from '../shared/jyutping'
import { matchesReading } from '../shared/voice'
import { idle, Player, stopReading, type Source } from './answer-player'
import { Markdown } from './ui'
import './answers.css'

// Assets stay out of the persisted thread, subsequent prompts, exported
// skills and clipboard. Retain a bounded working set for this window only.
export function useReplyMedia() {
  const [entries, set] = useState(new Map<string, ReplyAsset[]>())
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stopReading()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      stopReading(true)
    }
  }, [])
  function receive(e: EventData) {
    if (e.type === 'replyMedia') {
      set((old) => {
        const map = new Map(old)
        map.set(e.id, e.media)
        let total = 0
        for (const [key, items] of Array.from(map.entries()).reverse()) {
          total += items.reduce((size, a) => size + a.bytes.byteLength, 0)
          if (total > 2 * maxAssetBytes || (map.size > 24 && key === map.keys().next().value))
            map.delete(key)
        }
        return map
      })
    }
    if (
      e.type === 'stopReading' ||
      e.type === 'clearQuick' ||
      e.type === 'quick' ||
      e.type === 'replay'
    ) {
      const clear = e.type === 'clearQuick' || e.type === 'quick' || (e.type === 'stopReading' && e.clear)
      stopReading(!!clear)
      if (clear) set(new Map())
    }
  }
  return { entries, receive }
}
function time(t: number) {
  const seconds = Math.max(0, Math.round(t))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
// Equal-length clips can occupy the very same boundary in a rich answer.
// Key by the returned asset, never by the pair (offset, byte count).
const linkedAudio = new WeakMap<AudioAsset, string>()
function audioKey(audio: AudioAsset) {
  let key = linkedAudio.get(audio)
  if (!key) {
    key = crypto.randomUUID()
    linkedAudio.set(audio, key)
  }
  return key
}
function source(turn: Turn, text: string, cantonese: boolean, audio?: AudioAsset): Source | undefined {
  if (turn.state !== 'done') return
  const engine = turn.engine === 'codex-app' || turn.engine === 'codex-cli' ? turn.engine : undefined
  if (!audio && (!engine || !text.trim())) return
  return {
    key: turn.id + (audio ? ':audio:' + audioKey(audio) : ':' + cantonese + ':' + text),
    engine,
    text,
    cantonese,
    audio
  }
}
// The little speaker and the inline button control the same recording
// when the entire response is a single phrase. Only one waveform is shown.
type Members = {
  player?: Player
  listeners: Set<{
    set: (s: typeof idle) => void
    speed: (v: boolean) => void
    compact: boolean
    mirror: (v: boolean) => void
  }>
}
const controls = new Map<string, Members>()
function sync(group: Members) {
  const inline = Array.from(group.listeners).some((l) => !l.compact)
  for (const l of group.listeners) l.mirror(inline && l.compact)
}
function Controls({ item, compact = false }: { item: Source; compact?: boolean }) {
  const [state, set] = useState(idle)
  const [slow, speed] = useState(false)
  const [mirrored, mirror] = useState(false)
  useEffect(() => {
    let group = controls.get(item.key)
    if (!group) {
      group = { listeners: new Set() }
      controls.set(item.key, group)
    }
    const member = { set, speed, compact, mirror }
    group.listeners.add(member)
    sync(group)
    return () => {
      group.listeners.delete(member)
      if (!group.listeners.size) {
        group.player?.end()
        controls.delete(item.key)
      } else sync(group)
    }
  }, [item.key, compact])
  const current = () => controls.get(item.key)?.player
  const waiting = state.status === 'loading'
  const playing = state.status === 'playing'
  const active = playing || waiting || state.status === 'paused'
  const progress = state.duration ? state.position / state.duration : 0
  const name = item.audio ? '播放原音' : item.engine ? labels[item.engine] + ' 朗读' : '播放'
  const label = waiting
    ? '取消获取语音'
    : playing
      ? '暂停播放'
      : state.status === 'paused'
        ? '继续播放'
        : name + (compact ? ' · 整段回答' : item.cantonese ? ' · 粤语原句' : ' · 语音片段')
  function press() {
    if (waiting) current()?.end()
    else if (playing) current()?.pause()
    else if (state.status === 'paused') current()?.resume()
    else {
      const group = controls.get(item.key)
      if (!group) return
      const player = (group.player = new Player((s) => {
        for (const l of group.listeners) l.set(s)
      }))
      void player.start(item, slow ? 0.8 : 1)
    }
  }
  const expand = !compact || (active && !mirrored)
  return (
    <div
      className={'voiceControl' + (compact ? ' compact' : '') + (active && !mirrored ? ' active' : '')}
    >
      <div className="voiceRow">
        <button
          type="button"
          aria-label={label}
          data-tip={label}
          className={'playVoice' + (compact && (!active || mirrored) ? ' textAction' : '')}
          onClick={press}
        >
          {waiting ? (
            <LoaderCircle className="voiceSpin" />
          ) : compact && (mirrored || !active) ? (
            <Volume2 className={playing ? 'voiceOn' : undefined} />
          ) : playing ? (
            <Pause />
          ) : state.duration && !active ? (
            <RotateCcw />
          ) : (
            <Play />
          )}
        </button>
        {expand && (
          <>
            {waiting ? (
              <span role="status" className="voiceHint">
                正在获取语音…
              </span>
            ) : state.bars.length > 0 ? (
              <div className="soundWave">
                {state.bars.map((h, i) => (
                  <i
                    key={i}
                    style={{ height: 3 + 19 * h + 'px' }}
                    className={i < state.bars.length * progress ? 'heard' : ''}
                  />
                ))}
                <input
                  aria-label="播放进度"
                  type="range"
                  min={0}
                  max={state.duration}
                  value={state.position}
                  step={0.05}
                  disabled={!active}
                  onChange={(e) => current()?.seek(Number(e.target.value))}
                />
              </div>
            ) : (
              <span className="voiceHint">
                {item.audio ? '播放原音' : item.cantonese ? '听粤语' : '听原句'}
              </span>
            )}
            {state.duration > 0 && !waiting && (
              <time>
                {state.more
                  ? time(state.position)
                  : (active ? time(state.position) + ' / ' : '') + time(state.duration)}
              </time>
            )}
            {!waiting && (
              <button
                type="button"
                className="voiceRate"
                aria-label="切换播放速度"
                aria-pressed={slow}
                onClick={() => {
                  if (active) current()?.seek(state.position, slow ? 1 : 0.8)
                  for (const l of controls.get(item.key)?.listeners ?? []) l.speed(!slow)
                }}
              >
                {slow ? '0.8×' : '1×'}
              </button>
            )}
            {active && !waiting && (
              <button
                type="button"
                aria-label="停止播放"
                className="endVoice"
                onClick={() => current()?.end()}
              >
                <X />
              </button>
            )}
          </>
        )}
      </div>
      {state.error && !mirrored && (
        <span role="alert" className="voiceError">
          {message(state.error)}
        </span>
      )}
    </div>
  )
}
function Picture({ part }: { part: Extract<ReplyAsset, { kind: 'image' }> }) {
  const url = useMemo(() => {
    let body = ''
    for (let i = 0; i < part.bytes.length; i += 8192)
      body += String.fromCharCode(...part.bytes.subarray(i, i + 8192))
    return 'data:' + part.mime + ';base64,' + btoa(body)
  }, [part])
  const [failed, fail] = useState(false)
  return failed ? (
    <p className="stopped">图片无法显示</p>
  ) : (
    <img
      className="answerImage"
      src={url}
      loading="lazy"
      alt="模型返回的图片"
      onError={() => fail(true)}
    />
  )
}
type ReplyProps = { turn: Turn; media?: ReplyAsset[] }
export function AnswerSpeaker({ turn, media }: ReplyProps) {
  const { text, cantonese } = useMemo(() => spokenAnswer(turn.answer), [turn.answer])
  const original =
    media?.find((p): p is AudioAsset => p.kind === 'audio' && p.whole) ??
    media?.find(
      (p): p is AudioAsset =>
        p.kind === 'audio' &&
        (matchesReading(turn.answer, p.transcript) || matchesReading(text, p.transcript))
    )
  const item = source(turn, text, cantonese, original)
  return item ? <Controls key={item.key} item={item} compact /> : null
}
export function AnswerBody({ turn, media }: ReplyProps) {
  const text = turn.answer
  if (turn.state !== 'done') return <Markdown text={text} streaming={turn.state === 'streaming'} />
  const sound = media?.filter((p): p is AudioAsset => p.kind === 'audio') || []
  // Audio can arrive before the romanisation. Match it across the full
  // answer first, so its offset won't cut a sentence card in two.
  const cards = sound.length ? readingBlocks(text).filter((p) => p.kind === 'jyutping') : []
  const linked = new Set<AudioAsset>()
  for (const part of cards) {
    const clip = sound.find((s) => !linked.has(s) && matchesReading(s.transcript, part.phrase))
    if (clip) linked.add(clip)
  }
  const inline = media?.filter((p) => p.kind === 'image' || (!p.whole && !linked.has(p))) || []
  const spoken = new Set<AudioAsset>()
  function group(content: string, k: number) {
    return readingBlocks(content).map((part, index) => {
      const key = k + '-' + index
      if (part.kind === 'text') return <Markdown key={key} text={part.text} />
      const clip = sound.find((s) => !spoken.has(s) && matchesReading(s.transcript, part.phrase))
      if (clip) spoken.add(clip)
      const item = source(turn, part.phrase, true, clip)
      return (
        <section key={key} className="readingCard" aria-label="粤拼跟读">
          {part.formal && <p className="formal">{part.formal}</p>}
          <p lang="yue-Hant-HK" className="phrase">
            {part.phrase}
          </p>
          <p lang="yue-Latn" className="tones">
            {part.tones}
          </p>
          {item && <Controls item={item} />}
        </section>
      )
    })
  }
  const children = []
  let pos = 0
  for (const [i, part] of inline.entries()) {
    const at = Math.max(pos, Math.min(part.offset, text.length))
    children.push(...group(text.slice(pos, at), i))
    pos = at
    if (part.kind === 'image') children.push(<Picture key={'im' + i} part={part} />)
    else if (!spoken.has(part)) {
      const item = source(turn, part.transcript, false, part)
      if (item) children.push(<Controls key={'au' + i} item={item} />)
    }
  }
  children.push(...group(text.slice(pos), inline.length))
  for (const clip of sound) {
    if (spoken.has(clip) || (!clip.whole && !linked.has(clip))) continue
    const item = source(turn, clip.transcript, false, clip)
    if (item) children.push(<Controls key={item.key} item={item} />)
  }
  return <>{children}</>
}
