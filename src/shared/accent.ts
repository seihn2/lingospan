// Adapted from Penumbra 3.5, src/shared/accent-color.ts. See NOTICE.md.
export interface AccentVars {
  accent: string
  accentSoft: string
  accentBorder: string
}

/** Parse "#rgb" or "#rrggbb" into [r,g,b]; returns null if unrecognized. */
export function parseHexColor(hex: string): [number, number, number] | null {
  const m = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(m)) {
    const r = parseInt(m[0] + m[0], 16)
    const g = parseInt(m[1] + m[1], 16)
    const b = parseInt(m[2] + m[2], 16)
    return [r, g, b]
  }
  if (/^[0-9a-fA-F]{6}$/.test(m)) {
    return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)]
  }
  return null
}

export const DEFAULT_ACCENT = '#955bea'

/** Build the accent variable set from a hex color. Falls back to the default
   accent when the input can't be parsed, so a bad value never blanks the UI. */
export function accentVarsFromHex(hex: string): AccentVars {
  const rgb = parseHexColor(hex) ?? parseHexColor(DEFAULT_ACCENT)!
  const [r, g, b] = rgb
  const solid = `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
  return {
    accent: solid,
    accentSoft: `rgba(${r}, ${g}, ${b}, 0.14)`,
    accentBorder: `rgba(${r}, ${g}, ${b}, 0.35)`
  }
}
export const accents = [DEFAULT_ACCENT, '#4aa3df', '#7c5cff', '#22c08b', '#e0833b', '#e0556e', '#9aa3ad']
export function shade(color: string, weight: number) {
  const rgb = parseHexColor(color) ?? parseHexColor(DEFAULT_ACCENT)!
  const end = weight < 0 ? 0 : 255
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(v + (end - v) * Math.abs(weight))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}

export function readable(color: string, background: string, brighten: boolean) {
  const lum = (hex: string) => {
    const [r, g, b] = parseHexColor(hex)!
      .map((x) => x / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
    return r * 0.2126 + g * 0.7152 + b * 0.0722
  }
  const base = lum(background)
  for (let i = 0; i <= 20; i++) {
    const next = shade(color, ((brighten ? 1 : -1) * i) / 20)
    if ((Math.max(lum(next), base) + 0.05) / (Math.min(lum(next), base) + 0.05) >= 4.65) return next
  }
  return brighten ? '#ffffff' : '#000000'
}
