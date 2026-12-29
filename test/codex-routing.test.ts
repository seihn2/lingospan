import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { randomUUID } from 'node:crypto'
import type { spawn } from 'node:child_process'
import { streamCodexAnswer } from '../src/harness/codex'

type Request = Parameters<typeof streamCodexAnswer>[0]
type Scenario = 'ok' | 'denied' | 'partial' | 'offline' | 'missing'
function fixture(mode: Scenario = 'ok') {
  const launches: string[] = []
  const turns: Array<{ model?: string; effort?: string; serviceTier?: string }> = []
  const threads: typeof turns = []
  const listed: string[] = []
  const choices: string[] = []
  const pieces: string[] = []
  const launch = ((name: string) => {
    launches.push(name)
    const stdin = new PassThrough(),
      stdout = new PassThrough(),
      stderr = new PassThrough()
    const child = Object.assign(new EventEmitter(), {
      stdin,
      stdout,
      stderr,
      exitCode: 0,
      kill: () => true
    })
    const reply = (data: unknown) => stdout.write(JSON.stringify(data) + '\n')
    const ok = (id: number, result: object) => reply({ id, result })
    const event = (method: string, data: object) =>
      reply({ method, params: { threadId: 't', turnId: 'r', ...data } })
    stdin.on('data', (chunk) => {
      const { id, method, params } = JSON.parse(chunk.toString())
      queueMicrotask(() => {
        if (method === 'initialize') ok(id, {})
        if (method === 'model/list') {
          listed.push(name)
          if (mode === 'missing') return reply({ id, error: { message: 'method missing' } })
          ok(id, {
            data: [
              { model: 'gpt-6.1-luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
              { model: 'gpt-6.3-luna', hidden: true },
              { model: 'gpt-6-sol' },
              { model: 'gpt-7.0-sol' },
              { model: 'gpt-8-luna\ninvalid' },
              { model: 'base' }
            ]
          })
        }
        if (method === 'thread/start') {
          threads.push(params)
          return ok(id, {
            thread: { id: 't' },
            model: params.model || 'default',
            sandbox: { type: 'readOnly' }
          })
        }
        if (method === 'turn/start') {
          turns.push(params)
          if (mode === 'denied' && params.model?.includes('luna'))
            return reply({ id, error: { message: 'model_access_denied' } })
          if (mode === 'offline') return reply({ id, error: { message: 'Lost connection' } })
          ok(id, { turn: { id: 'r' } })
          event('item/started', { item: { type: 'agentMessage', id: 'a', phase: 'final_answer' } })
          event('item/agentMessage/delta', { itemId: 'a', delta: 'first' })
          if (mode === 'partial')
            return event('error', { willRetry: false, error: { message: 'model_access_denied' } })
          event('item/completed', { item: { type: 'agentMessage', id: 'a', text: 'first and last' } })
          event('turn/completed', { turn: { id: 'r', status: 'completed' } })
        }
      })
    })
    return child
  }) as unknown as typeof spawn
  const input: Request = {
    executable: randomUUID(),
    env: {},
    cwd: '.',
    prompt: 'Translate.',
    model: 'base',
    family: 'luna',
    quick: true,
    signal: AbortSignal.timeout(3000),
    maxOutputBytes: 10000,
    onTextDelta: (s) => pieces.push(s),
    onModel: (m) => choices.push(m)
  }
  const ask = (patch: Partial<Request> = {}) => streamCodexAnswer({ ...input, ...patch }, launch)
  return { ask, turns, threads, choices, pieces, listed, launches }
}
test('catalog discovery, pinned choices, low effort and Fast remain independent', async () => {
  const f = fixture()
  assert.equal(await f.ask(), 'first and last')
  assert.deepEqual(f.pieces, ['first', ' and last'])
  assert.deepEqual(f.choices, ['gpt-6.1-luna'])
  assert.equal(f.turns[0].effort, 'low')
  assert.equal(f.threads[0].serviceTier, undefined)
  await f.ask({ family: 'sol', quick: false, codexFast: true })
  assert.equal(f.turns[1].model, 'gpt-7.0-sol')
  assert.equal(f.turns[1].effort, undefined)
  assert.equal(f.threads[1].serviceTier, 'fast')
  await f.ask({ family: undefined, model: 'mine' })
  assert.equal(f.turns[2].model, 'mine')
  assert.equal(f.turns[2].effort, undefined)
  assert.equal(f.listed.length, 1)
  await f.ask({ env: { CODEX_HOME: 'separate-profile' } })
  await f.ask({ executable: 'different-codex-app' })
  assert.equal(f.listed.length, 3)
  const missing = fixture('missing')
  await missing.ask()
  assert.deepEqual(missing.choices, ['base'])
})
test('only an automatically matched model rejected before output retries on the same backend', async () => {
  const f = fixture('denied')
  await f.ask()
  assert.deepEqual(f.choices, ['gpt-6.1-luna', 'base'])
  assert.equal(new Set(f.launches).size, 1)
  await f.ask()
  assert.equal(f.launches.length, 3)
  assert.deepEqual(f.pieces, ['first', ' and last', 'first', ' and last'])
  const pinned = fixture('denied')
  await assert.rejects(pinned.ask({ family: undefined, model: 'gpt-6.1-luna' }), /MODEL_UNAVAILABLE/)
  assert.equal(pinned.launches.length, 1)
  for (const mode of ['offline', 'partial'] as const) {
    const failing = fixture(mode)
    await assert.rejects(failing.ask())
    assert.equal(failing.launches.length, 1)
    assert.deepEqual(failing.pieces, mode === 'partial' ? ['first'] : [])
  }
  const cancelled = fixture()
  await assert.rejects(cancelled.ask({ signal: AbortSignal.abort() }))
  assert.equal(cancelled.launches.length, 0)
})
