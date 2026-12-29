import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { version as desktopVersion } from '../../package.json'

export type CodexBin = { executable: string; env: NodeJS.ProcessEnv; cwd: string }
type Pending = {
  resolve: (value: any) => void
  reject: (e: Error) => void
  accept?: (value: any) => void
}
type Subscriber = { receive: (method: string, params: any) => void; fail: (error: Error) => void }

export function codexFailure(detail: string) {
  if (
    /(?:model_not_found|model_not_supported|model_access_denied)|\bmodel\b[^\r\n]{0,140}\b(?:not supported|not available|does not exist)\b/i.test(
      detail
    )
  )
    return new Error('CLI_MODEL_UNAVAILABLE')
  if (/\b(?:not logged in|authentication required|token refresh failed|unauthorized)\b/i.test(detail))
    return new Error('CODEX_LOGIN_REQUIRED')
  return new Error('CLI_FAILED')
}

// One private stdio channel. Never listen on a network port or accept tool
// requests. A channel may have several *successive* independent threads.
export class CodexChannel {
  private readonly child: ChildProcessWithoutNullStreams
  private seq = 0
  private pending = new Map<number, Pending>()
  private listener?: Subscriber
  private buffer = ''
  private failure?: Error
  readonly ready: Promise<void>
  get closed() {
    return !!this.failure
  }

  constructor(
    readonly bin: CodexBin,
    launch: typeof spawn = spawn
  ) {
    const { executable, cwd, env } = bin
    const child = (this.child = launch(
      executable,
      [
        'app-server',
        '--listen',
        'stdio://',
        '-c',
        'forced_login_method="chatgpt"',
        ...[
          'shell_tool',
          'shell_snapshot',
          'view_image',
          'skill_search',
          'apps',
          'plugins',
          'multi_agent',
          'multi_agent_v2',
          'hooks'
        ].flatMap((f) => ['--disable', f]),
        ...(process.platform === 'win32'
          ? ['--enable', 'respect_system_proxy', '--enable', 'system_proxy_fallback']
          : []),
        ...[
          'model_provider="openai"',
          'approval_policy="never"',
          'sandbox_mode="read-only"',
          'web_search="disabled"',
          'mcp_servers={}',
          'project_doc_max_bytes=0',
          'history.persistence="none"',
          'thread_unload_delay_secs=1',
          'features.memories=false'
        ].flatMap((c) => ['-c', c])
      ],

      { cwd, env, windowsHide: true, stdio: 'pipe' }
    ))
    child.once('error', (e: NodeJS.ErrnoException) =>
      this.close(e.code === 'ENOENT' ? new Error('CLI_MISSING') : codexFailure(''))
    )
    child.once('close', () => this.close(codexFailure('')))
    child.stdin.on('error', () => this.close(codexFailure('')))
    child.stdout.on('error', () => this.close(codexFailure('')))
    child.stderr.resume()
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      if (this.closed) return
      this.buffer += part
      if (this.buffer.length > 4 * 1024 * 1024) return this.close(codexFailure(''))
      try {
        let end: number
        while (!this.closed && (end = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, end)
          this.buffer = this.buffer.slice(end + 1)
          if (line.trim()) this.read(JSON.parse(line))
        }
      } catch {
        this.close(codexFailure(''))
      }
    })
    this.ready = this.call('initialize', {
      clientInfo: { name: 'lingospan', version: desktopVersion },
      capabilities: { experimentalApi: true }
    }).then(() => {
      this.send({ method: 'initialized' })
    })
  }

  private send(message: object) {
    if (this.closed || !this.child.stdin.writable) throw this.failure ?? codexFailure('')
    this.child.stdin.write(JSON.stringify(message) + '\n')
  }
  call(method: string, params: object, accept?: Pending['accept']): Promise<any> {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure)
      const id = ++this.seq
      this.pending.set(id, { resolve, reject, accept })
      try {
        this.send({ id, method, params })
      } catch {
        this.close(codexFailure(''))
      }
    })
  }
  private read({ id, method, params, result, error }: any) {
    if (method && id != null) throw codexFailure('')
    if (id != null) {
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      if (error) return p.reject(codexFailure(String(error.message)))
      try {
        // A delta may be the next line of this very stdout chunk.
        p.accept?.(result)
        p.resolve(result)
      } catch {
        p.reject(codexFailure(''))
      }
    } else if (typeof method === 'string') this.listener?.receive(method, params)
  }
  subscribe(sub: Subscriber) {
    if (this.failure) throw this.failure
    if (this.listener) throw new Error('BUSY')
    this.listener = sub
    return () => {
      if (this.listener === sub) this.listener = undefined
    }
  }
  close(error?: Error) {
    if (this.closed) return
    this.failure = error ?? codexFailure('')
    this.buffer = ''
    for (const p of this.pending.values()) p.reject(this.failure)
    this.pending.clear()
    this.listener?.fail(this.failure)
    this.listener = undefined
    const child = this.child
    child.stdin.end()
    if (error) child.kill()
    else if (child.exitCode === null) {
      const grace = setTimeout(() => {
        if (child.exitCode === null) child.kill()
      }, 1500)
      grace.unref()
      child.once('close', () => clearTimeout(grace))
    }
  }
}
