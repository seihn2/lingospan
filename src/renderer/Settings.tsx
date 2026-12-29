import { routingFor, familyModel, type Route } from '../shared/routing'
import { palette, iconUrl } from './theme'
import { accents, DEFAULT_ACCENT } from '../shared/accent'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Cloud,
  Cpu,
  ExternalLink,
  Keyboard,
  LoaderCircle,
  LockKeyhole,
  MousePointer2,
  Palette,
  Power,
  RefreshCw,
  ScanText,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  X
} from 'lucide-react'
import {
  engines,
  labels,
  languages,
  type BackendStatus,
  type Engine,
  type Preferences
} from '../shared/types'
import { errorCode, message } from '../shared/errors'
import type { Setup } from '../shared/events'
import { engineIcon, IconButton, Toggle } from './ui'
import words from '../shared/zh.json'

export type SettingsPage = 'models' | 'api' | 'selection' | 'privacy' | 'appearance'
const nav = [
  { key: 'models', name: '模型与工具', icon: Cpu },
  { key: 'api', name: '自定义 API', icon: Cloud },
  { key: 'selection', name: '划词与快捷键', icon: ScanText },
  { key: 'appearance', name: '外观与主色', icon: Palette },
  { key: 'privacy', name: '通用与隐私', icon: ShieldCheck }
] as const

const call = window.span.call
const status = (info?: BackendStatus) =>
  !info
    ? ''
    : !info.found
      ? '未安装'
      : info.error === 'CLAUDE_LOGIN_REQUIRED'
        ? '未登录'
        : info.version
          ? 'v' + info.version
          : '已找到'
function useModels(engine: Engine) {
  const [models, set] = useState<string[]>([])
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  const seq = useRef(0)
  async function reload() {
    const id = ++seq.current
    wait(true)
    fail('')
    try {
      const list = await call('models', engine)
      if (id === seq.current) set(list)
    } catch (e) {
      if (id === seq.current) fail(message(errorCode(e)))
    } finally {
      if (id === seq.current) wait(false)
    }
  }
  useEffect(() => {
    seq.current++
    set([])
    fail('')
    wait(false)
    if (engine.startsWith('codex')) void reload()
    return () => {
      seq.current++
    }
  }, [engine])
  return { models, error, pending, reload }
}

interface Props {
  setup: Setup
  runtimes: BackendStatus[]
  close: () => void
}

export function EngineMenu({
  setup,
  runtimes,
  choose,
  close,
  settings
}: Props & {
  choose: (engine: Engine, model?: string, automatic?: boolean) => void
  settings: () => void
}) {
  const p = setup.settings
  const { models, error, pending, reload } = useModels(p.engine)
  const byTask = routingFor(p, p.engine).enabled
  const current = byTask ? undefined : p.models[p.engine]
  const showList = p.engine.startsWith('codex') || p.engine === 'agy'
  return (
    <>
      <div className="menuOutside" onClick={close} />
      <div className="engineMenu" role="dialog" aria-label="切换模型">
        <div className="providers">
          <h5>回答方式</h5>
          {engines.map((e) => {
            const Logo = engineIcon[e]
            return (
              <button key={e} onClick={() => choose(e)} className={e === p.engine ? 'picked' : ''}>
                <Logo />
                {labels[e]}
                <small>
                  {e === 'api'
                    ? p.baseURL
                      ? '已配置'
                      : '去配置'
                    : status(runtimes.find((o) => o.engine === e))}
                </small>
                {e === p.engine && <Check />}
              </button>
            )
          })}
          <button className="manage" onClick={settings}>
            <Settings2 />
            管理模型与工具
          </button>
        </div>
        {showList && (
          <div className="modelOptions">
            <h5>
              当前模型
              <IconButton label="刷新模型" disabled={pending} onClick={reload}>
                <RefreshCw className={pending ? 'spin' : ''} />
              </IconButton>
            </h5>
            <button className={byTask ? 'picked' : ''} onClick={() => choose(p.engine, undefined, true)}>
              按任务选模型{byTask && <Check />}
            </button>
            <button className={current === '' ? 'picked' : ''} onClick={() => choose(p.engine, '')}>
              固定用本机默认{current === '' && <Check />}
            </button>
            {current && !models.includes(current) && (
              <button className="picked" onClick={close}>
                {current}
                <Check />
              </button>
            )}
            {models.map((id) => (
              <button
                key={id}
                className={id === current ? 'picked' : ''}
                onClick={() => choose(p.engine, id)}
              >
                <span>{id}</span>
                {current === id && <Check />}
              </button>
            ))}
            {pending ? (
              <small>正在读取模型…</small>
            ) : error ? (
              <small>{error}</small>
            ) : p.engine === 'agy' && !models.length ? (
              <button onClick={reload}>读取 agy 模型</button>
            ) : null}
          </div>
        )}
      </div>
    </>
  )
}

interface Options extends Props {
  page: SettingsPage
  setPage: (page: SettingsPage) => void
  scanning: boolean
  scan: () => void
  note: (s: string) => void
  save: (next: Preferences, key?: string) => Promise<Omit<Setup, 'history' | 'skills'>>
}
export function Settings({ setup, page, close, setPage, scanning, scan, runtimes, note, save }: Options) {
  const [prefs, set] = useState(setup.settings)
  const [key, secret] = useState<string>()
  const [saving, waiting] = useState(false)
  const [warning, warn] = useState('')
  const [forget, clearKey] = useState(false)
  useEffect(() => {
    palette(prefs)
    return () => palette(setup.settings)
  }, [prefs.accent, prefs.theme])
  const engine = prefs.engine
  const { models, error, pending, reload } = useModels(page === 'models' ? engine : 'api')
  const active = runtimes.find((x) => x.engine === engine)
  const mac = setup.system === 'darwin'
  const cmd = mac ? '⌘' : 'Ctrl'
  const dirty = key !== undefined || forget || JSON.stringify(prefs) !== JSON.stringify(setup.settings)
  const amend = (next: Partial<Preferences>) => {
    set((prev) => ({ ...prev, ...next }))
    warn('')
  }
  function field(e: Engine, value: string) {
    amend({ models: { ...prefs.models, [e]: value } })
  }
  const forTasks = (provider: Engine) => {
    const route = routingFor(prefs, provider)
    const amendRoute = (patch: Partial<Route>) =>
      amend({ routes: { ...prefs.routes, [provider]: { ...route, ...patch } } })
    const codex = provider.startsWith('codex')
    return (
      <section className="routeChoice">
        <div className="option">
          <div>
            <b>按任务选模型</b>
            <p>
              {route.enabled
                ? '只在 ' + labels[provider] + ' 内切换。长文、资料问答和复杂任务用主模型。'
                : '所有任务都用主模型。'}
            </p>
          </div>
          <Toggle
            on={route.enabled}
            label={'按任务选模型'}
            change={(enabled) => amendRoute({ enabled })}
          />
        </div>
        {route.enabled && (
          <>
            {(['quick', 'standard'] as const).map((key) => {
              const family = key === 'quick' ? 'luna' : 'sol'
              const match = codex && familyModel(models, family)
              const label = key === 'quick' ? '快速 · 翻译、字幕、短句润色' : '常规 · 日常问答、短文总结'
              const hint = codex
                ? match
                  ? '自动 · ' + match
                  : pending
                    ? '正在读取…'
                    : '自动 · 找不到 ' + (family === 'luna' ? 'Luna' : 'Sol') + ' 时用主模型'
                : '留空使用主模型'
              return (
                <label key={key}>
                  {label}
                  {models.length && provider === engine ? (
                    <select value={route[key]} onChange={(e) => amendRoute({ [key]: e.target.value })}>
                      <option value="">{hint}</option>
                      {route[key] && !models.includes(route[key]) && <option>{route[key]}</option>}
                      {models.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      placeholder={hint}
                      value={route[key]}
                      maxLength={160}
                      onChange={(e) => amendRoute({ [key]: e.target.value })}
                    />
                  )}
                </label>
              )
            })}
            <p>
              {codex
                ? '快速任务优先用 Luna 和低推理强度，常规任务优先用 Sol。匹配不到或账号不支持时，自动改用主模型。手动指定的模型不会自动更换。'
                : '填写同一服务下的模型 ID，留空时用主模型。'}
            </p>
          </>
        )}
      </section>
    )
  }
  async function submit() {
    waiting(true)
    try {
      await save(prefs, forget ? '' : key)
      close()
    } catch (e) {
      warn(message(errorCode(e)))
    } finally {
      waiting(false)
    }
  }
  const toggle = (
    label: string,
    name: 'autoSelection' | 'compatibility' | 'subtitles' | 'saveHistory' | 'fast' | 'tools',
    desc: string
  ) => (
    <div className="option">
      <div>
        <b>{label}</b>
        <p>{desc}</p>
      </div>
      <Toggle on={prefs[name]} label={label} change={(value) => amend({ [name]: value })} />
    </div>
  )
  return (
    <div
      className="backdrop"
      onMouseDown={() => {
        if (!dirty) close()
      }}
    >
      <section
        className="settings"
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <aside>
          <h2>设置</h2>
          {nav.map(({ key, icon: Icon, name }) => (
            <button key={key} className={page === key ? 'active' : ''} onClick={() => setPage(key)}>
              <Icon />
              {name}
            </button>
          ))}
          <div className="grow" />
          <button className="repository" onClick={() => call('link', 'project')}>
            LingoSpan {setup.appVersion}
            <ArrowUpRight />
          </button>
          <button onClick={() => call('window', 'quit')}>
            <Power />
            退出应用
          </button>
        </aside>
        <div className="setContent">
          <header>
            <h2>{nav.find((x) => x.key === page)?.name}</h2>
            {page === 'models' && (
              <button className="textAction" onClick={scan} disabled={scanning}>
                <RefreshCw className={scanning ? 'spin' : ''} />
                重新检测
              </button>
            )}
            <IconButton label="关闭设置" onClick={close}>
              <X />
            </IconButton>
          </header>
          <div className="setBody" key={page}>
            {page === 'models' && (
              <>
                <p className="lead">{words.modelHelp}</p>
                <div className="runtimeList">
                  {engines.map((e) => {
                    const item = runtimes.find((x) => x.engine === e)
                    const Logo = engineIcon[e]
                    return (
                      <button
                        key={e}
                        className={e === engine ? 'chosen' : ''}
                        onClick={() => {
                          amend({ engine: e })
                          if (e === 'api') setPage('api')
                        }}
                      >
                        <Logo />
                        <b>{labels[e]}</b>
                        <small>
                          {e === 'api'
                            ? prefs.baseURL
                              ? '已配置'
                              : '去配置'
                            : status(item) || (scanning ? '正在检测' : '')}
                        </small>
                        {e === engine ? <Check /> : e === 'api' ? <ChevronRight /> : <i />}
                      </button>
                    )
                  })}
                </div>
                {active?.error && <p className="attention">{message(active.error)}</p>}
                {engine === 'agy' && (
                  <p className="attention">
                    {setup.system === 'win32'
                      ? '每次使用前会检查 v2rayN，代理不可用时不会启动 agy。'
                      : '按照当前电脑的网络设置启动 agy。'}
                  </p>
                )}
                {engine !== 'api' && (
                  <>
                    <div className="labelRow">
                      <label htmlFor="local-model">主模型</label>
                      {engine !== 'claude' && (
                        <button className="textAction" onClick={reload} disabled={pending}>
                          <RefreshCw className={pending ? 'spin' : ''} />
                          读取模型
                        </button>
                      )}
                    </div>
                    {models.length ? (
                      <select
                        id="local-model"
                        value={prefs.models[engine]}
                        onChange={(e) => field(engine, e.target.value)}
                      >
                        <option value="">跟随本机默认</option>
                        {prefs.models[engine] && !models.includes(prefs.models[engine]) && (
                          <option>{prefs.models[engine]}</option>
                        )}
                        {models.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="local-model"
                        value={prefs.models[engine]}
                        onChange={(e) => field(engine, e.target.value)}
                        placeholder="留空时跟随本机默认"
                        maxLength={160}
                      />
                    )}
                    {error && <p className="attention">{error}</p>}
                    {forTasks(engine)}
                  </>
                )}
                {engine.startsWith('codex') && (
                  <p className="lead">
                    点击回答下方的小喇叭，会使用当前 Codex
                    账号朗读这条回答，可能消耗额度。无需打开麦克风。
                  </p>
                )}
                {engine.startsWith('codex') && (
                  <div className="option">
                    <div>
                      <b>预热 Codex</b>
                      <p>
                        提前准备翻译会话，每次独立回答，空闲两分钟后退出。使用粤拼跟读时会提前加载播放器，点播放才请求语音。
                      </p>
                    </div>
                    <Toggle
                      label="预热 Codex"
                      on={prefs.warmCodex !== false}
                      change={(warmCodex) => amend({ warmCodex })}
                    />
                  </div>
                )}
                {engine.startsWith('codex') &&
                  toggle(
                    'Codex Fast',
                    'fast',
                    '开启后只对 LingoSpan 的请求使用 Fast，可能额外消耗额度。关闭时跟随本机配置。'
                  )}
              </>
            )}
            {page === 'api' && (
              <>
                <p className="lead">
                  可连接 OpenAI、兼容服务或本机模型。接口地址填写到版本路径，适配器会自动补全请求路径。
                </p>
                <label>
                  接口类型
                  <select
                    value={prefs.protocol}
                    onChange={(e) => amend({ protocol: e.target.value as Preferences['protocol'] })}
                  >
                    <option value="chat">Chat Completions</option>
                    <option value="responses">Responses</option>
                  </select>
                </label>
                {prefs.protocol === 'chat' && (
                  <div className="option">
                    <div>
                      <b>让模型随回答返回语音</b>
                      <p>仅用于支持音频输出的 Chat Completions 模型。会使用额外额度，不支持时请关闭。</p>
                    </div>
                    <Toggle
                      label="让模型随回答返回语音"
                      on={!!prefs.receiveAudio}
                      change={(receiveAudio) => amend({ receiveAudio })}
                    />
                  </div>
                )}
                <label>
                  基础地址
                  <input
                    type="url"
                    placeholder="https://api.openai.com/v1"
                    value={prefs.baseURL}
                    autoComplete="off"
                    onChange={(e) => {
                      amend({ baseURL: e.target.value })
                      if (key) secret(undefined)
                    }}
                  />
                </label>
                <label>
                  主模型 ID
                  <input
                    placeholder="服务商提供的模型名"
                    value={prefs.models.api}
                    onChange={(e) => field('api', e.target.value)}
                    maxLength={160}
                  />
                </label>
                {forTasks('api')}
                <label>
                  API 密钥
                  <input
                    type="password"
                    autoComplete="off"
                    maxLength={4096}
                    value={key || ''}
                    onChange={(e) => {
                      secret(e.target.value || undefined)
                      clearKey(false)
                    }}
                    placeholder={
                      setup.hasKey && !forget && prefs.baseURL === setup.settings.baseURL
                        ? '已保存，留空保留原密钥'
                        : '本机服务可留空'
                    }
                  />
                </label>
                {setup.hasKey && (
                  <button
                    className="link"
                    onClick={() => {
                      clearKey(!forget)
                      secret(undefined)
                    }}
                  >
                    {forget ? '撤销移除密钥' : '移除已保存的密钥'}
                  </button>
                )}
                <p className="muted">密钥由系统加密保存。更换地址后需要重新填写。</p>
                {toggle(
                  '字幕检索工具',
                  'tools',
                  '只在附有字幕时使用。需要模型支持工具调用，最多运行三轮。'
                )}
                <button
                  className={'useApi' + (engine === 'api' ? ' enabled' : '')}
                  onClick={() => amend({ engine: 'api' })}
                >
                  {engine === 'api' ? (
                    <>
                      <Check />
                      保存后使用此服务
                    </>
                  ) : (
                    '设为当前回答方式'
                  )}
                </button>
              </>
            )}
            {page === 'selection' && (
              <>
                {toggle('自动显示划词浮条', 'autoSelection', words.privacy)}
                {setup.settings.autoSelection && !setup.selectionReady && (
                  <p className="attention">
                    划词尚未启动。
                    {mac ? (
                      <button className="link" onClick={() => call('link', 'permissions')}>
                        打开辅助功能设置
                      </button>
                    ) : (
                      '请检查系统权限，保存后重试。'
                    )}
                  </p>
                )}
                <label>
                  翻译与解释语言
                  <select
                    value={prefs.target}
                    onChange={(e) => amend({ target: e.target.value as Preferences['target'] })}
                  >
                    {languages.map((opt) => (
                      <option key={opt}>{opt}</option>
                    ))}
                  </select>
                </label>
                {toggle(
                  '兼容取词',
                  'compatibility',
                  '若应用不支持辅助功能，可尝试通过临时复制获取选文。这可能会影响剪贴板内容。'
                )}
                <h3>快捷键</h3>
                <div className="keyGrid">
                  {[
                    ['在其他应用中取词', setup.shortcut || '快捷键冲突'],
                    ['全屏翻译或刷新', setup.screenKey ? cmd + ' + Shift + Y' : '快捷键冲突'],
                    ['关闭翻译图层', cmd + ' + Shift + L'],
                    ['新建对话', cmd + ' + N'],
                    ['展开或收起字幕', cmd + ' + J'],
                    [
                      '字幕浮窗 · 切换鼠标穿透',
                      setup.floating
                        ? setup.captionKey || '快捷键冲突'
                        : cmd + (mac ? ' + ⌥' : ' + Alt') + ' + Shift + T'
                    ],
                    ['展开或收起侧栏', cmd + ' + B'],
                    ['打开设置', cmd + ' + ,'],
                    ['输入框换行', 'Shift + Enter']
                  ].map(([name, key]) => (
                    <div key={name}>
                      <span>{name}</span>
                      <kbd>{key}</kbd>
                    </div>
                  ))}
                </div>
                <p className="muted">{words.selectionManual}</p>
                <p className="muted">{words.idleSelection}</p>
              </>
            )}
            {page === 'appearance' && (
              <>
                <div className="preview">
                  <img src={iconUrl(prefs.accent)} />
                  <strong>LingoSpan</strong>
                  <span>
                    {prefs.theme === 'dark' ? '深色' : prefs.theme === 'light' ? '浅色' : '跟随系统'}
                  </span>
                  <div className="sampleCard">
                    <ScanText /> 划词浮条 <span>翻译</span>
                    <span>解释</span>
                    <span>总结</span>
                  </div>
                </div>
                <h3>界面外观</h3>
                <div className="themeChoice">
                  {(['system', 'light', 'dark'] as const).map((v, i) => (
                    <button
                      key={v}
                      className={prefs.theme === v ? 'active' : ''}
                      onClick={() => amend({ theme: v })}
                    >
                      {['跟随系统', '浅色', '深色'][i]}
                    </button>
                  ))}
                </div>
                <div className="labelRow">
                  <h3>点缀色</h3>
                  <button
                    className="link"
                    onClick={() => amend({ accent: DEFAULT_ACCENT, theme: 'dark' })}
                  >
                    恢复黑底紫色
                  </button>
                </div>
                <div className="swatches">
                  {accents.map((accent, i) => (
                    <button
                      key={accent}
                      aria-label={['紫罗兰', '海蓝', '蓝紫', '薄荷绿', '琥珀', '玫瑰', '银灰'][i]}
                      aria-pressed={accent === prefs.accent}
                      style={{ background: accent }}
                      onClick={() => amend({ accent })}
                    >
                      {prefs.accent === accent && <Check />}
                    </button>
                  ))}
                  <label className="pickCustom">
                    自定义
                    <input
                      aria-label="自定义主色"
                      type="color"
                      value={prefs.accent}
                      onChange={(e) => amend({ accent: e.target.value })}
                    />
                  </label>
                </div>
                <p className="muted">应用图标和操作按钮会跟随主色变化。</p>
              </>
            )}
            {page === 'privacy' && (
              <>
                <div className="option">
                  <div>
                    <b>复用刚才的译文</b>
                    <p>
                      两分钟内重复翻译同一段短文，直接显示上次的译文。只在内存保留最多 12
                      条，切换项目或锁屏时清空。重试会重新翻译。
                    </p>
                  </div>
                  <Toggle
                    label="复用刚才的译文"
                    on={prefs.reuseTranslations !== false}
                    change={(reuseTranslations) => amend({ reuseTranslations })}
                  />
                </div>
                {toggle('转写时显示悬浮字幕', 'subtitles', words.audioPrivacy)}
                {toggle(
                  '在本机保存对话',
                  'saveHistory',
                  '对话与引用的选文会加密保存在本机，最多保留 50 个对话。关闭后会删除已存记录。'
                )}
                <div className="privacyText">
                  <LockKeyhole />
                  <div>
                    <b>数据去向</b>
                    <p>
                      对话会把问题、选中的内容和近期上下文发送给当前模型。切换服务后，下一次提问将由新服务处理。
                    </p>
                    <p>系统声音只在本机转写。导出的字幕文件由你保管，未导出的字幕会在退出时清空。</p>
                    <p>
                      关闭窗口会隐藏到{mac ? '菜单栏' : '托盘'}
                      ，正在进行的转写会继续。要停止所有功能，请选择退出应用。
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
          <footer>
            {warning && <span role="alert">{warning}</span>}
            <div className="grow" />
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button disabled={saving} className="primary" onClick={submit}>
              保存
            </button>
          </footer>
        </div>
      </section>
    </div>
  )
}
