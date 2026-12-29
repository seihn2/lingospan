import { MAX_SOURCE } from './types'

const apps = [
  '1password',
  'keepass',
  'keepassxc',
  'bitwarden',
  'dashlane',
  'lastpass',
  'enpass',
  'nordpass',
  'keychain access',
  'passwords',
  'credentialuibroker',
  'authy'
]
export const exclusions = apps.flatMap((a) => [a, a + '.exe', a + '.app'])

export function cleanPick(text: string, app: string) {
  const who = app.toLowerCase().split(/[/\\]/).pop() || ''
  if (exclusions.includes(who)) throw new Error('EXCLUDED')
  const s = text.replace(/\0/g, '').trim()
  if (!s) throw new Error('NO_SELECTION')
  if (s.length > MAX_SOURCE) throw new Error('LIMIT')
  if (
    /^[•●*]{3,}$/.test(s) ||
    /-----BEGIN [\w ]*PRIVATE KEY-----|(?:\bsk-[\w-]{18,}|\bgithub_pat_[\w]{25,})/.test(s)
  )
    throw new Error('EXCLUDED')
  return s
}
export function placeBar(
  point: { x: number; y: number },
  area: { x: number; y: number; width: number; height: number },
  w: number,
  h: number
) {
  const clamp = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(v, max)))
  const x = clamp(point.x - w / 2, area.x + 6, area.x + area.width - w - 6)
  const preferred = point.y + 16 + h > area.y + area.height - 6 ? point.y - h - 22 : point.y + 16
  return { x, y: clamp(preferred, area.y + 6, area.y + area.height - h - 6) }
}

export const barWidth = 456,
  barHeight = 56
export function fitSkillBar(area: { width: number; height: number }, pins: number, open: boolean) {
  const available = Math.max(260, area.width - 12)
  if (open)
    return {
      width: Math.min(444, available),
      height: Math.max(150, Math.min(458, area.height - 12)),
      count: 0
    }
  const count = Math.min(3, pins, Math.max(0, Math.floor((available - barWidth) / 84)))
  return { width: Math.min(available, barWidth + count * 108), height: barHeight, count }
}
