import type { Cue } from './types'

export function stamp(ms: number, srt = false) {
  const t = Math.max(0, Math.round(ms))
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return (
    (srt || t >= 3600000 ? pad(t / 3600000) + ':' : '') +
    pad((t / 60000) % 60) +
    ':' +
    pad((t / 1000) % 60) +
    (srt ? ',' + String(t % 1000).padStart(3, '0') : '')
  )
}
export function exportCues(cues: Cue[], format: 'srt' | 'txt' | 'vtt') {
  if (format === 'txt')
    return cues
      .map((c) => '[' + stamp(c.start) + '] ' + c.text + (c.translation ? '\n' + c.translation : ''))
      .join('\n')
  const time = (n: number) => (format === 'vtt' ? stamp(n, true).replace(',', '.') : stamp(n, true))
  return (
    (format === 'vtt' ? 'WEBVTT\n\n' : '') +
    cues
      .map((c, i) =>
        [
          String(i + 1),
          time(c.start) + ' --> ' + time(Math.max(c.start + 1, c.end)),
          [c.text, c.translation]
            .filter(Boolean)
            .map((t) =>
              t!
                .replace(/\r?\n+/g, ' ')
                .replace(/-->/g, '→')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
            )
            .join('\n')
        ].join('\n')
      )
      .join('\n\n') +
    '\n'
  )
}
