import { useEffect, useRef, useState } from 'react'
import { MousePointer2, SlidersHorizontal } from 'lucide-react'
import { defaultCaptionStyle, type CaptionStyle } from '../shared/caption'
import { message, errorCode } from '../shared/errors'
import { IconButton, Toggle } from './ui'

type Props = { style: CaptionStyle; hotkey: string; floating: boolean; note: (s: string) => void }
export function CaptionOptions({ style, hotkey, floating, note }: Props) {
  const [open, show] = useState(false)
  const [value, set] = useState(style)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  useEffect(() => {
    if (!dragging.current) set(style)
  }, [style])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) show(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        show(false)
        e.stopPropagation()
        box.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])
  const save = (change: Partial<CaptionStyle>) => {
    dragging.current = false
    void window.span.call('captionStyle', change).catch((e) => {
      set(style)
      void window.span.call('previewCaption', { background: style.background, text: style.text })
      note(message(errorCode(e)))
    })
  }
  const range = (key: 'background' | 'text', label: string, max: number) => (
    <label className="captionRange">
      <span>
        {label}
        <output>{value[key]}%</output>
      </span>
      <input
        aria-label={label}
        type="range"
        min={0}
        max={max}
        step={1}
        value={value[key]}
        onPointerDown={() => {
          dragging.current = true
        }}
        onChange={(e) => {
          const next = { ...value, [key]: Number(e.target.value) }
          set(next)
          if (dragging.current)
            void window.span.call('previewCaption', { background: next.background, text: next.text })
          else save({ [key]: next[key] })
        }}
        onPointerUp={(e) => save({ [key]: Number(e.currentTarget.value) })}
        onPointerCancel={() => save({ [key]: value[key] })}
        onBlur={() => {
          if (dragging.current) save({ [key]: value[key] })
        }}
      />
    </label>
  )
  return (
    <div className="captionOptions" ref={box}>
      <IconButton
        label="字幕浮窗设置"
        className={open ? 'active' : ''}
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <SlidersHorizontal />
      </IconButton>
      {open && (
        <div role="dialog" aria-label="字幕浮窗设置" className="captionPopover">
          <div className="capHeading">
            <b>字幕浮窗</b>
            <button
              onClick={() => {
                set(defaultCaptionStyle)
                save(defaultCaptionStyle)
              }}
            >
              恢复默认
            </button>
          </div>
          <div className="capSample">
            <div style={{ backgroundColor: 'rgb(10 10 10 / ' + (100 - value.background) + '%)' }}>
              <span style={{ opacity: 1 - value.text / 100 }}>风吹过了山谷。</span>
            </div>
          </div>
          {range('background', '底色透明度', 100)}
          {range('text', '文字透明度', 80)}
          <div className="capSwitch">
            <MousePointer2 />
            <span>鼠标穿透</span>
            <Toggle label="鼠标穿透" on={style.through} change={(v) => save({ through: v })} />
          </div>
          <p>
            {style.through ? '可直接点击字幕下方的播放器。' : '可以拖动浮窗，调整位置和大小。'}
            {floating && hotkey ? (
              <>
                <br />按 <kbd>{hotkey}</kbd> 切换。
              </>
            ) : floating ? (
              '在此处或托盘菜单切换。'
            ) : (
              '显示浮窗后可用快捷键切换。'
            )}
          </p>
        </div>
      )}
    </div>
  )
}
