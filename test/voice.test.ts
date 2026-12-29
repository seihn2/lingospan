import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { CodexReader } from '../src/harness/codex-reader'
import type { CodexChannel } from '../src/harness/codex-channel'
import { matchesReading, spokenKey, passages, maxLine, maxRead, audioOnlySdp } from '../src/shared/voice'
import { readingBlocks, spokenAnswer } from '../src/shared/jyutping'
import { AnswerParts } from '../src/harness/answer-parts'

const original = '今天天氣不錯，我們一起去散步吧。'
const phrase = '今日天氣幾好，我哋一齊去散步啦。'
const jyut = 'gam1 jat6 tin1 hei3 gei2 hou2, ngo5 dei6 jat1 cai4 heoi3 saan3 bou6 laa1'
const entry = [original, phrase, jyut].join('\n')
test('Cantonese three-line answers, plain pairs, multiple sentences and code examples stay distinct', () => {
  assert.deepEqual(readingBlocks(entry), [{ kind: 'jyutping', formal: original, phrase, tones: jyut }])
  const pair = '**' + phrase + '**\n粵拼：' + jyut
  assert.equal(readingBlocks(pair)[0].kind, 'jyutping')
  assert.deepEqual(spokenAnswer(entry + '\n\n' + entry), {
    text: phrase + '\n' + phrase,
    cantonese: true
  })
  assert.equal(readingBlocks('```text\n' + entry + '\n```')[0].kind, 'text')
  assert.equal(readingBlocks(original + '\n' + phrase + '\n一段普通的说明。')[0].kind, 'text')
  assert.equal(readingBlocks('以下是表格\n| 今天 | 今日 |\n| --- | --- |').length, 1)
  assert.equal(spokenAnswer('**Hello** [there](https://example.invalid/image).').text, 'Hello there.')
})
test('reading checks ignore width and punctuation only, do not accept conversational responses', () => {
  assert(matchesReading(phrase, '今日天氣幾好, 我哋一齊去散步啦!'))
  assert(!matchesReading(phrase, '好啊，想去邊度？'))
  assert(!matchesReading('I can', 'I cannot.'))
  assert(!matchesReading('...', '?'))
  const sample = '長句🙂'.repeat(maxLine) + '。\nThe last sentence.'
  const parts = passages(sample)
  assert(parts.length > 1)
  assert(parts.every((s) => s.length <= maxLine && !/[\uD800-\uDBFF]$/u.test(s)))
  assert.equal(spokenKey(parts.join('')), spokenKey(sample))
  assert.throws(() => passages('x'.repeat(maxRead + 1)), /VOICE_LONG/)
})
const offer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
const id = randomUUID()
function simulated(mode: 'ok' | 'wrong' | 'handoff' | 'silent' | 'separate' | 'unsafe' | 'wrong-final') {
  const list: { method: string; params: any }[] = []
  let handler: (m: string, p: any) => void,
    closed = false
  function event(method: string, p: object = {}) {
    handler('thread/realtime/' + method, { threadId: 'thread', ...p })
  }
  const channel = {
    ready: Promise.resolve(),
    subscribe(sub: { receive: typeof handler }) {
      handler = sub.receive
    },
    close() {
      closed = true
    },
    async call(method: string, params: any) {
      list.push({ method, params })
      if (method === 'thread/start')
        return {
          thread: { id: 'thread' },
          sandbox: { type: mode === 'unsafe' ? 'dangerFullAccess' : 'readOnly' }
        }
      if (method === 'thread/realtime/start') event('sdp', { sdp: offer })
      if (method === 'thread/realtime/appendText') {
        if (mode === 'silent') return
        if (mode === 'handoff')
          return handler('turn/started', { threadId: 'thread', turn: { id: 'turn' } })
        if (mode === 'separate')
          event('transcript/done', { threadId: 'other', role: 'assistant', text: 'not mine' })
        for (const delta of mode === 'wrong' ? ['唔係呢句'] : [phrase.slice(0, 6), phrase.slice(6)])
          event('transcript/delta', { role: 'assistant', delta })
        event('transcript/done', {
          role: 'assistant',
          text: mode === 'wrong-final' ? '換個話題。' : phrase
        })
      }
    }
  }
  const reader = new CodexReader(
    async () => ({ executable: 'test', env: {} }),
    () => channel as unknown as CodexChannel
  )
  return {
    reader,
    list,
    closed: () => closed,
    begin: () => reader.begin('quick', { engine: 'codex-cli', id, offer })
  }
}
test('native read aloud sends only the requested text on a click, validates progress and owns its channel', async () => {
  assert(audioOnlySdp(offer))
  assert(!audioOnlySdp(offer + 'm=video 9 RTP 56'))
  assert(!audioOnlySdp(offer + '\0'))
  const f = simulated('separate')
  assert.equal(await f.begin(), offer)
  assert.equal(f.list.length, 2)
  assert.equal(f.list[0].params.ephemeral, true)
  assert.equal(f.list[1].params.includeStartupContext, false)
  assert.equal(f.list[1].params.clientManagedHandoffs, true)
  assert(!JSON.stringify(f.list).includes(phrase))
  const data = { id, cantonese: true, text: phrase }
  await assert.rejects(f.reader.line('desk', data), /VOICE_UNAVAILABLE/)
  let matched = 0
  await f.reader.line('quick', data, (k) => {
    assert.equal(k, id)
    matched++
  })
  assert.equal(matched, 2)
  assert.match(f.list[2].params.text, /Hong Kong Cantonese/)
  assert(f.list[2].params.text.endsWith(phrase))
  f.reader.stop('desk', id)
  assert(!f.closed())
  f.reader.stop('quick', id)
  assert(f.closed())
  assert.equal(f.list.at(-1)?.method, 'thread/realtime/stop')
})
test('reject changed text, unexpected delegation, unsafe sessions and stop on cancellation', async () => {
  await assert.rejects(simulated('unsafe').begin(), /VOICE_UNAVAILABLE/)
  for (const mode of ['wrong', 'wrong-final', 'handoff', 'silent'] as const) {
    const f = simulated(mode)
    await f.begin()
    const audio = f.reader.line('quick', { id, text: phrase, cantonese: true })
    if (mode === 'silent') f.reader.stop()
    await assert.rejects(
      audio,
      mode === 'silent' ? /ABORT/ : mode === 'handoff' ? /VOICE_UNAVAILABLE/ : /VOICE_CHANGED/
    )
    assert(f.closed())
    if (mode === 'handoff') assert(f.list.some((p) => p.method === 'turn\/interrupt'))
  }
})
test('answer parts stay in position, accept typed media only and cap malformed data', () => {
  const a = new AnswerParts()
  a.consume({ type: 'response.audio.delta', item_id: 'one', delta: 'AQIDBA==' }, 4)
  a.consume({ type: 'response.audio_transcript.delta', item_id: 'one', delta: '讀音' }, 4)
  a.consume({ type: 'response.audio.delta', item_id: 'two', delta: 'AQIDBA==' }, 12)
  a.consume(
    { type: 'response.content_part.done', part: { type: 'output_audio', data: 'notvalid**' } },
    15
  )
  a.consume(
    {
      type: 'response.output_item.done',
      item: {
        type: 'image_generation_call',
        result: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')
      }
    },
    16
  )
  a.consume(
    {
      type: 'response.output_item.done',
      item: {
        id: 'svg',
        type: 'image_generation_call',
        result: Buffer.from('<svg onload="boom"/>').toString('base64')
      }
    },
    20
  )
  a.consume({ text: '<audio src="file:///etc/hosts"></audio>' }, 30)
  assert.deepEqual(
    a.finish().map((p) => [p.kind, p.offset]),
    [
      ['audio', 4],
      ['audio', 12],
      ['image', 16]
    ]
  )
  const bad = new AnswerParts()
  bad.consume({ choices: [{ message: { audio: { data: 'data:audio/wav;base64,AQIDBA==' } } }] }, 0)
  assert.equal(bad.finish().length, 0)
})

test('native startup and WebRTC offer may finish in either order, including a cancelled click', async () => {
  const f = simulated('ok')
  const input = { id, engine: 'codex-app' as const }
  let give!: (v: string) => void
  const opening = f.reader.begin('desk', {
    ...input,
    offer: new Promise((resolve) => {
      give = resolve
    })
  })
  for (let i = 0; !f.list.length && i < 150; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(
    f.list.map((x) => x.method),
    ['thread/start']
  )
  f.reader.stop('desk', id)
  await assert.rejects(opening, /ABORT/)
  give(offer)
  assert(!f.list.some((x) => x.method === 'thread/realtime/start'))
  const second = simulated('ok')
  assert.equal(await second.reader.begin('desk', { ...input, offer: Promise.resolve(offer) }), offer)
  second.reader.stop()
})
test('avoid interpreting ordinary Mandarin as Cantonese', () => {
  assert.equal(spokenAnswer('我可以坐在窗邊嗎？').cantonese, false)
  assert.equal(spokenAnswer('我哋去邊度呀？').cantonese, true)
})

test('typed audio completion does not duplicate streamed PCM beginning with a negative sample', () => {
  const a = new AnswerParts()
  const part = { type: 'output_audio', data: '//8BAA==', format: 'pcm16', transcript: '早晨' }
  a.consume({ type: 'response.output_audio.delta', item_id: 'a', content_index: 0, delta: part.data }, 1)
  a.consume(
    {
      type: 'response.output_audio_transcript.done',
      item_id: 'a',
      content_index: 0,
      transcript: part.transcript
    },
    1
  )
  a.consume({ type: 'response.output_item.done', item: { type: 'message', id: 'a', content: [part] } }, 2)
  const media = a.finish(' 早晨')
  assert.equal(media.length, 1)
  assert.equal(media[0].offset, 1)
  assert.equal(media[0].bytes.length, 48)
  assert.equal(a.transcript(), '早晨')
})
