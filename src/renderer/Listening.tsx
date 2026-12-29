import { captionShortcuts as keys } from '../shared/caption'
import { useState } from 'react'
import { Check, ChevronLeft, Headphones, Play, Square } from 'lucide-react'
import { CardEditor, StudyModal } from './Lookup'
import { stopPlayback } from './audio-playback'
import { containsJapanese } from '../shared/japanese'
import type { AudioInfo, Listening } from '../shared/events'
import type { Cue } from '../shared/types'
import { stamp } from '../shared/time'
import { message, errorCode } from '../shared/errors'

const call = window.span.call
type PlayerProps = { audio: AudioInfo; index: number; mac: boolean; note: (s: string) => void }
export function ListeningBar({ audio, index, mac, note }: PlayerProps) {
  if (!audio.session || audio.status !== 'listening') return null
  const session = audio.session
  const p = audio.practice
  const caught = (e: unknown) => note(message(errorCode(e)))
  const change = (args: Partial<Listening>) =>
    call('practice', {
      session,
      on: args.on ?? true,
      mask: args.mask ?? p?.mask ?? 'show',
      speed: args.speed ?? p?.speed ?? 1
    }).catch(caught)
  const play = (index: number, previous = false) =>
    call('replay', { session, index, previous }).catch(caught)
  const label = mac ? '⌘ ⌥ ⇧' : 'Ctrl Alt Shift'
  const has = p?.clips.includes(index),
    before = p?.clips.includes(index - 1)
  return (
    <section className={'listening' + (p?.on ? ' expanded' : '')}>
      <div className="study-row">
        <button
          className="textAction"
          aria-pressed={p?.on || false}
          onClick={() => change({ on: !p?.on })}
        >
          <Headphones />
          {p?.on ? '关闭精听' : '开启精听'}
        </button>
        {!p?.on ? (
          <small>仅在内存保留最近 30 秒原声</small>
        ) : (
          <>
            <select
              value={p.speed}
              aria-label="重听速度"
              onChange={(e) => change({ speed: Number(e.target.value) as 1 | 0.8 })}
            >
              <option value={1}>1×</option>
              <option value={0.8}>0.8×</option>
            </select>
            <select
              aria-label="精听字幕"
              value={p.mask}
              onChange={(e) => change({ mask: e.target.value as Listening['mask'] })}
            >
              <option value="show">双语</option>
              <option value="source">只看原文</option>
              <option value="hidden">盲听</option>
            </select>
          </>
        )}
      </div>
      {p?.on && (
        <>
          <div className="study-row">
            <button
              aria-label="重听上一句"
              className="textAction"
              disabled={!before}
              onClick={() => play(index - 1)}
            >
              <ChevronLeft />
              上句
            </button>
            {p.playing === undefined ? (
              <button className="small secondary" disabled={!has} onClick={() => play(index)}>
                <Play />
                重听
              </button>
            ) : (
              <button className="small secondary" onClick={stopPlayback}>
                <Square />
                停止
              </button>
            )}
            <button className="textAction" disabled={!has || !before} onClick={() => play(index, true)}>
              连听两句
            </button>
          </div>
          <small>{has ? '请先暂停视频，重听期间暂停收音。' : '等待新句子 · 仅保留最近 30 秒'}</small>
          {p.hotkeys && (
            <small>
              {label} + {keys.replay} 重听最新句 · {keys.previous} 上一句 · {keys.mask} 切换字幕
            </small>
          )}
        </>
      )}
    </section>
  )
}

export function CheckLine({
  cue,
  session,
  index,
  scope,
  close
}: {
  cue: Cue
  session: string
  index: number
  scope: string
  close: () => void
}) {
  const [value, set] = useState(cue.text)
  const [error, warn] = useState(''),
    [card, create] = useState(false),
    [busy, wait] = useState(false)
  const confirm = async (next: boolean) => {
    wait(true)
    try {
      await call('correct', { session, index, text: value.trim() })
      if (next) create(true)
      else close()
    } catch (e) {
      warn(message(errorCode(e)))
    } finally {
      wait(false)
    }
  }
  return (
    <StudyModal title={'校对原文　' + stamp(cue.start)} close={close}>
      <div className="study-body">
        {card ? (
          <CardEditor
            scope={scope}
            onClose={close}
            seed={{
              origin: 'caption',
              time: stamp(cue.start),
              sentence: value.trim(),
              language: containsJapanese(value) ? 'ja' : 'und',
              reading: '',
              definition: value.trim() === cue.text ? cue.translation || '' : '',
              focus: '',
              confirmed: true
            }}
          />
        ) : (
          <div className="project-form">
            <label>
              核对听到的内容
              <textarea
                autoFocus
                rows={5}
                maxLength={2400}
                value={value}
                disabled={busy}
                onChange={(e) => set(e.target.value)}
                aria-label="修正这句字幕"
              />
            </label>
            {cue.translation && <blockquote>{cue.translation}</blockquote>}
            <small>改过的句子会用于后续问答和导出。原文改变时，旧译文会一并移除。</small>
            {error && <div className="error">{error}</div>}
            <div className="study-row actions">
              <button className="secondary" disabled={busy} onClick={close}>
                取消
              </button>
              <span className="grow" />
              <button
                className="secondary"
                disabled={busy || !value.trim()}
                onClick={() => confirm(true)}
              >
                核对并制卡
              </button>
              <button className="primary" disabled={busy || !value.trim()} onClick={() => confirm(false)}>
                <Check /> 保存原文
              </button>
            </div>
          </div>
        )}
      </div>
    </StudyModal>
  )
}
