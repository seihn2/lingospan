import tapModule from './voice-tap.js?no-inline&url'
import { audioOnlySdp, passages, type CodexEngine } from '../shared/voice'

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const id = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort() {
      clearTimeout(id)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

// Only the incoming track is connected to the tap. Capture the received
// samples directly, without a lossy encode/decode cycle. Transcript matches
// authorize earlier blocks with a safety delay, never the unchecked tail.
function capture(
  ctx: AudioContext,
  track: MediaStreamTrack,
  worklet: boolean,
  id: string,
  signal: AbortSignal
) {
  const stream = new MediaStream([track])
  const source = ctx.createMediaStreamSource(stream)
  const sink = new Audio()
  sink.autoplay = true
  sink.muted = true
  sink.srcObject = stream
  void sink.play().catch(() => {})
  const rate = ctx.sampleRate
  const blocks: Float32Array[] = []
  let complete = false,
    received = 0,
    matched = 0,
    emitted = 0,
    last = 0,
    stopped = false,
    tooLong = false
  function receive(data: Float32Array) {
    if (stopped || tooLong) return
    if (received > rate * 220) {
      tooLong = true
      return
    }
    const voiced = data.some((v) => Math.abs(v) > 0.0025)
    if (!voiced && !last && blocks.length >= 2) {
      received -= blocks.shift()!.length
    }
    blocks.push(data)
    received += data.length
    if (voiced) last = received
  }
  let node: AudioWorkletNode | ScriptProcessorNode
  if (worklet) {
    node = new AudioWorkletNode(ctx, 'reply-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1
    })
    node.port.onmessage = (e) => receive(e.data)
  } else {
    // Sandboxed file origins on older Electron builds may disallow loading
    // an audio worklet. This fallback taps the very same remote input.
    node = ctx.createScriptProcessor(2048, 1, 1)
    node.onaudioprocess = (e) => receive(e.inputBuffer.getChannelData(0).slice())
  }
  source.connect(node)
  node.connect(ctx.destination)
  const detach = window.span.listen((e) => {
    if (e.type === 'voiceProgress' && e.id === id) {
      matched = received
      complete = e.complete
    }
  })
  function stop() {
    if (stopped) return
    stopped = true
    detach()
    sink.pause()
    sink.srcObject = null
    if ('port' in node) node.port.close()
    else node.onaudioprocess = null
    node.disconnect()
    source.disconnect()
  }
  function take(final = false) {
    if (tooLong) throw Error('VOICE_LONG')
    const end = final
      ? Math.min(received, last + rate * 0.15)
      : Math.min(last, matched - (complete ? 0 : rate * 1.25))
    if (!last || end <= emitted || (!final && end - emitted < rate * (emitted ? 0.28 : 1.65))) return
    let count = 0,
      n = 0
    while (n < blocks.length && emitted + count + blocks[n].length <= end) count += blocks[n++].length
    if (!count) return
    const out = new Float32Array(count)
    let at = 0
    for (const block of blocks.splice(0, n)) {
      out.set(block, at)
      at += block.length
    }
    emitted += count
    return out
  }
  async function finish() {
    // RTP and the final transcript use independent transports.
    for (let i = 0; i < 100 && (!last || received - last < rate * 0.42); i++) {
      if (!last && i >= 32) break
      await wait(70, signal)
    }
    stop()
    if (!last) throw Error('VOICE_SILENT')
    return take(true)
  }
  return { take, finish, stop }
}
// A fresh, unnegotiated peer has no media, candidates or remote peer.
let offline: RTCPeerConnection | undefined
export function warmPlayback() {
  offline ??= new RTCPeerConnection({ iceServers: [] })
}
export async function* readVoice(
  engine: CodexEngine,
  text: string,
  cantonese: boolean,
  ctx: AudioContext,
  signal: AbortSignal,
  id: string
) {
  const lines = passages(text)
  if (!lines.length) throw Error('VOICE_SILENT')
  const peer = offline ?? new RTCPeerConnection({ iceServers: [] })
  offline = undefined
  // Codex V3 expects a duplex transport. The outbound track is exact digital
  // silence from a constant node, disconnected from all input and output.
  const sender = ctx.createMediaStreamDestination()
  const silent = ctx.createConstantSource()
  silent.offset.value = 0
  silent.connect(sender)
  silent.start()
  peer.addTransceiver(sender.stream.getAudioTracks()[0], { direction: 'sendrecv' })
  let incoming: MediaStreamTrack | undefined,
    current: ReturnType<typeof capture> | undefined,
    closed = false
  peer.ontrack = ({ track }) => {
    if (track.kind === 'audio') incoming = track
  }
  const close = () => {
    if (closed) return
    closed = true
    current?.stop()
    silent.stop()
    silent.disconnect()
    sender.stream.getTracks().forEach((t) => t.stop())
    incoming?.stop()
    peer.close()
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    signal.throwIfAborted()
    const canTap = ctx.audioWorklet
      ? ctx.audioWorklet.addModule(tapModule).then(
          () => true,
          () => false
        )
      : Promise.resolve(false)
    await peer.setLocalDescription(await peer.createOffer())
    const offer = peer.localDescription?.sdp
    if (!audioOnlySdp(offer)) throw Error('VOICE_UNAVAILABLE')
    signal.throwIfAborted()
    const sdp = await window.span.call('voiceOpen', { id, offer, engine })
    if (!audioOnlySdp(sdp)) throw Error('VOICE_UNAVAILABLE')
    await peer.setRemoteDescription({ type: 'answer', sdp })
    const deadline = performance.now() + 19000
    while (peer.connectionState !== 'connected') {
      if (
        performance.now() > deadline ||
        peer.connectionState === 'failed' ||
        peer.connectionState === 'closed'
      )
        throw Error('VOICE_TIMEOUT')
      await wait(60, signal)
    }
    if (!incoming) throw Error('VOICE_SILENT')
    const worklet = await canTap
    for (const line of lines) {
      signal.throwIfAborted()
      current = capture(ctx, incoming, worklet, id, signal)
      let done = false,
        problem: unknown
      void window.span.call('voiceLine', { id, text: line, cantonese }).then(
        () => {
          done = true
        },
        (e) => {
          problem = e
          done = true
        }
      )
      while (!done) {
        await wait(85, signal)
        if (done) break
        const part = current.take()
        if (part) yield part
      }
      if (problem) throw problem
      const clip = await current.finish()
      current = undefined
      signal.throwIfAborted()
      if (clip) yield clip
    }
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
