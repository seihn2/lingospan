import { useMemo, useState, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import {
  Check,
  Copy,
  Terminal,
  Languages,
  BookOpenText,
  Feather,
  AlignLeft,
  MessageCircle,
  Orbit,
  Box,
  Cloud,
  Sparkles,
  type LucideIcon
} from 'lucide-react'
import { answerMarkup, enhanceAnswer, copyBlock } from './markup'
import type { Action, Engine } from '../shared/types'
import type { EventData } from '../shared/events'

export const engineIcon: Record<Engine, LucideIcon> = {
  'codex-app': Box,
  'codex-cli': Terminal,
  claude: Sparkles,
  agy: Orbit,
  api: Cloud
}
export const actionIcon: Record<Action, LucideIcon> = {
  translate: Languages,
  explain: BookOpenText,
  summary: AlignLeft,
  polish: Feather,
  ask: MessageCircle
}
export function useBridge(receive: (data: EventData) => void) {
  const handler = useRef(receive)
  handler.current = receive
  useEffect(() => window.span.listen((e) => handler.current(e)), [])
}
export function IconButton({
  label,
  children,
  className = '',
  ...props
}: { label: string; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} data-tip={label} className={'icon ' + className} {...props}>
      {children}
    </button>
  )
}
export function Toggle({
  label,
  on,
  change,
  disabled = false
}: {
  label: string
  on: boolean
  change: (value: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      className="toggle"
      type="button"
      role="switch"
      disabled={disabled}
      aria-checked={on}
      aria-label={label}
      onClick={() => change(!on)}
    >
      <i />
    </button>
  )
}
export function CopyButton({ text, compact = false }: { text: string; compact?: boolean }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="textAction"
      aria-label="复制"
      onClick={() => {
        void window.span.call('copy', text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
    >
      {done ? <Check /> : <Copy />}
      {!compact && (done ? '已复制' : '复制')}
    </button>
  )
}
export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const html = useMemo(() => answerMarkup(text), [text])
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!streaming && el.current) enhanceAnswer(el.current)
  }, [html, streaming])
  return (
    <div
      ref={el}
      className="markdown"
      onClick={(e) => copyBlock(e.target)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
export const taskOrder: Action[] = ['translate', 'explain', 'summary', 'polish', 'ask']
