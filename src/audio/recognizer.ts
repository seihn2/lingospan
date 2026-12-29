import { initializeASR } from './offline'
import type { Segment } from './segments'

const port = process.parentPort
async function boot() {
  const decode = await initializeASR(process.argv[2])
  port.on('message', (event: { data: Segment }) => {
    try {
      const { id, pcm, final, start, end } = event.data
      const text = decode(pcm)
      port.postMessage({ type: 'result', id, final, cue: { start, end, text } })
    } catch {
      port.postMessage({ type: 'failure', code: 'MODEL_LOAD' })
    }
  })
  port.postMessage({ type: 'ready' })
}
boot().catch((e) =>
  port.postMessage({
    type: 'failure',
    code: e.message === 'MODEL_INVALID' ? 'MODEL_INVALID' : 'MODEL_LOAD'
  })
)
