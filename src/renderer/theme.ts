import { accentVarsFromHex, DEFAULT_ACCENT, readable, shade } from '../shared/accent'
import type { Preferences } from '../shared/types'
import source from './mark.svg?raw'

type Colors = Pick<Preferences, 'accent' | 'theme'>
export function palette({ theme, accent = DEFAULT_ACCENT }: Colors) {
  const root = document.documentElement
  root.dataset.theme = theme
  const vars = accentVarsFromHex(accent)
  const s = root.style
  s.setProperty('--accent', vars.accent)
  s.setProperty('--accent-soft', vars.accentSoft)
  s.setProperty('--accent-border', vars.accentBorder)
  s.setProperty('--accent-ink', readable(accent, '#ffffff', false))
  s.setProperty('--accent-light', readable(shade(accent, 0.36), '#303030', true))
}
export function iconUrl(accent = DEFAULT_ACCENT) {
  const svg = source.replace(/#[a-f0-9]{6}/gi, (c) => {
    const w = weights[c.toLowerCase()]
    return w === undefined ? c : shade(accent, w)
  })
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
const weights: Record<string, number> = {
  '#b58cf0': 0.3,
  '#955bea': 0,
  '#643d9d': -0.33,
  '#4a2d74': -0.5,
  '#f2ebfc': 0.88,
  '#caadf5': 0.5,
  '#e6d8fa': 0.76,
  '#b58cec': 0.3
}

export async function refreshIcon(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, 64, 64)
  const pixels = ctx.getImageData(0, 0, 64, 64).data
  // Electron consumes pre-multiplied BGRA on supported little-endian platforms.
  const bytes = new Uint8Array(pixels.length)
  for (let i = 0; i < bytes.length; i += 4) {
    const a = pixels[i + 3]
    bytes[i] = Math.round((pixels[i + 2] * a) / 255)
    bytes[i + 1] = Math.round((pixels[i + 1] * a) / 255)
    bytes[i + 2] = Math.round((pixels[i] * a) / 255)
    bytes[i + 3] = a
  }
  await window.span.call('icon', bytes)
}
