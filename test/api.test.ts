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

test('native Chat audio is collected once from real SDK raw chunks, without a second speech request', async () => {
  const chunks: import('../src/shared/answer').ReplyAsset[] = []
  let calls = 0
  const audio = {
    ...config,
    api: { ...config.api!, receiveAudio: true },
    onMedia: (parts: typeof chunks) => chunks.push(...parts)
  }
  const answer = await runTask(
    audio,
    task,
    () => {},
    signal(),
    async (_, init) => {
      calls++
      const body = JSON.parse(String(init?.body))
      assert.deepEqual(body.modalities, ['text', 'audio'])
      assert.equal(body.audio.format, 'pcm16')
      return sse([
        chunk({ role: 'assistant', audio: { id: 'a', transcript: '今' } }),
        chunk({ audio: { data: 'AQIDBA==' } }),
        chunk({ audio: { data: 'BQYHCA==', transcript: '日' } }),
        chunk({}, 'stop')
      ])
    }
  )
  assert.equal(calls, 1)
  assert.equal(answer, '今日')
  assert.equal(chunks.length, 1)
  const clip = chunks[0]
  assert.equal(clip.kind, 'audio')
  assert.equal(clip.whole, true)
  assert.equal(Buffer.from(clip.bytes).toString('ascii', 0, 4), 'RIFF')
  assert.deepEqual([...clip.bytes.slice(44)], [1, 2, 3, 4, 5, 6, 7, 8])
})
test('receiving optional attachments does not enable extra modalities for normal chat', async () => {
  const audio = { ...config, onMedia: () => assert.fail('no media') }
  const result = await runTask(
    audio,
    task,
    () => {},
    signal(),
    async (_, init) => {
      assert.equal(JSON.parse(String(init?.body)).modalities, undefined)
      return sse([chunk({ content: '你好', audio: { data: 'invalid $' } }), chunk({}, 'stop')])
    }
  )
  assert.equal(result, '你好')
})

test('text on both sides of typed inline audio keeps its position and does not re-send media', async () => {
  const parts: import('../src/shared/answer').ReplyAsset[] = []
  const setup = { ...config, onMedia: (media: typeof parts) => parts.push(...media) }
  const answer = await runTask(
    setup,
    task,
    () => {},
    signal(),
    async (_, init) => {
      assert.equal(JSON.parse(String(init?.body)).audio, undefined)
      return sse([
        chunk({ content: '先聽這一句。' }),
        chunk({ audio: { id: 'a', data: 'AQIDBA==', transcript: '早晨' } }),
        chunk({ content: '再聽第二句。' }),
        chunk({ audio: { id: 'b', data: 'BQYHCA==', transcript: '多謝' } }),
        chunk({ content: '結束。' }),
        chunk({}, 'stop')
      ])
    }
  )
  assert.equal(answer, '先聽這一句。再聽第二句。結束。')
  assert.deepEqual(
    parts.map((p) => p.kind === 'audio' && [p.offset, p.transcript, p.whole]),
    [
      [6, '早晨', false],
      [12, '多謝', false]
    ]
  )
})
test('Responses preserves generated images and typed audio in text through SDK raw chunks', async () => {
  const attachments: import('../src/shared/answer').ReplyAsset[] = []
  const setup: RuntimeConfig = {
    ...config,
    api: { ...config.api!, protocol: 'responses' },
    onMedia: (parts) => attachments.push(...parts)
  }
  const item = { id: 'msg_1', type: 'message', role: 'assistant', content: [] }
  const part = { output_index: 0, content_index: 0, item_id: 'msg_1' }
  const answer = await runTask(
    setup,
    task,
    () => {},
    signal(),
    async () => {
      return sse([
        { type: 'response.created', response: { id: 'r', created_at: 100, model: 'sample' } },
        { type: 'response.output_item.added', output_index: 0, item },
        { type: 'response.output_text.delta', ...part, delta: '先看圖。' },
        {
          type: 'response.output_item.done',
          output_index: 1,
          item: { type: 'image_generation_call', id: 'ig_1', status: 'completed', result: 'iVBORw0KGgo=' }
        },
        { type: 'response.output_text.delta', ...part, delta: '再聽。' },
        { type: 'response.audio.delta', ...part, content_index: 1, delta: 'AQIDBA==' },
        { type: 'response.audio_transcript.delta', ...part, content_index: 1, delta: '早晨' },
        { type: 'response.output_text.delta', ...part, delta: '結束。' },
        { type: 'response.output_item.done', output_index: 0, item },
        {
          type: 'response.completed',
          response: { id: 'r', status: 'completed', usage: { input_tokens: 5, output_tokens: 1 } }
        }
      ])
    }
  )
  assert.equal(answer, '先看圖。再聽。結束。')
  assert.deepEqual(
    attachments.map((p) => [p.kind, p.offset]),
    [
      ['image', 4],
      ['audio', 7]
    ]
  )
})

test('unplayable audio retains the model transcript without fabricating a recording', async () => {
  const setup = { ...config, onMedia: () => assert.fail('malformed media') }
  const result = await runTask(
    setup,
    task,
    () => {},
    signal(),
    async () =>
      sse([
        chunk({ audio: { data: '!notBase64!', transcript: '文字' } }),
        chunk({ audio: { transcript: '仍在' } }),
        chunk({}, 'stop')
      ])
  )
  assert.equal(result, '文字仍在')
})
