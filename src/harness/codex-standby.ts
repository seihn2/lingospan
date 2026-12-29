import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { CodexChannel, type CodexBin } from './codex-channel'
import {
  prepareCodexThread,
  streamCodexAnswer,
  type CodexSettings,
  type CodexStreamRequest,
  type StandbyFrame
} from './codex'
import { runtime } from './environment'
import { selectRoute } from '../shared/routing'
import type { RuntimeConfig } from '../shared/types'

type Engine = 'codex-app' | 'codex-cli'
type Bin = Omit<CodexBin, 'cwd'>
type Work = Omit<CodexStreamRequest, 'executable' | 'env'>
type Slot = {
  key: string
  bin: CodexBin
  settings: CodexSettings
  link: CodexChannel
  frame: StandbyFrame
  spare?: StandbyFrame
  busy: boolean
  timer?: NodeJS.Timeout
  count: number
  retired: boolean
}
async function identity(bin: Bin) {
  // Detect account, executable, configuration and proxy changes without
  // reading credentials or writing any of these values to disk.
  const home = bin.env.CODEX_HOME || join(homedir(), '.codex')
  const stamps = await Promise.all(
    [bin.executable, join(home, 'config.toml'), join(home, 'auth.json')].map((file) =>
      stat(file).then(
        (s) => [s.mtimeMs, s.size, s.ino],
        () => null
      )
    )
  )
  return createHash('sha256')
    .update(JSON.stringify([bin, stamps]))
    .digest('hex')
}
const discard = (cwd: string) =>
  void rm(cwd, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {})

// Desktop only. One standby process with up to two blank threads. No background turns,
// context reuse, retries of submitted work or waiting behind an active answer.
export class CodexStandby {
  private slot?: Slot
  private preparing?: { engine: Engine; work: Promise<Bin> }
  private epoch = 0
  constructor(
    private launch: typeof spawn = spawn,
    private idleMs = 120000,
    private resolveBin: (engine: Engine, s: AbortSignal) => Promise<Bin> = runtime
  ) {}
  clear() {
    this.epoch++
    this.preparing = undefined
    if (this.slot) this.retire(this.slot)
  }
  private retire(s: Slot) {
    if (this.slot === s) this.slot = undefined
    clearTimeout(s.timer)
    if (s.busy || s.retired) return
    s.retired = true
    s.link.close()
    discard(s.bin.cwd)
  }
  private blank(s: Slot) {
    const frame: StandbyFrame = {
      link: s.link,
      ready: prepareCodexThread(s.link, s.settings, (model) => {
        frame.chosen = model
      })
    }
    return frame
  }
  private next(s: Slot) {
    const frame = (s.frame = s.spare ?? this.blank(s))
    s.spare = undefined
    // Keep the next selection independent even for back-to-back clicks.
    // A second empty thread shares this same process and idle deadline.
    void frame.ready.then(
      () => {
        if (this.slot !== s || s.link.closed || s.frame !== frame) return
        const spare = (s.spare = this.blank(s))
        void spare.ready.catch(() => {
          if (s.spare === spare) s.spare = undefined
        })
      },
      () => {}
    )
    s.timer = setTimeout(() => this.retire(s), this.idleMs)
    s.timer.unref()
    // A speculative failure must not become an unhandled rejection.
    void frame.ready.catch(() => {
      if (!s.busy) this.retire(s)
    })
  }
  private open(engine: Engine, bin: Bin, settings: CodexSettings) {
    const key = JSON.stringify([engine, settings])
    const prev = this.slot
    if (prev) {
      if (prev.busy) return
      if (prev.key === key && !prev.link.closed) return prev
      this.retire(prev)
    }
    const cwd = mkdtempSync(join(tmpdir(), 'lingospan-quick-'))
    try {
      const here = { ...bin, cwd }
      const link = new CodexChannel(here, this.launch)
      const s: Slot = {
        key,
        bin: here,
        settings,
        link,
        frame: undefined!,
        count: 0,
        busy: false,
        retired: false
      }
      this.slot = s
      this.next(s)
      return s
    } catch (e) {
      discard(cwd)
      throw e
    }
  }
  async prime(config: RuntimeConfig) {
    const { engine } = config
    if ((engine !== 'codex-app' && engine !== 'codex-cli') || this.preparing || this.slot?.busy) return
    const { model, family, tier } = selectRoute(config, {
      action: 'translate',
      instruction: '',
      history: []
    })
    const token = this.epoch
    const pre = { engine, work: this.resolveBin(engine, AbortSignal.timeout(16000)) }
    this.preparing = pre
    try {
      const bin = await pre.work
      const profile = await identity(bin)
      if (this.epoch !== token) return
      const slot = this.open(engine, bin, {
        model,
        family,
        quick: tier === 'quick',
        codexFast: config.fast,
        profile
      })
      await slot?.frame.ready
    } catch {
      /* A click will retry discovery and show a useful error. */
    } finally {
      if (this.preparing === pre) this.preparing = undefined
    }
  }
  async answer(engine: Engine, req: Work) {
    req.signal.throwIfAborted()
    const token = this.epoch
    const bin = await (this.preparing?.engine === engine
      ? this.preparing.work
      : this.resolveBin(engine, req.signal))
    const profile = await identity(bin)
    req.signal.throwIfAborted()
    const { model, family, quick, codexFast } = req
    const settings = { model, family, quick, codexFast, profile }
    const fresh = () => streamCodexAnswer({ ...req, ...bin, profile }, this.launch)
    if (this.epoch !== token || req.listModels) return fresh()
    const slot = this.open(engine, bin, settings)
    if (!slot) return fresh()
    const { frame, link } = slot
    slot.busy = true
    clearTimeout(slot.timer)
    let success = false
    try {
      const answer = await streamCodexAnswer({ ...req, ...slot.bin, profile }, this.launch, frame)
      success = true
      return answer
    } finally {
      slot.busy = false
      if (!success || link.closed || this.slot !== slot || ++slot.count >= 24) this.retire(slot)
      else this.next(slot)
    }
  }
}
