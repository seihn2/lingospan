import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { spawn } from 'node:child_process'
import { CodexStandby } from '../src/harness/codex-standby'

const config = {
  engine: 'codex-app' as const,
  model: 'base',
  target: 'English',
  fast: false,
  routing: { enabled: true, quick: '', standard: '' }
}
function fixture(idle = 30000) {
  let launches = 0,
    ends = 0,
    profile = randomUUID()
  const calls: { method: string; params: any; worker: number }[] = []
  const handles: (() => void)[] = []
  const launch = ((name: string) => {
    const worker = ++launches
    const stdin = new PassThrough(),
      stdout = new PassThrough(),
      stderr = new PassThrough()
    const cp = Object.assign(new EventEmitter(), { stdin, stdout, stderr, exitCode: 0, kill: () => true })
    const reply = (s: object) => stdout.write(JSON.stringify(s) + '\n')
    stdin.once('end', () => {
      ends++
    })
    stdin.on('data', (v) => {
      const { method, params, id } = JSON.parse(v.toString())
      calls.push({ method, params, worker })
      queueMicrotask(() => {
        const ok = (result: object) => reply({ id, result })
        if (method === 'initialize' || method === 'thread/unsubscribe') return ok({})
        if (method === 'model/list')
          return ok({ data: [{ model: 'gpt-6-luna', supportedReasoningEfforts: ['low'] }] })
        if (method === 'thread/start')
          return ok({ thread: { id: randomUUID() }, model: params.model, sandbox: { type: 'readOnly' } })
        if (method !== 'turn/start') return
        const { threadId } = params
        const turnId = randomUUID()
        const body = params.input[0].text
        const event = (method: string, p: object) => reply({ method, params: { threadId, turnId, ...p } })
        const piece = (id: string, text: string, close = true) => {
          const item = { type: 'agentMessage', id, phase: 'final_answer' }
          event('item/started', { item })
          for (const delta of text) event('item/agentMessage/delta', { delta, itemId: id })
          if (close) event('item/completed', { item: { ...item, text } })
        }
        ok({ turn: { id: turnId } })
        const respond = () => {
          event('item/started', { item: { type: 'agentMessage', id: 'fake' }, threadId: 'wrong' })
          event('item/agentMessage/delta', { itemId: 'fake', delta: 'wrong' })
          if (body === 'retry') {
            piece('partial', '我可', false)
            event('error', { willRetry: true })
            piece('actual', '我可以坐窗边吗？')
          } else if (body === 'two') {
            piece('one', '完整')
            piece('two', '完整例子')
          } else piece('ok', body)
          event('turn/completed', { turn: { id: turnId, status: 'completed' } })
        }
        if (body === 'pending') handles.push(respond)
        else respond()
      })
    })
    return cp
  }) as unknown as typeof spawn
  const pool = new CodexStandby(launch, idle, async () => ({ executable: 'test-' + profile, env: {} }))
  const prime = () => pool.prime(config)
  const request = (prompt: string, ctrl = new AbortController(), fast = false) =>
    pool.answer('codex-app', {
      prompt,
      cwd: '.',
      quick: true,
      family: 'luna',
      model: 'base',
      codexFast: fast,
      maxOutputBytes: 3000,
      signal: ctrl.signal,
      onTextDelta() {}
    })
  return {
    pool,
    prime,
    request,
    calls,
    handles,
    account() {
      profile = randomUUID()
    },
    get count() {
      return launches
    },
    get closed() {
      return ends
    }
  }
}
test('standby does not send text until a click, reuses the process but never the thread', async (t) => {
  const f = fixture()
  t.after(() => f.pool.clear())
  await f.prime()
  await f.prime()
  const turns = () => f.calls.filter((c) => c.method === 'turn/start')
  assert.equal(turns().length, 0)
  assert.equal(f.count, 1)
  assert.equal(await f.request('one'), 'one')
  assert.equal(await f.request('two'), '完整\n\n完整例子')
  assert.equal(await f.request('retry'), '我可以坐窗边吗？')
  assert.equal(f.count, 1)
  assert.equal(turns().length, 3)
  assert.equal(new Set(turns().map((c) => c.params.threadId)).size, 3)
  assert.equal(f.calls.filter((c) => c.method === 'thread/unsubscribe').length, 3)
  assert(
    f.calls
      .filter((c) => c.method === 'thread/start')
      .every(
        (c) =>
          c.params.isolatedDynamicTools &&
          c.params.ephemeral &&
          c.params.environments.length === 0 &&
          !c.params.input
      )
  )
  assert(turns().every((c) => c.params.input.length === 1 && c.params.effort === 'low'))
  f.account()
  await f.request('switch')
  assert.equal(f.count, 2)
  await f.request('new speed', undefined, true)
  assert.equal(f.count, 3)
})
test('a second click does not queue behind or cancel an active selection', async (t) => {
  const f = fixture()
  t.after(() => f.pool.clear())
  await f.prime()
  const ctrl = new AbortController()
  const busy = f.request('pending', ctrl)
  for (let n = 0; !f.handles.length && n < 100; n++) await delay(5)
  assert.equal(f.handles.length, 1)
  assert.equal(await f.request('parallel'), 'parallel')
  assert.equal(f.count, 2)
  ctrl.abort()
  await assert.rejects(busy, /abort/i)
  f.handles[0]()
  assert.equal(await f.request('next'), 'next')
  assert.equal(f.count, 3)
})
test('idle and explicit expiry discard blank threads, including on reset', async () => {
  const f = fixture(35)
  await f.prime()
  await delay(100)
  assert.equal(f.closed, 1)
  await f.prime()
  f.pool.clear()
  await delay(10)
  assert.equal(f.closed, 2)
  assert(!f.calls.some((c) => c.method === 'turn/start'))
})
