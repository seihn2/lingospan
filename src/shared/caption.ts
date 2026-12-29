export const captionShortcuts = { through: 'T', replay: 'R', previous: 'B', mask: 'H' } as const

/** Explicit opt-in only. Never change a local translation request into a remote request. */
export const packs = ['en-zh-Hans', 'en-zh-Hant'] as const
export type Pack = (typeof packs)[number]
export type CaptionEngine = Pack | 'model'
export const packNames: Record<Pack, string> = { 'en-zh-Hans': '简体中文', 'en-zh-Hant': '繁體中文' }
export type PackStatus = { installed: Pack[]; downloading?: Pack; percent?: number }

// Transparency is the percentage of video shown through each surface.
export interface CaptionStyle {
  background: number
  text: number
  through: boolean
}
export const defaultCaptionStyle: CaptionStyle = { background: 58, text: 0, through: true }
