import { routingFor } from '../shared/routing'
import { activeProject, blankBook, notebookSchema, type Notebook } from '../shared/notebook'
import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { initialPreferences, type Preferences, type Thread, type RuntimeConfig } from '../shared/types'
import { historySchema, settingsSchema } from './validate'
import { normalizeURL } from '../harness/api'

const diskSchema = z.object({ prefs: settingsSchema, secret: z.string().max(32768).optional() })
function update(path: string, content: Buffer | string) {
  const tmp = path + '.writing'
  writeFileSync(tmp, content, { mode: 0o600 })
  renameSync(tmp, path)
}
function encrypted(text: string) {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('VAULT')
  return safeStorage.encryptString(text)
}
function decrypt(data: Buffer) {
  try {
    return safeStorage.decryptString(data)
  } catch {
    throw new Error('VAULT')
  }
}

export class Storage {
  private folder = app.getPath('userData')
  private config = join(this.folder, 'preferences.json')
  private journal = join(this.folder, 'notebook.enc')
  private data: Notebook = blankBook()
  notebookError = false
  get notebook() {
    return this.data
  }
  get project() {
    return activeProject(this.data)
  }
  changeBook(updateState: (next: Notebook) => void) {
    if (this.notebookError) throw Error('NOTEBOOK')
    const next = structuredClone(this.data)
    updateState(next)
    const checked = notebookSchema.safeParse(next)
    if (!checked.success) throw Error('LIMIT')
    const raw = JSON.stringify(checked.data)
    if (Buffer.byteLength(raw) > 12 * 1024 * 1024) throw Error('LIMIT')
    update(this.journal, encrypted(raw))
    this.data = checked.data
  }
  private archive = join(this.folder, 'history.enc')
  private secret = ''
  private prefs: Preferences = structuredClone(initialPreferences)
  private blocked = false
  readonly model = join(this.folder, 'models', 'sensevoice-int8')
  configError?: string

  constructor() {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 })
    if (existsSync(this.journal)) {
      try {
        if (statSync(this.journal).size > 32 * 1024 * 1024) throw Error('NOTEBOOK')
        this.data = notebookSchema.parse(JSON.parse(decrypt(readFileSync(this.journal))))
      } catch {
        this.notebookError = true
      }
    }
    if (existsSync(this.config)) {
      try {
        const value = diskSchema.parse(JSON.parse(readFileSync(this.config, 'utf8')))
        this.prefs = value.prefs
        this.secret = value.secret || ''
      } catch {
        this.configError = 'CONFIG'
      }
    }
  }
  get settings() {
    return this.prefs
  }
  get hasKey() {
    return !!this.secret
  }
  runtime(engine: Preferences['engine'] = this.prefs.engine): RuntimeConfig {
    const p = { ...this.prefs, engine }
    const api =
      p.engine === 'api'
        ? {
            baseURL: p.baseURL,
            protocol: p.protocol,
            tools: p.tools,
            receiveAudio: p.receiveAudio,
            key: this.secret ? decrypt(Buffer.from(this.secret, 'base64')) : undefined
          }
        : undefined
    return {
      engine: p.engine,
      model: p.models[p.engine] || undefined,
      routing: routingFor(p, p.engine),
      target: p.target,
      fast: p.fast,
      api
    }
  }
  save(prefs: Preferences, key?: string) {
    const normalized = prefs.baseURL ? normalizeURL(prefs.baseURL) : ''
    if (prefs.engine === 'api' && !normalized) throw new Error('API_ORIGIN')
    if (prefs.engine === 'api' && !prefs.models.api.trim()) throw new Error('API_MODEL')
    if (prefs.saveHistory && !this.prefs.saveHistory) encrypted('check')
    if ((key && !normalized) || (key && /[\x00-\x1f\x7f]/.test(key))) throw new Error('API_KEY')
    const secret =
      key !== undefined
        ? key
          ? encrypted(key).toString('base64')
          : ''
        : normalized === this.prefs.baseURL
          ? this.secret
          : ''
    const next = { ...prefs, baseURL: normalized }
    update(this.config, JSON.stringify({ prefs: next, secret }))
    const clear = this.prefs.saveHistory && !next.saveHistory
    this.prefs = next
    this.secret = secret
    this.configError = undefined
    if (clear) {
      rmSync(this.archive, { force: true })
      this.blocked = false
    }
  }
  loadHistory(): Thread[] {
    if (!this.prefs.saveHistory || !existsSync(this.archive)) return []
    try {
      if (statSync(this.archive).size > 32 * 1024 * 1024) throw new Error('HISTORY')
      return historySchema.parse(JSON.parse(decrypt(readFileSync(this.archive))))
    } catch {
      this.blocked = true
      throw new Error('HISTORY')
    }
  }
  remember(list: Thread[]) {
    if (!this.prefs.saveHistory) return
    if (this.blocked) throw new Error('HISTORY')
    const data = JSON.stringify(list)
    if (Buffer.byteLength(data) > 12 * 1024 * 1024) throw new Error('HISTORY')
    if (!list.length) {
      rmSync(this.archive, { force: true })
      return
    }
    update(this.archive, encrypted(data))
  }
}
