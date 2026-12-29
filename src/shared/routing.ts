import type { Engine, Preferences, Task, RuntimeConfig } from './types'

export type Tier = 'quick' | 'standard' | 'deep'
export type Route = { enabled: boolean; quick: string; standard: string }
export type Routes = Partial<Record<Engine, Route>>
export const tierNames: Record<Tier, string> = { quick: '快速', standard: '常规', deep: '深入' }
export function routingFor(p: Pick<Preferences, 'routes'>, engine: Engine): Route {
  return (
    p.routes?.[engine] ?? {
      enabled: engine === 'codex-cli' || engine === 'codex-app',
      quick: '',
      standard: ''
    }
  )
}
// Local rules only. No classification call, no forwarding to a different provider.
export function classify(task: Task, overlay = false): Tier {
  if (overlay) return 'quick'
  const size = (task.source?.text.length || 0) + task.instruction.length
  const context = task.history.reduce(
    (sum, h) => sum + h.answer.length + h.question.length + (h.source?.text.length || 0),
    0
  )
  const act = task.action
  const question = task.instruction.trim()
  if (
    task.skill ||
    task.context?.references?.length ||
    task.context?.hasLibrary ||
    task.source?.kind === 'captions' ||
    size > 4800 ||
    context > 6200 ||
    /分析|推理|解題|解题|算法|逐字|比较|比較|troubleshoot|analy[sz]e\b|深入|推导|推導|核对|核對|对比|對比|论证|論證|逐句分析|架构|架構|证明|證明|debug|prove\b|compar(?:e|ison)\b|cross.check|diagnos|検証|詳しく/iu.test(
      question
    )
  )
    return 'deep'
  if (act === 'summary' || task.history.length || size > 1600 || task.context?.rules) return 'standard'
  if (act === 'translate' || act === 'polish' || (act === 'explain' && size < 400)) return 'quick'
  if (act === 'ask') {
    const direct = question.replace(/^(?:(?:请|請|帮我|幫我|麻烦|麻煩|麻烦你|麻煩你|please)\s*)+/iu, '')
    if (
      /^(?:(?:把|將|将)?(?:这|這|那)(?:段|个|個|句|些)(?:話|话|文字|文本|內容|内容)?\s*)?(?:翻[译譯]|[译譯翻][为為成]|[润潤]色|[纠糾][错錯]|改[写寫]|校[对對]|translate\b|polish\b|proofread\b|翻訳)/iu.test(
        direct
      )
    )
      return 'quick'
    if (
      size <= 450 &&
      /(?:怎么[说說讀读]|怎麼[说說讀读]|什[么麼]意思|是什[么麼]含[義义]|怎么翻[译譯]?|怎麼翻[译譯]?|how (?:do you say|to pronounce)|what does .+ mean|訳して|の意味)[呢吗嗎呀]?[\s?？。!！]*$/iu.test(
        direct
      )
    )
      return 'quick'
  }
  return 'standard'
}
export function selectRoute(config: RuntimeConfig, task: Task, skill?: string) {
  const route = config.routing
  const tier = route?.enabled ? config.forcedTier || (skill ? 'deep' : classify(task)) : 'deep'
  const candidate = tier === 'deep' ? undefined : route?.[tier]?.trim()
  const family =
    !candidate && tier !== 'deep' && config.engine.startsWith('codex')
      ? tier === 'quick'
        ? 'luna'
        : 'sol'
      : undefined
  return { tier, model: candidate || config.model?.trim() || undefined, family } as const
}
export function familyModel(models: string[], family: 'luna' | 'sol') {
  // Compare numeric versions, not catalog order or alphabetical order.
  const valid = models.flatMap((model) => {
    const m = /^gpt-(\d+)(?:\.(\d+))?-(luna|sol)$/i.exec(model)
    return m && m[3].toLowerCase() === family ? [{ model, major: +m[1], minor: +(m[2] || 0) }] : []
  })
  return valid.sort((a, b) => b.major - a.major || b.minor - a.minor)[0]?.model
}
