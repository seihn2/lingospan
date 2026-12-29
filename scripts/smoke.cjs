// Runs in an isolated user-data directory. No external services, microphone,
// clipboard, user files or actual system audio are required.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright-core')
const root = path.resolve(__dirname, '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lingospan-smoke-'))
const key = crypto.randomUUID()
const requests = []
const outputs = []
// Four seconds of zero-valued PCM. The test never opens a voice session.
const silent = Buffer.alloc(4 * 24000 * 2).toString('base64')
let failure
const server = http.createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') {
    res.writeHead(404)
    return res.end()
  }
  let body = ''
  for await (const s of req) body += s
  requests.push({ body, auth: req.headers.authorization === 'Bearer ' + key })
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const send = (part) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'test',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'demo',
          choices: [
            { index: 0, delta: typeof part === 'string' ? { content: part } : part, finish_reason: null }
          ]
        }) +
        '\n\n'
    )
  send('First part')
  const delay = body.includes('CANCEL_STREAM') ? 10000 : 650
  const timer = setTimeout(() => {
    const tail =
      ' · 已完成\n\n|语言|词语|\n|---|---|\n|英语|bird|\n\n<script>throw Error("injected")</script><img src="https://invalid.example/x">'
    const inside = body.includes('What did I ask?')
    if (inside) send({ audio: { id: 'inline', data: silent, transcript: 'bird' } })
    send(tail)
    if (!inside) send({ audio: { id: 'whole', data: silent, transcript: 'First part' + tail } })
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'test',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'demo',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
        }) +
        '\n\n'
    )
    res.end('data: [DONE]\n\n')
  }, delay)
  res.on('close', () => clearTimeout(timer))
})
const packaged = process.argv[2]
async function launch() {
  const args = ['--user-data-dir=' + work, ...(packaged ? [] : [root])]
  const app = await electron.launch({
    cwd: root,
    executablePath: packaged || require('electron'),
    args,
    timeout: 100000
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(40000)
  page.on('pageerror', (err) => (failure = err))
  page.on('request', (req) => {
    if (req.url().includes('invalid.example'))
      failure = new Error('External content in markdown was loaded')
  })
  await page.waitForSelector('.composer')
  return { app, page }
}
async function checkUI() {
  const { app, page: p } = await launch()
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/v1'
    const exact = (name) => p.getByRole('button', { name, exact: true })
    const snap = async (name) => {
      if (process.env.LINGOSPAN_TEST_SCREENSHOTS)
        await p.screenshot({
          path: path.join(process.env.LINGOSPAN_TEST_SCREENSHOTS, name + '.png'),
          scale: 'css'
        })
    }
    assert.equal(await p.evaluate(() => typeof window.require), 'undefined')
    assert.equal(await p.evaluate(() => typeof window.process), 'undefined')
    await snap('desk')
    await exact('设置').click()
    await p.locator('.settings aside').getByRole('button', { name: '自定义 API' }).click()
    await p.getByLabel('基础地址').fill(base)
    await p.getByLabel('模型 ID').fill('demo')
    await p.getByLabel('API 密钥', { exact: true }).fill(key)
    await p.getByText('设为当前回答方式').click()
    await p.getByText('通用与隐私').click()
    await p.getByRole('switch', { name: '在本机保存对话' }).click()
    await exact('保存').click()
    await p.locator('.settings').waitFor({ state: 'hidden' })
    const ask = p.getByLabel('输入问题')
    await ask.fill('What is a bird?')
    await ask.press('Enter')
    await p.locator('.markdown').getByText('First part', { exact: true }).waitFor()
    assert.equal(await p.locator('.busyDots').count(), 1)
    await p.locator('.markdown table').waitFor()
    await p.locator('.busyDots').waitFor({ state: 'hidden' })
    assert.equal(await p.locator('.markdown img,.markdown script').count(), 0)
    assert.equal(await p.locator('.error').count(), 0)
    assert(requests[0]?.auth)
    assert(!requests[0].body.includes(key))
    await snap('answer')
    const first = p.locator('.response').first()
    await first.getByLabel('播放原音 · 整段回答').click()
    await first.locator('.soundWave').waitFor()
    assert.equal(await first.locator('.soundWave').count(), 1)
    await first.locator('footer .playVoice').click()
    await first.getByLabel('切换播放速度').click()
    assert.equal(await first.getByLabel('切换播放速度').getAttribute('aria-pressed'), 'true')
    await first.getByLabel('停止播放').click()
    assert.equal(requests.length, 1)
    await ask.fill('What did I ask?')
    await ask.press('Enter')
    await p.locator('.response').nth(1).locator('table').waitFor()
    assert(requests[1]?.body.includes('What is a bird?'))
    assert(!requests[1]?.body.includes(silent.slice(0, 100)))
    await p.locator('.response').nth(1).locator('.markdown + .voiceControl + .markdown').waitFor()
    assert.equal(await p.locator('.response').nth(1).locator('footer .playVoice').count(), 0)
    outputs.push('original audio, shared controls, inline order and text-only follow-up')
    await ask.fill('CANCEL_STREAM')
    await ask.press('Enter')
    await p.locator('.response').nth(2).getByText('First part', { exact: true }).waitFor()
    await exact('停止生成').click()
    await p.getByText('已停止生成').waitFor()
    await p.locator('.nav .new').click()
    await p.locator('.entryGrid').waitFor()
    await p.locator('.entryGrid button').nth(1).click()
    await p.locator('.captionIntro').waitFor()
    await snap('captions')
    await exact('字幕浮窗设置').click()
    const pass = p.getByRole('switch', { name: '鼠标穿透' })
    assert.equal(await pass.getAttribute('aria-checked'), 'true')
    await pass.click()
    await p.waitForFunction(async () => !(await window.span.call('init')).settings.captionStyle.through)
    await p.getByRole('slider', { name: '底色透明度' }).press('End')
    await p.waitForFunction(
      async () => (await window.span.call('init')).settings.captionStyle.background === 100
    )
    await p.getByRole('slider', { name: '文字透明度' }).press('ArrowRight')
    await p.waitForFunction(async () => (await window.span.call('init')).settings.captionStyle.text === 1)
    await p.keyboard.press('Escape')
    await p.locator('.captionPopover').waitFor({ state: 'hidden' })
    assert.equal(
      await p.evaluate(() =>
        window.span.call('captionStyle', { text: 105 }).then(
          () => false,
          () => true
        )
      ),
      true
    )
    await p.locator('.captionsPanel header .icon').last().click()
    await exact('设置').click()
    await p.getByText('划词与快捷键', { exact: true }).first().click()
    await snap('preferences')
    await exact('取消').click()
    const setup = await p.evaluate(() => window.span.call('init'))
    assert.equal(setup.hasKey, true)
    assert(!JSON.stringify(setup).includes(key))
    assert.equal(setup.history.length, 1)
    assert(!fs.readFileSync(path.join(work, 'preferences.json'), 'utf8').includes(key))
    assert(!fs.readFileSync(path.join(work, 'history.enc')).includes(Buffer.from('What is a bird?')))
    const denied = await p.evaluate(() =>
      window.span.call('pick', { id: crypto.randomUUID(), action: 'ask' }).catch((e) => e.message)
    )
    assert.equal(denied, 'INPUT')
    assert.equal(failure, undefined)
    outputs.push(
      'sandbox, settings, streamed chat, Markdown safety, history, cancellation, captions controls'
    )
  } finally {
    await app.close()
  }
}
async function checkRestore() {
  const { app, page: p } = await launch()
  try {
    const state = await p.evaluate(() => window.span.call('init'))
    assert(state.hasKey)
    assert.deepEqual(state.settings.captionStyle, { through: false, text: 1, background: 100 })
    assert.equal(state.history[0].turns.length, 3)
    await p.locator('.historyItem button').first().click()
    assert.equal(await p.locator('table').count(), 2)
    assert.equal(await p.locator('.voiceControl').count(), 0)
    const keyGone = await p.evaluate(async () => {
      const { settings } = await window.span.call('init')
      const value = await window.span.call('save', {
        settings: { ...settings, baseURL: 'http://localhost:9988/v1', saveHistory: false }
      })
      return !value.hasKey
    })
    assert(keyGone)
    assert(!fs.existsSync(path.join(work, 'history.enc')))
    assert.equal(failure, undefined)
    outputs.push('restart, encrypted state, endpoint-key isolation and history removal')
  } finally {
    await app.close()
  }
}
;(async () => {
  try {
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject))
    await checkUI()
    await checkRestore()
    console.log('PASS', outputs.join(' / '))
  } finally {
    server.close()
    server.closeAllConnections()
    fs.rmSync(work, { force: true, recursive: true, maxRetries: 5 })
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
