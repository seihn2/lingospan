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
    await bar.getByRole('button', { name: '更多 Skill' }).click()
    const search = bar.getByLabel('搜索 Skill')
    await search.waitFor({ timeout: 6000 })
    const action = (name) => bar.getByRole('button', { name, exact: true })
    await action('组合').click()
    await action('组合模板 日语标音').click()
    assert(await action('预览组合').isDisabled())
    await action('组合模板 双语对照').click()
    await action('预览组合').click()
    assert.equal(await bar.getByLabel('Skill 名称').inputValue(), '日语标音 + 双语对照')
    assert.equal(await action('快速').getAttribute('aria-pressed'), 'true')
    assert(!(await bar.getByLabel('处理要求').inputValue()).includes('LingoSpan test selection'))
    await action('返回列表').click()
    await action('取消组合').click()
    console.log('PASS multiple Skills, local preview and cancel on the same selection.')
    await search.focus()
    await bar.keyboard.type('furigana')
    await bar.getByRole('button', { name: '添加 日语标音' }).click()
    await bar.getByRole('button', { name: '仅保存' }).click()
    await bar.getByRole('button', { name: '使用 日语标音' }).waitFor()
    await bar.getByRole('button', { name: '返回划词浮条' }).click()
    await bar.locator('.pinned button').waitFor()
    assert.equal((await bar.locator('.pinned button').innerText()).trim(), '日语标音')
    console.log('PASS searchable Skill library, saved pin and back, without a model request.')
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
