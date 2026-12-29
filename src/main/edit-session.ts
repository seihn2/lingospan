import { spawn, type ChildProcess } from 'node:child_process'
import { childEnvironment } from '../harness/environment'
import { tool } from './ocr'
import { allowPolish } from '../shared/polish'

export type EditResult = 'copy' | 'ready' | 'applied' | 'restored' | 'check'
export class EditSession {
  private child?: ChildProcess
  private timer?: NodeJS.Timeout
  private limit?: NodeJS.Timeout
  private release?: (status: string) => void
  private stage: EditResult = 'copy'
  private pending?: Promise<boolean>
  private turn = ''
  private value = ''
  private locked = false

  constructor() {
    try {
      const child = (this.child = spawn(tool(), ['--edit-selection', String(process.pid)], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
        env: childEnvironment('audio')
      }))
      this.limit = setTimeout(() => this.dispose(), 180000)
      child.once('error', () => this.dispose())
      child.once('close', () => this.dispose())
      child.stdin.on('error', () => this.dispose())
      let buffer = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        buffer += chunk
        if (buffer.length > 64) return this.dispose()
        if (buffer.includes('\n')) {
          const status = buffer.trim()
          buffer = ''
          this.release?.(status)
        }
      })
    } catch {
      this.dispose()
    }
  }
  private exchange(part: string, expect: string) {
    const pipe = this.child?.stdin
    if (!pipe?.writable || this.release) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      this.timer = setTimeout(() => this.dispose(), 3200)
      this.release = (value) => {
        clearTimeout(this.timer)
        this.release = undefined
        resolve(value === expect)
      }
      pipe.write(part + '\n')
    })
  }
  capture(text: string) {
    if (!this.pending) this.pending = this.exchange(Buffer.from(text, 'utf8').toString('base64'), 'ready')
  }
  async prepare(turn: string, original: string, answer: string) {
    if (this.locked || this.stage === 'applied' || this.stage === 'restored') return
    this.turn = turn
    this.value = ''
    this.stage = 'copy'
    if (!allowPolish(original, answer) || !(await this.pending) || !this.child || this.turn !== turn)
      return
    this.value = process.platform === 'win32' ? answer.replace(/\r?\n/g, '\r\n') : answer
    this.stage = 'ready'
  }
  async execute(turn: string, action: 'status' | 'apply' | 'undo'): Promise<EditResult> {
    if (this.turn !== turn || !this.child || this.locked) return 'copy'
    if (action === 'status') return this.stage
    if (action === 'apply' ? this.stage !== 'ready' || !this.value : this.stage !== 'applied')
      return 'copy'
    this.locked = true
    try {
      const expected = action === 'apply' ? 'applied' : 'restored'
      const ok = await this.exchange(
        action === 'apply' ? Buffer.from(this.value, 'utf8').toString('base64') : 'undo',
        expected
      )
      this.value = ''
      this.stage = ok ? expected : 'check'
      if (!ok || action === 'undo') this.dispose()
      return this.stage
    } finally {
      this.locked = false
    }
  }
  dispose() {
    clearTimeout(this.limit)
    clearTimeout(this.timer)
    this.value = ''
    const child = this.child
    this.child = undefined
    this.release?.('')
    if (child && !child.killed && child.exitCode == null) child.kill()
  }
}
