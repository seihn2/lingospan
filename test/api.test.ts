import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeURL } from '../src/harness/api'
import { runTask } from '../src/harness'
import { translateLines } from '../src/harness/translate'
import { randomUUID } from 'node:crypto'
import type { RuntimeConfig, Task } from '../src/shared/types'

const key = randomUUID()
const config: RuntimeConfig = {
  engine: 'api',
  target: 'English',
  model: 'sample',
  api: { baseURL: 'http://localhost:1234/v1', protocol: 'chat', key }
}
const task: Task = { action: 'ask', instruction: 'What is the word?', history: [] }
const signal = () => new AbortController().signal
const sse = (rows: unknown[]) =>
  new Response(rows.map((row) => 'data: ' + JSON.stringify(row) + '\n\n').join('') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' }
  })
const chunk = (delta: object, finish_reason: string | null = null) => ({
  id: 'a',
  created: 0,
  model: 'sample',
  object: 'chat.completion.chunk',
  choices: [{ index: 0, delta, finish_reason }]
})

test('normalize provider endpoints and reject credentials or cleartext remote traffic', () => {
  for (const path of ['/', '/chat/completions', '/responses/'])
    assert.equal(normalizeURL('https://example.org/v1' + path), 'https://example.org/v1')
  assert.equal(normalizeURL('http://[::1]:8080/'), 'http://[::1]:8080')
  for (const url of [
    'http://example.org',
    'http://localhost.example.org',
    'https://a:b@example.org',
    'file:///tmp',
    'https://example.org?q=secret',
    'https://example.org#foo'
  ]) {
    assert.throws(() => normalizeURL(url), /API_ORIGIN/)
  }
})

test('Chat Completions streams, uses authorization only in headers and refuses redirects', async () => {
  const words: string[] = []
  const out = await runTask(
    config,
    task,
    (v) => words.push(v),
    signal(),
    async (url, init) => {
      assert.equal(String(url), 'http://localhost:1234/v1/chat/completions')
      assert.equal(init?.redirect, 'error')
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + key)
      assert(!String(init?.body).includes(key))
      const body = JSON.parse(String(init?.body))
      assert(body.stream)
      assert.equal(body.tools, undefined)
      return sse([chunk({ content: 'one' }), chunk({ content: ' two' }), chunk({}, 'stop')])
    }
  )
  assert.equal(out, 'one two')
  assert.deepEqual(words, ['one', ' two'])
})

test('Responses supports SSE output using the same harness', async () => {
  const responses: RuntimeConfig = { ...config, api: { ...config.api!, protocol: 'responses' } }
  const out = await runTask(
    responses,
    task,
    () => {},
    signal(),
    async (url, init) => {
      assert(String(url).endsWith('/responses'))
      assert(String(init?.body).includes(task.instruction))
      const item = { id: 'msg_1', type: 'message', role: 'assistant', content: [] }
      return sse([
        { type: 'response.created', response: { id: 'r', created_at: 100, model: 'sample' } },
        { type: 'response.output_item.added', output_index: 0, item },
        {
          type: 'response.output_text.delta',
          output_index: 0,
          content_index: 0,
          item_id: 'msg_1',
          delta: 'Hello'
        },
        { type: 'response.output_item.done', output_index: 0, item },
        {
          type: 'response.completed',
          response: { id: 'r', status: 'completed', usage: { input_tokens: 5, output_tokens: 1 } }
        }
      ])
    }
  )
  assert.equal(out, 'Hello')
})

test('caption agent limits tools to the explicit attachment, not arbitrary resources', async () => {
  const toolConfig = { ...config, api: { ...config.api!, tools: true } }
  const source = { kind: 'captions' as const, text: '[00:01] Birds migrate.\n[00:07] They fly south.' }
  let calls = 0
  const out = await runTask(
    toolConfig,
    { ...task, source },
    () => {},
    signal(),
    async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      ++calls
      assert.deepEqual(
        body.tools.map((t: any) => t.function.name),
        ['findCaption']
      )
      if (calls === 1)
        return sse([
          chunk({
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'lookup',
                type: 'function',
                function: { name: 'findCaption', arguments: '{"phrase":"birds"}' }
              }
            ]
          }),
          chunk({}, 'tool_calls')
        ])
      assert.equal(body.messages.at(-1).role, 'tool')
      assert(body.messages.at(-1).content.includes('fly south'))
      return sse([chunk({ content: 'South.' }), chunk({}, 'stop')])
    }
  )
  assert.equal(calls, 2)
  assert.equal(out, 'South.')
})

test('map provider failure codes without returning raw prompts or key', async (t) => {
  const stderr = t.mock.method(console, 'error', () => {})

  for (const [status, code] of [
    [400, 'API_BAD_REQUEST'],
    [401, 'API_KEY'],
    [403, 'API_KEY'],
    [404, 'API_NOT_FOUND'],
    [429, 'CLI_LIMIT'],
    [502, 'API_FAILED']
  ] as const) {
    await assert.rejects(
      runTask(
        config,
        task,
        () => {},
        signal(),
        async () =>
          new Response(JSON.stringify({ error: { message: key } }), {
            status,
            headers: { 'content-type': 'application/json' }
          })
      ),
      { message: code }
    )
  }
  await assert.rejects(
    runTask(
      config,
      task,
      () => {},
      AbortSignal.abort(),
      async () => {
        throw new Error('should not call')
      }
    ),
    { name: 'AbortError' }
  )
  assert.equal(stderr.mock.calls.length, 0, 'provider errors must not reach stderr')
})

test('screen and subtitle requests carry only text rows, support reordered answers and fail safely', async () => {
  const lines = new Map([
    [0, 'cat'],
    [1, 'bird']
  ])
  const result = await translateLines(
    config,
    lines,
    'Keep names.',
    signal(),
    () => {},
    async (_url, init) => {
      const body = String(init?.body)
      assert(body.includes('Keep names.'))
      assert(!body.includes('base64'))
      return sse([chunk({ content: '1|Bird\n0' }), chunk({ content: '|Cat' }), chunk({}, 'stop')])
    }
  )
  assert.equal(result.get(0), 'Cat')
  await assert.rejects(
    translateLines(
      config,
      lines,
      '',
      signal(),
      () => {},
      async () => sse([chunk({ content: 'unnumbered' }), chunk({}, 'stop')])
    ),
    /TRANSLATION_FORMAT/
  )
})
