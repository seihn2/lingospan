import { classify, selectRoute } from '../shared/routing'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerWithAgyCli, agyExecutable, inspectAgyCli } from './agy'
import { versionOf, runtime, claudeAuth } from './environment'
import type { CodexStandby } from './codex-standby'
import { streamCodexAnswer } from './codex'
import { streamClaude } from './claude'
import { streamApi } from './api'
import { boundedOutput, prepareTask } from './context'
import { errorCode } from '../shared/errors'
import { engines, type BackendStatus, type Engine, type RuntimeConfig, type Task } from '../shared/types'

export async function discover(signal: AbortSignal): Promise<BackendStatus[]> {
  return Promise.all(
    engines
      .filter((e) => e !== 'api')
      .map(async (engine) => {
        try {
          // Discovery never launches Antigravity. Only an explicit probe or a task
          // creates an ACP connection, including its per-launch proxy guard.
          if (engine === 'agy') return { engine, found: !!(await agyExecutable()) }
          const [version, login] = await Promise.all([
            versionOf(engine, signal),
            engine === 'claude' ? claudeAuth(signal) : undefined
          ])
          return {
            engine,
            found: true,
            version,
            error: login === false ? 'CLAUDE_LOGIN_REQUIRED' : undefined
          }
        } catch (e) {
          return { engine, found: false, error: errorCode(e, 'CLI_MISSING') }
        }
      })
  )
}

async function scratch<T>(use: (cwd: string) => Promise<T>) {
  const cwd = await mkdtemp(join(tmpdir(), 'lingospan-'))
  try {
    return await use(cwd)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }).catch(() => {})
  }
}

export async function availableModels(engine: Engine, signal: AbortSignal): Promise<string[]> {
  if (engine === 'agy') {
    const info = await inspectAgyCli(signal)
    if (!info.installed) throw new Error('CLI_MISSING')
    if (info.error) throw new Error(info.error)
    return info.models || []
  }
  if (engine !== 'codex-app' && engine !== 'codex-cli') return []
  return scratch(async (cwd) => {
    const bin = await runtime(engine, signal)
    const raw = await streamCodexAnswer({
      ...bin,
      cwd,
      signal,
      prompt: '',
      listModels: true,
      maxOutputBytes: 8192,
      onTextDelta() {}
    })
    return JSON.parse(raw) as string[]
  })
}

export async function runTask(
  config: RuntimeConfig,
  task: Task,
  emit: (s: string) => void,
  cancel: AbortSignal,
  transport?: typeof fetch,
  skillInstructions?: string,
  standby?: CodexStandby
) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(150000)])
  signal.throwIfAborted()
  if (task.skill && !skillInstructions) throw new Error('INVALID_SKILL')
  const prepared = prepareTask(task, config.target, skillInstructions)
  const output = boundedOutput(emit)
  const { tier, model, family } = selectRoute(config, task, skillInstructions)
  if (!config.engine.startsWith('codex')) config.onModel?.(model || '', tier)
  if (model && (model.length > 160 || /[\r\n\0]/.test(model) || model.startsWith('-')))
    throw new Error('CLI_MODEL_UNAVAILABLE')
  try {
    if (config.engine === 'api') {
      await streamApi({ ...config, model }, prepared, signal, output.push, transport)
    } else {
      await scratch(async (cwd) => {
        const prompt = prepared.rules + '\n\n' + prepared.prompt
        const req = { cwd, model, prompt, signal, onTextDelta: output.push }
        switch (config.engine) {
          case 'agy':
            return void (await answerWithAgyCli(req))
          case 'claude':
            if ((await claudeAuth(signal)) === false) throw new Error('CLAUDE_LOGIN_REQUIRED')
            return streamClaude({ ...req, ...(await runtime('claude', signal)), emit: output.push })
          case 'codex-app':
          case 'codex-cli': {
            const options = {
              ...req,
              codexFast: config.fast,
              family,
              quick: tier === 'quick',
              onModel: (actual: string) => config.onModel?.(actual, tier),
              maxOutputBytes: 720000
            }
            if (standby && (options.quick || (!config.routing?.enabled && classify(task) === 'quick')))
              await standby.answer(config.engine, options)
            else await streamCodexAnswer({ ...options, ...(await runtime(config.engine, signal)) })
            break
          }
        }
      })
    }
    signal.throwIfAborted()
    return output.finish()
  } catch (e) {
    signal.throwIfAborted()
    throw new Error(errorCode(e, config.engine === 'api' ? 'API_FAILED' : 'CLI_FAILED'))
  }
}
