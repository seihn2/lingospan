import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { JapaneseResult } from '../shared/japanese'
export class Lexicon {
  private worker?: Worker
  private serial = 0
  private requests = new Map<
    number,
    { resolve: (r: JapaneseResult) => void; reject: (e: Error) => void }
  >()
  private timer?: NodeJS.Timeout
  constructor(private folder: string) {}
  close() {
    clearTimeout(this.timer)
    const w = this.worker
    this.worker = undefined
    for (const request of this.requests.values()) request.reject(new Error('LEXICON'))
    this.requests.clear()
    if (w) void w.terminate()
  }
  async lookup(text: string): Promise<JapaneseResult> {
    if (this.requests.size >= 3) throw Error('BUSY')
    if (!this.worker) {
      const w = new Worker(join(__dirname, 'lexicon.js'), { workerData: this.folder })
      this.worker = w
      const stop = () => {
        if (w === this.worker) this.close()
      }
      w.on('error', stop)
      w.on('exit', stop)
      w.on('message', ({ id, result }) => {
        if (w !== this.worker) return
        const entry = this.requests.get(id)
        this.requests.delete(id)
        if (result) entry?.resolve(result)
        else entry?.reject(new Error('LEXICON'))
        if (!this.requests.size) {
          clearTimeout(this.timer)
          this.timer = setTimeout(stop, 45000)
          this.timer.unref()
        }
      })
      w.unref()
    }
    const id = ++this.serial
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.close(), 15000)
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject })
      this.worker!.postMessage({ id, text })
    })
  }
}
