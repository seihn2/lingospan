import { voiceRate, type CodexEngine } from '../shared/voice'

// The visible renderer only handles playback. Never run the synchronous
// WebRTC device discovery on the selection popover or chat's event loop.
export async function* readVoice(
  engine: CodexEngine,
  text: string,
  cantonese: boolean,
  signal: AbortSignal
) {
  signal.throwIfAborted()
  const id = crypto.randomUUID()
  const pending: Float32Array[] = []
  let done = false,
    problem: unknown,
    wake: (() => void) | undefined
  const notify = () => {
    wake?.()
    wake = undefined
  }
  const detach = window.span.listen((event) => {
    if (event.type === 'voiceBlock' && event.id === id && !done) {
      pending.push(event.samples)
      notify()
    } else if (event.type === 'voiceEnd' && event.id === id) {
      done = true
      if (event.error) problem = Error(event.error)
      notify()
    }
  })
  signal.addEventListener('abort', notify, { once: true })
  try {
    await window.span.call('voiceStart', { id, engine, text, cantonese })
    while (!done || pending.length) {
      signal.throwIfAborted()
      if (problem) throw problem
      const samples = pending.shift()
      if (!samples) {
        await new Promise<void>((resolve) => {
          wake = resolve
        })
        continue
      }
      const clip = new AudioBuffer({ numberOfChannels: 1, length: samples.length, sampleRate: voiceRate })
      clip.getChannelData(0).set(samples)
      yield clip
    }
    if (problem) throw problem
  } finally {
    signal.removeEventListener('abort', notify)
    detach()
    void window.span.call('voiceClose', id).catch(() => {})
  }
}
