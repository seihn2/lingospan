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
