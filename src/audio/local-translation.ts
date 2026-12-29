import { app, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import { childEnvironment } from '../harness/environment'
import type { translateLines } from '../harness/translate'
import type { Pack } from '../shared/caption'

export function packFolder(target: Pack) {
  return join(app.getPath('userData'), 'models', 'bergamot', target)
}
export class OfflineTranslation {
  private worker?: UtilityProcess
  private active?: {
    lines: Map<number, string>
    result: Map<number, string>
    next: (id: number, text: string) => void
    resolve: (value: Map<number, string>) => void
    reject: (reason: Error) => void
  }
  private watchdog?: NodeJS.Timeout
  private ready = false
  constructor(
    target: Pack,
    private failure: (code: string) => void
  ) {
    const engine = app.isPackaged
      ? join(process.resourcesPath, 'bergamot')
      : join(app.getAppPath(), 'build', 'generated', 'bergamot')
    this.worker = utilityProcess.fork(
      join(__dirname, 'interpreter.js'),
      [packFolder(target), target, engine],
      {
        serviceName: 'LingoSpan translation',
        env: childEnvironment('audio'),
        stdio: 'ignore'
      }
    )
    this.watchdog = setTimeout(() => this.fail(), 45000)
    this.worker.on('exit', () => this.fail())
    this.worker.on('error', () => this.fail())
    this.worker.on('message', (msg) => {
      if (!this.worker) return
      if (msg.type === 'failure') return this.fail(msg.code)
      if (msg.type === 'ready') {
        clearTimeout(this.watchdog)
        this.ready = true
        if (this.active) this.dispatch()
        return
      }
      const job = this.active
      if (!job) return
      if (msg.type === 'line' && job.lines.has(msg.id) && !job.result.has(msg.id)) {
        job.result.set(msg.id, msg.value)
        job.next(msg.id, msg.value)
      }
      if (msg.type === 'done') {
        clearTimeout(this.watchdog)
        this.active = undefined
        job.resolve(job.result)
      }
    })
  }
  // LiveTranslations serializes requests and owns cancellation.
  translate: typeof translateLines = async (_config, lines, _instruction, signal, next) => {
    signal.throwIfAborted()
    if (!this.worker || this.active) throw new Error('LOCAL_TRANSLATION')
    return new Promise<Map<number, string>>((resolve, reject) => {
      const abort = () => this.close()
      signal.addEventListener('abort', abort, { once: true })
      this.active = {
        lines,
        result: new Map(),
        next,
        resolve: (value) => {
          signal.removeEventListener('abort', abort)
          resolve(value)
        },
        reject: (err) => {
          signal.removeEventListener('abort', abort)
          reject(err)
        }
      }
      if (this.ready) this.dispatch()
    })
  }
  private dispatch() {
    if (!this.active || !this.worker) return
    this.watchdog = setTimeout(() => this.fail(), 15000)
    try {
      this.worker.postMessage([...this.active.lines])
    } catch {
      this.fail()
    }
  }
  private fail(code = 'LOCAL_TRANSLATION') {
    if (!this.worker) return
    this.close()
    this.failure(code)
  }
  close() {
    const worker = this.worker
    this.worker = undefined
    clearTimeout(this.watchdog)
    this.active?.reject(new Error('LOCAL_TRANSLATION'))
    this.active = undefined
    worker?.kill()
  }
}
