import type { Playback } from '../shared/events'

let current: { stop: () => void } | undefined
export function stopPlayback() {
  current?.stop()
}

export async function playClip(item: Playback) {
  stopPlayback()
  let context: AudioContext | undefined,
    src: AudioBufferSourceNode | undefined,
    done = false
  function end() {
    if (done) return
    done = true
    if (current?.stop === end) current = undefined
    try {
      src?.stop()
    } catch {
      /* finished */
    }
    src?.disconnect()
    void context?.close().catch(() => {})
    item.bytes.fill(0)
    void window.span.call('replayDone', item.token).catch(() => {})
  }
  current = { stop: end }
  try {
    context = new AudioContext()
    if (context.state === 'suspended') await context.resume()
    if (done) return
    const length = Math.floor(item.bytes.length / 2)
    const pcm = context.createBuffer(1, length, 16000)
    const samples = new DataView(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
    const channel = pcm.getChannelData(0)
    for (let i = 0; i < length; i++) channel[i] = samples.getInt16(i * 2, true) / 32768
    item.bytes.fill(0)
    src = context.createBufferSource()
    src.buffer = pcm
    src.playbackRate.value = item.speed
    src.connect(context.destination)
    src.onended = end
    src.start()
  } catch {
    end()
    throw Error('REPLAY_OUTPUT')
  }
}
