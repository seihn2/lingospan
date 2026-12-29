export const sourceOptions = {
  auto: '系统默认',
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español'
}
export type ScreenFlow = {
  label: string
  source: string
  target: string
  instruction: string
  opacity: number
}
export function flows(): ScreenFlow[] {
  return [
    {
      label: '自然翻译',
      source: 'auto',
      target: '简体中文',
      instruction: '译文简明自然，保留名称、数字和换行位置。',
      opacity: 94
    },
    {
      label: '技术文档',
      source: 'en',
      target: '简体中文',
      instruction: '使用技术文档的表达。保留专有名词、快捷键、文件名、路径、API 名称和代码。',
      opacity: 94
    },
    {
      label: '日语精读',
      source: 'ja',
      target: '简体中文',
      instruction: '译成自然的中文，难词后附日文假名，避免冗长解释。',
      opacity: 90
    }
  ]
}
export interface ScreenPreferences {
  flows: ScreenFlow[]
  selected: number
  hotkeys: boolean
}
export type ScreenRegion = { x: number; y: number; w: number; h: number; text: string }
export type Label = ScreenRegion & { key: number; translation?: string }
export type OverlayData = {
  labels: Label[]
  message: string
  opacity: number
  accent: string
  hotkey: string
}
export function fitSize(size: { width: number; height: number }, scale: number) {
  const ratio = Math.min(scale || 1, 4096 / Math.max(1, size.width, size.height))
  return {
    width: Math.max(1, Math.round(size.width * ratio)),
    height: Math.max(1, Math.round(size.height * ratio))
  }
}
export function filteredLabels(rows: ScreenRegion[]) {
  const ids = new Map<string, number>()
  const labels: Label[] = []
  let budget = 17000
  for (const row of rows) {
    if (
      ![row.x, row.y, row.w, row.h].every(Number.isFinite) ||
      row.x < 0 ||
      row.y < 0 ||
      row.w <= 0 ||
      row.h <= 0 ||
      row.x >= 1 ||
      row.y >= 1 ||
      row.w > 1.01 ||
      row.h > 1.01 ||
      typeof row.text !== 'string'
    )
      continue
    const text = row.text
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/(?<=[\u3040-\u30FF\u3400-\u9FFF]) (?=[\u3040-\u30FF\u3400-\u9FFF])/g, '')
    if (!text || text.length > 700 || !/\p{L}/u.test(text)) continue
    if (
      /(?:password|secret|private.key|bearer|authorization|api[ _-]?key|密钥|验证码|密码|私钥|令牌|https?:\/\/|\bsk[-_]|[\w./+=-]{32,}|\w+@\S+\.\w+)/i.test(
        text
      )
    )
      continue
    const key = ids.get(text) ?? ids.size
    if (!ids.has(text)) {
      if (ids.size >= 200 || budget < text.length + 8) continue
      budget -= text.length + 8
      ids.set(text, key)
    }
    labels.push({ ...row, w: Math.min(row.w, 1 - row.x), h: Math.min(row.h, 1 - row.y), key, text })
    if (labels.length >= 320) break
  }
  return labels
}
