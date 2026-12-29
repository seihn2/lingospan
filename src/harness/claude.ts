import { spawn } from 'node:child_process'

function failure(info: string) {
  if (/login|log in|authen|unauthorized|api.key|oauth|token expired/i.test(info))
    return 'CLAUDE_LOGIN_REQUIRED'
  if (/rate.limit|usage.limit|quota|credit balance|overloaded/i.test(info)) return 'CLI_LIMIT'
  if (/model.*(?:access|invalid|unavailable|not found|exist)/i.test(info)) return 'CLI_MODEL_UNAVAILABLE'
  return 'CLI_FAILED'
}

export async function streamClaude(req: {
  cwd: string
  executable: string
  env: NodeJS.ProcessEnv
  signal: AbortSignal
  prompt: string
  model?: string
  emit: (part: string) => void
}) {
  req.signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const args = [
      '--print',
      '--verbose',
      '--output-format',
      'stream-json',
      '--include-partial-messages',
      '--safe-mode',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      '--disable-slash-commands',
      '--tools',
      '',
      '--max-turns',
      '1',
      '--system-prompt',
      'Answer only from the question and supplied content. Do not call any tools.',
      ...(req.model ? ['--model', req.model] : [])
    ]
    const child = spawn(req.executable, args, {
      cwd: req.cwd,
      env: req.env,
      windowsHide: true,
      stdio: 'pipe'
    })
    let closed = false,
      emitted = false,
      buffer = '',
      last = '',
      error = ''
    function finish(err?: unknown) {
      if (closed) return
      closed = true
      req.signal.removeEventListener('abort', cancel)
      if (child.exitCode === null) child.kill()
      if (err) reject(err)
      else resolve()
    }
    const cancel = () => finish(req.signal.reason)
    req.signal.addEventListener('abort', cancel, { once: true })
    child.once('error', () => finish(new Error('CLI_MISSING')))
    child.stdin.on('error', () => finish(new Error('CLI_FAILED')))
    child.once('close', () => finish(new Error(failure(error))))
    child.stderr.setEncoding('utf8').on('data', (s: string) => {
      error = (error + s).slice(-4000)
    })
    child.stdout.setEncoding('utf8').on('data', (s: string) => {
      if (closed) return
      buffer += s
      if (buffer.length > 2_000_000) return finish(new Error('LIMIT'))
      try {
        for (let i; !closed && (i = buffer.indexOf('\n')) >= 0;) {
          const line = buffer.slice(0, i)
          buffer = buffer.slice(i + 1)
          if (!line.trim()) continue
          const row = JSON.parse(line)
          if (row.type === 'stream_event') {
            const event = row.event
            if (event?.type === 'content_block_start' && event.content_block?.type === 'tool_use')
              throw new Error('CLI_FAILED')
            if (event?.delta?.type === 'text_delta' && event.delta.text) {
              req.emit(event.delta.text)
              emitted = true
            }
          } else if (row.type === 'assistant') {
            if (row.error) return finish(new Error(failure(String(row.error))))
            last = (row.message?.content || [])
              .filter((c: any) => c.type === 'text')
              .map((c: any) => c.text)
              .join('')
          } else if (row.type === 'result') {
            if (row.is_error || row.subtype !== 'success')
              return finish(new Error(failure([error, row.result, row.errors].join(' '))))
            if (!emitted) req.emit(row.result || last)
            return finish()
          }
        }
      } catch (e) {
        finish(e instanceof SyntaxError ? new Error('CLI_FAILED') : e)
      }
    })
    child.stdin.end(req.prompt)
  })
}
