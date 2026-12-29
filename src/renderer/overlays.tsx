import { palette } from './theme'
import type { SkillRef } from '../shared/skills'
import { SkillShelf } from './SkillShelf'
import { Sparkles, ChevronDown } from 'lucide-react'
import { defaultCaptionStyle } from '../shared/caption'
import { useState } from 'react'
import { Expand, Square, X } from 'lucide-react'
import { actionTitles } from '../shared/types'
import type { AudioInfo } from '../shared/events'
import { actionIcon, taskOrder, useBridge } from './ui'

export function Bar() {
  const [pinned, pin] = useState<SkillRef[]>([])
  const [token, setToken] = useState('')
  const [items, library] = useState<SkillRef[]>()
  const run = (name: string) => window.span.call('pick', { id: token, action: 'ask', skill: name })
  useBridge((event) => {
    if (event.type === 'barCleared') {
      setToken('')
      pin([])
      library(undefined)
    }
    if (event.type === 'barLibrary' && event.id === token) library(event.items)
    if (event.type === 'bar') {
      library(undefined)
      setToken(event.id)
      pin(event.pinned)
      palette(event)
    }
  })
  if (items && token) return <SkillShelf id={token} key={token} items={items} pick={run} />
  return (
    <section className="barShell" aria-label="选择文字的操作">
      <div className="floatBar">
        {taskOrder.map((action) => {
          const Icon = actionIcon[action]
          return (
            <button
              key={action}
              aria-label={actionTitles[action]}
              disabled={!token}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                void window.span
                  .call('pick', { id: token, action })
                  .catch(() => window.span.call('window', 'close'))
              }}
            >
              <Icon />
              <span>{actionTitles[action]}</span>
            </button>
          )
        })}
      </div>
      {!!pinned.length && (
        <nav aria-label="固定的 Skill" className="pinned">
          {pinned.map((s) => (
            <button
              key={s.name}
              disabled={!token}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                window.span
                  .call('pick', { id: token, action: 'ask', skill: s.name })
                  .catch(() => window.span.call('window', 'close'))
              }
            >
              <Sparkles />
              <span>{s.title}</span>
            </button>
          ))}
        </nav>
      )}
      <button
        className="barSkills"
        aria-label="更多 Skill"
        aria-haspopup="dialog"
        disabled={!token}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() =>
          window.span
            .call('skillBar', { id: token, open: true })
            .catch(() => window.span.call('window', 'close'))
        }
      >
        <Sparkles />
        <span>更多 Skill</span>
        <ChevronDown />
      </button>
      <button aria-label="关闭" className="barClose" onClick={() => window.span.call('window', 'close')}>
        <X />
      </button>
    </section>
  )
}
export function FloatingCaption() {
  const [style, apply] = useState(defaultCaptionStyle)
  const [audio, set] = useState<AudioInfo & { sub?: string; sourceIndex?: number }>({
    status: 'listening',
    level: 0,
    count: 0,
    partial: ''
  })
  useBridge((event) => {
    if (event.type === 'captionStyle') apply(event.style)
    if (event.type === 'display') palette(event)
    if (event.type === 'audio')
      set((prev) => ({
        ...prev,
        ...event.state,
        ...(event.state.status === 'loading' || event.state.count === 0
          ? { sub: undefined, sourceIndex: undefined, last: undefined }
          : event.state.last?.translation
            ? { sub: event.state.last.translation, sourceIndex: event.state.count - 1 }
            : {})
      }))
    if (event.type === 'corrected')
      set((prev) =>
        prev.count - 1 === event.index
          ? { ...prev, last: event.cue, sub: event.cue.translation, sourceIndex: event.index }
          : prev
      )
    if (event.type === 'translated')
      set((prev) =>
        event.index < (prev.sourceIndex ?? -1)
          ? prev
          : { ...prev, sub: event.cue.translation, sourceIndex: event.index }
      )
  })
  const mask = audio.practice?.on ? audio.practice.mask : 'show'
  const plate = 'rgb(10 10 10 / ' + (100 - style.background) + '%)'
  const ink = { opacity: 1 - style.text / 100 }
  return (
    <section
      className={'floatingCaption' + (style.through ? ' through' : '')}
      style={{ backgroundColor: style.through ? 'transparent' : plate }}
    >
      {!style.through && (
        <>
          <div className="captionBadge">
            <i />
            {audio.status === 'finishing' ? '整理中' : '实时字幕'}
          </div>
          <nav>
            <button aria-label="查看字幕" onClick={() => window.span.call('window', 'open-captions')}>
              <Expand />
            </button>
            <button aria-label="停止转写" onClick={() => window.span.call('capture', 'stop')}>
              <Square />
            </button>
            <button aria-label="隐藏浮窗" onClick={() => window.span.call('window', 'close')}>
              <X />
            </button>
          </nav>
        </>
      )}
      <div
        style={{ backgroundColor: style.through ? plate : 'transparent' }}
        className={'liveLines' + (audio.partial ? ' interim' : '')}
      >
        <span style={ink}>
          {mask === 'hidden'
            ? '精听中 · 字幕已隐藏'
            : audio.partial || audio.last?.text || '正在等待播放声音…'}
        </span>
        {mask === 'show' && audio.sub && (
          <strong style={ink}>
            {(audio.partial || audio.sourceIndex !== audio.count - 1) && <small>上文</small>}
            {audio.sub}
          </strong>
        )}
      </div>
    </section>
  )
}
