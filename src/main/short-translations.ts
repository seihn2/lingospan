import { createHash } from 'node:crypto'
import type { RuntimeConfig, Task } from '../shared/types'
import type { Tier } from '../shared/routing'
type Translation = { model: string; tier: Tier; text: string }
export class ShortTranslations {
  private entries = new Map<string, { value: Translation; until: number; timer: NodeJS.Timeout }>()
  private epoch = 0
  key(task: Task, c: RuntimeConfig, project: string) {
    if (
      task.action !== 'translate' ||
      task.source?.kind !== 'selection' ||
      task.source.text.length > 1600 ||
      task.history.length ||
      task.skill
    )
      return ''
    return (
      this.epoch +
      '-' +
      createHash('sha256')
        .update(
          JSON.stringify([
            task,
            c.engine,
            c.model,
            c.target,
            c.api?.baseURL,
            c.api?.protocol,
            c.routing,
            c.fast,
            project
          ])
        )
        .digest('hex')
    )
  }
  get(key: string) {
    const e = this.entries.get(key)
    if (e && e.until > Date.now()) return e.value
    return
  }
  put(key: string, value: Translation) {
    if (!key.startsWith(this.epoch + '-') || !value.text.trim() || value.text.length > 4000) return
    this.drop(key)
    if (this.entries.size >= 12) this.drop(this.entries.keys().next().value!)
    const timer = setTimeout(() => this.drop(key), 120000)
    timer.unref()
    this.entries.set(key, { value, until: Date.now() + 120000, timer })
  }
  private drop(key: string) {
    clearTimeout(this.entries.get(key)?.timer)
    this.entries.delete(key)
  }
  clear() {
    this.epoch++
    for (const key of this.entries.keys()) this.drop(key)
  }
}
