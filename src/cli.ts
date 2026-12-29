import { generateSkill, parseSkill, writeNew } from './harness/skills'
import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { version } from '../package.json'
import { availableModels, discover, runTask } from './harness'
import { transcribeWav } from './audio/offline'
import { errorCode, message } from './shared/errors'
import { actions, engines, MAX_SOURCE, type Engine, type Source, type Action } from './shared/types'
import { exportCues } from './shared/time'

const usage = [
  'LingoSpan ' + version,
  'lingospan doctor [--json]',
  'lingospan models --engine codex-app|codex-cli|agy [--json]',
  'lingospan create-skill "instructions" --out folder [--engine codex-app]',
  'lingospan ask "input" --skill path/to/SKILL.md',
  'lingospan ask "问题" [--context file.txt]',
  'lingospan translate|explain|summary|polish [text] [--target English]',
  'lingospan transcribe file.wav --model-dir path [--format srt|vtt|txt] [--json]',
  '',
  '  --engine codex-app|codex-cli|claude|agy|api    default: codex-app',
  '  --auto    route by task (default on Codex with no pinned --model)',
  '  --quick-model ID    --standard-model ID    --fixed (disable routing)',
  '  --model ID    --fast    --json    --target LANGUAGE    --context FILE',
  '  --base-url URL    --protocol chat|responses    --tools',
  '  LINGOSPAN_API_KEY / LINGOSPAN_API_BASE / LINGOSPAN_MODEL / LINGOSPAN_ENGINE',
  '  Pipe text via stdin when text arguments are omitted. --json emits JSON Lines.',
  '  WAV input: PCM signed 16-bit mono, 16 kHz. Models: tokens.txt and model.int8.onnx.'
].join('\n')

const ctrl = new AbortController()
process.once('SIGINT', () => ctrl.abort())
process.once('SIGTERM', () => ctrl.abort())
const line = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n')
async function input() {
  if (process.stdin.isTTY) return ''
  process.stdin.setEncoding('utf8')
  let s = ''
  for await (const part of process.stdin) {
    s += part
    if (s.length > MAX_SOURCE) throw new Error('LIMIT')
  }
  return s.trim()
}

async function main() {
  const {
    values: opts,
    positionals: [cmd, ...args]
  } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      engine: { type: 'string' },
      model: { type: 'string' },
      target: { type: 'string' },
      json: { type: 'boolean' },
      'model-dir': { type: 'string' },
      'base-url': { type: 'string' },
      protocol: { type: 'string' },
      auto: { type: 'boolean' },
      fixed: { type: 'boolean' },
      'quick-model': { type: 'string' },
      'standard-model': { type: 'string' },
      fast: { type: 'boolean' },
      out: { type: 'string' },
      skill: { type: 'string' },
      tools: { type: 'boolean' },
      format: { type: 'string' },
      context: { type: 'string' }
    }
  })
  if (opts.version) return console.log(version)
  if (!cmd || opts.help || cmd === 'help') return console.log(usage)
  const engine = (opts.engine || process.env.LINGOSPAN_ENGINE || 'codex-app') as Engine
  if (!engines.includes(engine)) throw new Error('USAGE')
  if (cmd === 'doctor') {
    const rows = await discover(AbortSignal.timeout(20000))
    if (opts.json) line(rows)
    else for (const r of rows) console.log(r.engine, r.found ? r.version || 'installed' : 'missing')
    return
  }
  if (cmd === 'models') {
    if (!['codex-app', 'codex-cli', 'agy'].includes(engine)) throw new Error('USAGE')
    const models = await availableModels(
      engine,
      AbortSignal.any([ctrl.signal, AbortSignal.timeout(45000)])
    )
    return opts.json ? line(models) : console.log(models.join('\n'))
  }
  if (cmd === 'transcribe') {
    const fmt = opts.format || 'srt'
    const folder = opts['model-dir'] || process.env.LINGOSPAN_MODEL_DIR
    if (!args[0] || !folder || !['srt', 'vtt', 'txt'].includes(fmt)) throw new Error('USAGE')
    const cues = await transcribeWav(resolve(args[0]), resolve(folder), ctrl.signal)
    if (opts.json) for (const c of cues) line(c)
    else console.log(exportCues(cues, fmt as 'srt' | 'txt' | 'vtt'))
    return
  }
  const model = opts.model || process.env.LINGOSPAN_MODEL
  const quick = opts['quick-model'] || '',
    standard = opts['standard-model'] || ''
  const automatic = !!(opts.auto || quick || standard)
  if (opts.fixed && automatic) throw Error('USAGE')
  const config = {
    engine,
    model,
    routing: {
      enabled: !opts.fixed && (automatic || (!model && engine.startsWith('codex'))),
      quick,
      standard
    },
    fast: opts.fast,
    target: opts.target || '简体中文',
    api:
      engine === 'api'
        ? {
            key: process.env.LINGOSPAN_API_KEY,
            baseURL: opts['base-url'] || process.env.LINGOSPAN_API_BASE || '',
            protocol: opts.protocol === 'responses' ? ('responses' as const) : ('chat' as const),
            tools: opts.tools
          }
        : undefined
  }
  if (opts.protocol && !['chat', 'responses'].includes(opts.protocol)) throw new Error('USAGE')
  if (cmd === 'create-skill') {
    if (!opts.out) throw new Error('USAGE')
    const idea = args.join(' ').trim() || (await input())
    const created = await generateSkill(config, idea, ctrl.signal)
    const folder = await writeNew(resolve(opts.out), created)
    return opts.json ? line({ name: created.name, folder }) : console.log(folder)
  }
  const skill = opts.skill ? parseSkill(await readFile(resolve(opts.skill), 'utf8')) : undefined
  const action = cmd as Action
  if (!actions.includes(action)) throw new Error('USAGE')
  let source: Source | undefined
  const raw = args.join(' ').trim() || (opts.context && action !== 'ask' ? '' : await input())
  if (opts.context) {
    const { stat } = await import('node:fs/promises')
    if ((await stat(opts.context)).size > MAX_SOURCE * 4) throw new Error('LIMIT')
    source = {
      text: await readFile(opts.context, 'utf8'),
      kind: /\.(srt|vtt)$/i.test(opts.context) ? 'captions' : 'selection'
    }
  } else if (action !== 'ask') source = { text: raw, kind: 'selection' }
  const instruction = action === 'ask' || opts.context ? raw : ''
  await runTask(
    { ...config, forcedTier: skill?.tier },
    { action, instruction, source, skill: skill?.name, history: [] },
    (text) => (opts.json ? line({ type: 'delta', text }) : process.stdout.write(text)),
    ctrl.signal,
    undefined,
    skill?.instructions
  )
  if (opts.json) line({ type: 'done' })
  else process.stdout.write('\n')
}

main().catch((err) => {
  const code =
    err.message === 'USAGE' || String(err.code || '').startsWith('ERR_PARSE_ARGS')
      ? 'USAGE'
      : errorCode(err)
  const reason = code === 'USAGE' ? usage : message(code)
  if (process.argv.includes('--json')) line({ type: 'error', code, message: reason })
  else console.error(reason)
  process.exitCode = ctrl.signal.aborted ? 130 : 1
})
