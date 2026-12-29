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
import { marked } from 'marked'
import DOMPurify from 'dompurify'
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
export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => {
    const raw = marked.parse(text, { async: false, gfm: true, breaks: true })
    return DOMPurify.sanitize(raw, {
      ALLOWED_TAGS: [
        'p',
        'strong',
        'em',
        's',
        'del',
        'kbd',
        'hr',
        'blockquote',
        'ol',
        'li',
        'ul',
        'br',
        'pre',
        'code',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
        'sup',
        'sub'
      ],
      ALLOWED_ATTR: ['start', 'align'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false
    })
      .replaceAll('<table>', '<div class="tableScroll"><table>')
      .replaceAll('</table>', '</table></div>')
  }, [text])
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
}
export const taskOrder: Action[] = ['translate', 'explain', 'summary', 'polish', 'ask']
