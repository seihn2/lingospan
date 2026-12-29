import { errorCode } from '../shared/errors'
import { voiceRate, type ReadJob } from '../shared/voice'
import { readVoice, warmPlayback } from './voice-transport'

// This renderer has no views or input devices. Its only IPC commands are
// checked separately by the main process, tied to the originating click.
let current: { id: string; controller: AbortController } | undefined
async function play({ id, engine, text, cantonese }: ReadJob) {
  current?.controller.abort()
  const controller = new AbortController()
  const { signal } = controller
  current = { id, controller }
  let ctx: AudioContext | undefined, error: string | undefined
  try {
    ctx = new AudioContext({ sampleRate: voiceRate })
    if (ctx.state !== 'running') await ctx.resume()
    signal.throwIfAborted()
    for await (const samples of readVoice(engine, text, cantonese, ctx, signal, id)) {
      signal.throwIfAborted()
      await window.span.call('voiceBlock', { id, samples })
    }
  } catch (e) {
    error = errorCode(e, 'VOICE_UNAVAILABLE')
  } finally {
    void ctx?.close().catch(() => {})
    if (current?.controller === controller) current = undefined
    if (!signal.aborted) void window.span.call('voiceEnd', { id, error }).catch(() => {})
  }
}
window.span.listen((event) => {
  if (event.type === 'warmPlayback' && !current) {
    try {
      warmPlayback()
    } catch {
      /* The real click will retry and report any problem. */
    }
  }
  if (event.type === 'readVoice') void play(event.job)
  if (event.type === 'cancelVoice' && current?.id === event.id) current.controller.abort()
})
