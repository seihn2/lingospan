// Native drag test on the disposable Windows runner. Never move a developer's pointer.
const { _electron: electron } = require('playwright-core')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')

async function main() {
  assert.equal(process.platform, 'win32')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lingospan-drag-'))
  let app, fixture
  try {
    app = await electron.launch({
      executablePath: path.resolve('dist/win-unpacked/LingoSpan.exe'),
      args: ['--user-data-dir=' + profile],
      timeout: 60000
    })
    const p = await app.firstWindow()
    await p.locator('.composer').waitFor()
    const before = await p.evaluate(() => window.span.call('init'))
    assert.equal(before.settings.compatibility, false)
    assert.equal(before.settings.autoSelection, false)
    await p.locator('.entryGrid button').filter({ hasText: '开启划词浮条' }).click()
    await p.waitForFunction(async () => (await window.span.call('init')).selectionReady)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
    const barWindow = app.waitForEvent('window', { timeout: 30000 })
    fixture = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-File', path.join(__dirname, 'selection-fixture.ps1')],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }
    )
    const selected = new Promise((resolve, reject) => {
      let output = ''
      fixture.stdout.on('data', (data) => {
        process.stdout.write(data)
        output += String(data)
        if (output.includes('DRAG_OK')) resolve()
      })
      fixture.once('error', reject)
      fixture.once('exit', (code) => reject(new Error('WPF selection fixture exited ' + code)))
    })
    const [bar] = await Promise.all([barWindow, selected])
    const actions = bar.locator('.floatBar button:enabled')
    await actions.first().waitFor({ timeout: 10000 })
    assert.deepEqual(await actions.allTextContents(), ['翻译', '解释', '总结', '润色', '提问'])
    const rects = await actions.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y))
    assert.equal(new Set(rects).size, 1)
    const [quick] = await Promise.all([
      app.waitForEvent('window', { timeout: 15000 }),
      bar.getByRole('button', { name: '提问' }).click()
    ])
    assert.equal(await quick.locator('.quote summary').innerText(), 'LingoSpan test selection')
    assert.equal(await quick.locator('.quickActions').count(), 0)
    console.log(
      'PASS Windows native mouse drag on WPF → first automatic single-row bar → exact quote. Clipboard compatibility off.'
    )
  } finally {
    fixture?.kill()
    await app?.close()
    fs.rmSync(profile, { force: true, recursive: true, maxRetries: 5 })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
