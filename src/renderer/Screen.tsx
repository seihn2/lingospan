import { useEffect, useState } from 'react'
import words from '../shared/zh.json'
import { CopyPlus, Languages, ScanText, X } from 'lucide-react'
import { languages, labels, type Preferences } from '../shared/types'
import type { Setup } from '../shared/events'
import { sourceOptions, type ScreenFlow, type OverlayData } from '../shared/screen'
import { errorCode, message } from '../shared/errors'
import { IconButton, Toggle, useBridge } from './ui'

export function ScreenDialog({
  setup,
  close,
  note,
  save
}: {
  setup: Setup
  close: () => void
  note: (s: string) => void
  save: (p: Preferences) => Promise<unknown>
}) {
  const [state, update] = useState(setup.settings.screen)
  const [list, support] = useState<string[]>([])
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const flow = state.flows[state.selected]
  const custom = !languages.some((t) => t === flow.target)
  const available: Record<string, string> = { ...sourceOptions }
  for (const tag of [...list, flow.source]) {
    if (tag in available || Object.keys(sourceOptions).some((prefix) => tag.startsWith(prefix + '-')))
      continue
    try {
      available[tag] = new Intl.DisplayNames(['zh-CN'], { type: 'language' }).of(tag) || tag
    } catch {
      available[tag] = tag
    }
  }
  if (!(flow.source in available)) available[flow.source] = flow.source
  const mac = setup.system === 'darwin'
  const keys = mac ? '⌘ ⇧ ' : 'Ctrl + Shift + '
  function supported(code: string) {
    return code === 'auto' || !list.length || list.some((x) => x === code || x.startsWith(code + '-'))
  }
  useEffect(() => {
    void window.span
      .call('ocrLanguages')
      .then(support)
      .catch(() => fail(message('OCR_FAILURE')))
  }, [])
  function change(p: Partial<ScreenFlow>) {
    update((s) => ({ ...s, flows: s.flows.map((t, i) => (i === s.selected ? { ...t, ...p } : t)) }))
  }
  function duplicate() {
    update((s) => ({
      ...s,
      selected: s.flows.length,
      flows: [...s.flows, { ...flow, label: '自定义流程 ' + (s.flows.length - 2) }]
    }))
  }
  async function run(persist: boolean, go: boolean) {
    if (!flow.target.trim()) return fail('请输入目标语言。')
    if (!flow.label.trim()) return fail('请填写流程名称。')
    if (persist && state.flows.some((f) => !f.label.trim() || !f.target.trim()))
      return fail('请先补全其他流程的名称和目标语言。')
    if (!supported(flow.source)) return fail(message('OCR_LANGUAGE'))
    wait(true)
    try {
      if (persist) await save({ ...setup.settings, screen: state })
      if (go) await window.span.call('translateScreen', flow)
      else note('翻译流程已保存')
      close()
    } catch (e) {
      fail(message(errorCode(e)))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="backdrop" onMouseDown={close}>
      <section
        className="settings screenDialog"
        role="dialog"
        aria-label="全屏翻译"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <aside>
          <h2>翻译流程</h2>
          <div className="skillList">
            {state.flows.map((item, i) => (
              <button
                key={i}
                onClick={() => update({ ...state, selected: i })}
                className={i === state.selected ? 'active' : ''}
              >
                <Languages />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button disabled={state.flows.length >= 16} onClick={duplicate}>
            <CopyPlus />
            另存为新流程
          </button>
          <div className="grow" />
          <div className="screenKeys">
            <b>翻译或刷新</b>
            <kbd>{setup.screenKey ? keys + 'Y' : '快捷键已被占用'}</kbd>
            <b>关闭图层</b>
            <kbd>{keys}L</kbd>
          </div>
        </aside>
        <div className="setContent">
          <header>
            <h2>全屏翻译</h2>
            <small>{labels[setup.settings.engine]}</small>
            <IconButton label="关闭翻译设置" onClick={close}>
              <X />
            </IconButton>
          </header>
          <div className="setBody">
            <p className="lead">
              截取指针所在的屏幕，在本机识别文字。只把文字发给所选模型。请先收起敏感内容。
            </p>
            <div className="flowName">
              <label>
                流程名称
                <input
                  maxLength={32}
                  value={flow.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              {state.selected >= 3 && (
                <button
                  className="textAction"
                  onClick={() =>
                    update({
                      ...state,
                      selected: 0,
                      flows: state.flows.filter((_, i) => i !== state.selected)
                    })
                  }
                >
                  删除流程
                </button>
              )}
            </div>
            <div className="languageGrid">
              <label>
                原文识别
                <select
                  value={flow.source}
                  onChange={(e) => change({ source: e.target.value as ScreenFlow['source'] })}
                >
                  {Object.entries(available).map(([code, text]) => (
                    <option key={code} value={code} disabled={!supported(code)}>
                      {text}
                      {!supported(code) ? ' · 未安装' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                翻译为
                <select
                  value={custom ? '' : flow.target}
                  onChange={(e) => change({ target: e.target.value })}
                >
                  {languages.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                  <option value="">其他语言…</option>
                </select>
              </label>
            </div>
            {custom && (
              <label>
                自定义目标语言
                <input
                  autoFocus
                  aria-label="自定义目标语言"
                  maxLength={64}
                  value={flow.target}
                  placeholder={words.customTarget}
                  onChange={(e) => change({ target: e.target.value })}
                />
              </label>
            )}
            <label>
              你的要求
              <textarea
                value={flow.instruction}
                placeholder="例如，只翻译英文界面文字，保留快捷键和产品名称。"
                maxLength={1200}
                onChange={(e) => change({ instruction: e.target.value })}
              />
            </label>
            <div className="rangeRow">
              <span>译文底色</span>
              <input
                aria-label="译文底色"
                type="range"
                min="20"
                max="100"
                value={flow.opacity}
                onChange={(e) => change({ opacity: Number(e.target.value) })}
              />
              <span>{flow.opacity}%</span>
            </div>
            <p className="flowTip">{words.screenOnce}</p>
            <div className="option">
              <div>
                <b>快捷键直接运行这个流程</b>
                <p>开启后，按 {keys}Y 会直接翻译当前屏幕，可能消耗模型额度。图层不拦截鼠标。</p>
              </div>
              <Toggle
                disabled={!setup.screenKey}
                label="快捷键直接运行"
                on={state.hotkeys}
                change={(hotkeys) => update({ ...state, hotkeys })}
              />
            </div>
          </div>
          <footer>
            {error && <span>{error}</span>}
            <div className="grow" />
            <button disabled={pending} className="textAction" onClick={() => run(true, false)}>
              保存流程
            </button>
            <button disabled={pending} className="secondary" onClick={() => run(false, true)}>
              仅翻译一次
            </button>
            <button disabled={pending} className="primary" onClick={() => run(true, true)}>
              <ScanText />
              保存并翻译
            </button>
          </footer>
        </div>
      </section>
    </div>
  )
}

export function Layer() {
  const [data, set] = useState<OverlayData>()
  useBridge((e) => {
    if (e.type === 'paint') set(e.data)
  })
  if (!data) return null
  const width = window.innerWidth,
    height = window.innerHeight
  return (
    <div className="glassLayer">
      {data.labels.map((box, i) => {
        const row = data.labels
          .filter((t) => t.x > box.x && Math.abs(t.y - box.y) < box.h * 0.72)
          .sort((a, b) => a.x - b.x)[0]
        const left = Math.max(0, box.x * width - 3)
        const ceiling = Math.max(10, Math.floor(((row?.x ?? 1) - box.x) * width - 3))
        const lineHeight = Math.round(Math.max(10, box.h * height + 3))
        const desired = Math.round(Math.min(36, lineHeight * 0.82))
        const length = Array.from(box.translation || '').reduce(
          (n, ch) => n + (/[\x00-\xff]/.test(ch) ? 0.56 : 1),
          0
        )
        const span = Math.min(
          ceiling,
          Math.max(box.w * width + 6, Math.min(length * desired + 8, box.w * width * 1.9 + 32))
        )
        const font = Math.min(desired, Math.max(9, (span - 6) / Math.max(length, 1)))
        const scale = Math.min(1, Math.max(0.4, (span - 6) / Math.max(1, length * font)))
        return (
          <div
            className="overlayLine"
            key={i}
            style={{
              left,
              top: Math.max(0, box.y * height - 2),
              width: span,
              height: lineHeight,
              fontSize: font,
              background: 'rgba(12,12,12,' + data.opacity / 100 + ')',
              borderLeftColor: data.accent
            }}
          >
            <span dir="auto" style={{ transform: 'scaleX(' + scale + ')' }}>
              {box.translation}
            </span>
          </div>
        )
      })}
      {data.message && (
        <div className="layerStatus">
          <i style={{ background: data.accent }} />
          {data.message}
          <kbd>{data.hotkey} 关闭</kbd>
        </div>
      )}
    </div>
  )
}
