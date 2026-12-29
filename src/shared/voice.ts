// Native Codex voice is a separate WebRTC conversation. Nothing here uses
// speechSynthesis, a microphone or a separate speech API.
export type CodexEngine = 'codex-app' | 'codex-cli'
export type NativeRead = { id: string; engine: CodexEngine; offer: string }
export type NativeLine = { id: string; text: string; cantonese: boolean }
export type ReadJob = NativeLine & { engine: CodexEngine }
export type VoiceBlock = { id: string; samples: Float32Array }
export type VoiceEnd = { id: string; error?: string }
export const voiceRate = 24000
export const maxLine = 460
export const maxRead = 12000
export function audioOnlySdp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > 65536 ||
    !/^v=0\r?\n/.test(value) ||
    value.includes('\0')
  )
    return false
  const media = value.split(/\r?\n/).filter((l) => l.startsWith('m='))
  return media.length === 1 && media[0].startsWith('m=audio ')
}
export function spokenKey(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\p{Cf}\s]/gu, '')
}
export function matchesReading(expected: string, actual: string) {
  const key = spokenKey(expected)
  return key.length > 0 && key === spokenKey(actual)
}
export function passages(text: string): string[] {
  const source = text.replace(/[\r\t ]+/g, ' ').trim()
  if (!source) return []
  if (source.length > maxRead) throw new Error('VOICE_LONG')
  const parts: string[] = []
  let current = ''
  const flush = () => {
    if (spokenKey(current)) parts.push(current.trim())
    current = ''
  }
  // Prefer full sentences. Avoid cutting a surrogate pair in a long token.
  for (const sentence of source.split(/(?<=[。！？!?；\n])|(?<=\.)\s+/u)) {
    if (current && current.length + 1 + sentence.length > maxLine) flush()
    if (current && !current.endsWith('\n')) current += ' '
    let tail = sentence
    while (tail.length > maxLine) {
      const prefix = tail.slice(0, maxLine)
      const cut = Math.max(...[' ', ',', '，', '、'].map((s) => prefix.lastIndexOf(s) + 1))
      const boundary = cut > maxLine / 2 ? cut : prefix.match(/[\uD800-\uDBFF]$/) ? maxLine - 1 : maxLine
      current = tail.slice(0, boundary)
      flush()
      tail = tail.slice(boundary)
    }
    current += tail
  }
  flush()
  return parts
}
