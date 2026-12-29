// Integration regression for the very first selection (the token must
// survive renderer startup). Simulate the platform event, not user input.
// No clipboard, OS hooks, external services or real user data.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const os = require('node:os')
const { _electron: electron } = require('playwright-core')
const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lingospan-bar-'))
const requests = []
const server = http.createServer(async (req, res) => {
  let body = ''
  for await (const s of req) body += s
  requests.push(body)
  const content = body.includes('Create a single reusable text skill')
    ? JSON.stringify({
        name: 'caption-notes',
        title: '字幕笔记',
        description: '根据字幕提取关键词。',
        instructions: '提取关键词，保留原句的时间。'
      })
    : 'OK'
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const frame = (delta, reason) =>
    'data: ' +
    JSON.stringify({
      id: 'a',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'smoke',
      choices: [{ index: 0, delta, finish_reason: reason }]
    }) +
    '\n\n'
  res.write(frame({ content }, null))
  res.end(frame({}, 'stop') + 'data: [DONE]\n\n')
})
async function closeWith(page, button) {
  const closed = page.waitForEvent('close', { timeout: 15000 })
  await Promise.all([
    closed,
    button.click().catch((error) => {
      if (!/Target page, context or browser has been closed/.test(error.message)) throw error
    })
  ])
}
async function check() {
  const testApp = path.join(temp, 'fixture')
  fs.mkdirSync(testApp)
  fs.writeFileSync(
    path.join(testApp, 'package.json'),
    JSON.stringify({ name: 'lingospan-test', version: '0.0.0', main: 'index.cjs' })
  )
  fs.writeFileSync(
    path.join(testApp, 'index.cjs'),
    `
 const {app,globalShortcut,systemPreferences}=require("electron")
 app.setAppPath(${JSON.stringify(root)})
 globalShortcut.register=()=>false
 const Hook=require(${JSON.stringify(require.resolve('selection-hook'))})
 Hook.prototype.start=function(options){
   if(options.enableClipboard)throw Error("Clipboard must be off in the selection test")
   globalThis.sampleHook=this
   return true
 }
 Hook.prototype.isRunning=()=>true
 Hook.prototype.stop=Hook.prototype.cleanup=()=>{}
 if(process.platform==='darwin')systemPreferences.isTrustedAccessibilityClient=()=>true
 require(${JSON.stringify(path.join(root, 'out/main/index.js'))})
 `
  )
  await new Promise((res, rej) => server.once('error', rej).listen(0, '127.0.0.1', res))
  const app = await electron.launch({
    cwd: root,
    executablePath: require('electron'),
    args: [
      '--user-data-dir=' + path.join(temp, 'data'),
      '--disable-background-timer-throttling',
      testApp
    ],
    timeout: 90000
  })
  try {
    const p = await app.firstWindow()
    await p.locator('.composer').waitFor()
    await p.evaluate(
      async (url) => {
        const { settings } = await window.span.call('init')
        await window.span.call('save', {
          settings: {
            ...settings,
            engine: 'api',
            models: { ...settings.models, api: 'sample' },
            baseURL: url,
            autoSelection: true
          }
        })
      },
      'http://127.0.0.1:' + server.address().port + '/v1'
    )
    const select = (i) =>
      app.evaluate(({ BrowserWindow }, id) => {
        const focused = BrowserWindow.getFocusedWindow
        try {
          BrowserWindow.getFocusedWindow = () => null
          globalThis.sampleHook.emit('text-selection', {
            programName: 'Editor.exe',
            text: 'Sample ' + id,
            mousePosEnd: { x: 400, y: 300 }
          })
        } finally {
          BrowserWindow.getFocusedWindow = focused
        }
      }, i)
    const timeout = { timeout: 30000 }
    let bar
    for (const [i, name] of ['翻译', '解释', '总结', '润色', '提问', '字幕笔记'].entries()) {
      if (i === 5) await p.evaluate(() => window.span.call('createSkill', '把字幕整理成简短的笔记'))
      const before = requests.length
      if (!bar) [bar] = await Promise.all([app.waitForEvent('window', timeout), select(i)])
      else await select(i)
      await bar.locator('.floatBar button:enabled').first().waitFor(timeout)
      await bar.waitForFunction(() => document.visibilityState === 'visible')
      const buttons = await bar
        .locator('.barShell button')
        .evaluateAll((btns) =>
          btns.map((b) => [
            Math.round(b.getBoundingClientRect().top),
            b.getBoundingClientRect().right <= window.innerWidth,
            !b.disabled
          ])
        )
      assert(buttons.every((b) => b[0] === buttons[0][0] && b[1] && b[2]))
      assert.equal(requests.length, before)
      const [quick] = await Promise.all([
        app.waitForEvent('window', timeout),
        bar.getByRole('button', { name, exact: true }).click()
      ])
      assert.equal(await quick.locator('.quote summary').innerText(), 'Sample ' + i)
      if (i === 4) {
        assert.equal(requests.length, before)
        await quick.getByLabel('继续提问').fill('Test question')
        await quick.getByLabel('继续提问').press('Enter')
      }
      await quick.locator('.quickActions').first().waitFor()
      assert.equal(requests.length, before + 1)
      assert.equal(await quick.locator('.error').count(), 0)
      assert.equal(await quick.locator('.markdown').first().innerText(), 'OK')
      assert(requests[before].includes('Sample ' + i))
      if (i === 4) {
        await quick.getByLabel('继续提问').fill('Follow up')
        await quick.getByLabel('继续提问').press('Enter')
        await quick.locator('.quickActions').nth(1).waitFor()
        assert.equal(requests.length, before + 2)
        assert(requests.at(-1).includes('Test question'))
        await closeWith(quick, quick.getByRole('button', { name: '在主窗口继续' }))
        await p.locator('.response').nth(1).waitFor()
      } else {
        await closeWith(quick, quick.getByLabel('关闭', { exact: true }))
      }
    }
    console.log(
      'PASS first toolbar, single row, no request on selection, all five actions, follow-up, handoff and pinned Skill'
    )
  } finally {
    await app.close()
  }
}
check()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => {
    server.close()
    server.closeAllConnections()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
  })
