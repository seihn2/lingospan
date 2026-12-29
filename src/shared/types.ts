import type { Tier, Route, Routes } from './routing'
import type { ProjectContext, Glossary } from './notebook'
import { flows, type ScreenPreferences } from './screen'
export const engines = ['codex-app', 'codex-cli', 'claude', 'agy', 'api'] as const
export type Engine = (typeof engines)[number]
export const labels: Record<Engine, string> = {
  'codex-app': 'Codex App',
  'codex-cli': 'Codex CLI',
  claude: 'Claude Code',
  agy: 'Antigravity',
  api: '自定义 API'
}
export const actions = ['ask', 'translate', 'explain', 'summary', 'polish'] as const
export type Action = (typeof actions)[number]
export const actionTitles: Record<Action, string> = {
  ask: '提问',
  translate: '翻译',
  explain: '解释',
  summary: '总结',
  polish: '润色'
}
export const languages = [
  '简体中文',
  '繁體中文',
  'English',
  '日本語',
  '한국어',
  '粤语',
  'Français',
  'Deutsch',
  'Español'
] as const
export type Language = (typeof languages)[number]
export type Cue = { corrected?: boolean; start: number; end: number; text: string; translation?: string }
export type Source = { kind: 'selection' | 'captions'; text: string }
export type History = { question: string; answer: string; source?: Source }
export interface Task {
  context?: ProjectContext
  action: Action
  instruction: string
  skill?: string
  source?: Source
  history: History[]
}
export type Protocol = 'chat' | 'responses'
import { defaultCaptionStyle, type CaptionStyle, type CaptionEngine } from './caption'
export interface Preferences {
  receiveAudio?: boolean
  warmCodex?: boolean
  reuseTranslations?: boolean
  routes?: Routes
  captionEngine: CaptionEngine
  captionStyle: CaptionStyle
  engine: Engine
  models: Record<Engine, string>
  target: Language
  fast: boolean
  baseURL: string
  protocol: Protocol
  tools: boolean
  autoSelection: boolean
  compatibility: boolean
  saveHistory: boolean
  subtitles: boolean
  screen: ScreenPreferences
  accent: string
  theme: 'system' | 'light' | 'dark'
}
export const initialPreferences: Preferences = {
  captionEngine: 'model',
  captionStyle: { ...defaultCaptionStyle },
  screen: { flows: flows(), selected: 0, hotkeys: false },
  engine: 'codex-app',
  models: { 'codex-app': '', 'codex-cli': '', claude: '', agy: '', api: '' },
  target: '简体中文',
  fast: false,
  warmCodex: true,
  baseURL: '',
  protocol: 'chat',
  tools: false,
  autoSelection: false,
  compatibility: false,
  saveHistory: false,
  subtitles: true,
  accent: '#955bea',
  theme: 'dark'
}
export interface RuntimeConfig {
  routing?: Route
  forcedTier?: Tier
  onMedia?: (media: import('./answer').ReplyAsset[]) => void
  onModel?: (model: string, tier: Tier) => void
  glossary?: Glossary[]
  engine: Engine
  model?: string
  fast?: boolean
  target: string
  api?: { baseURL: string; key?: string; protocol: Protocol; tools?: boolean; receiveAudio?: boolean }
}
export interface BackendStatus {
  engine: Engine
  found: boolean
  version?: string
  error?: string
}
export type MessageState = 'streaming' | 'done' | 'failed' | 'stopped'
export interface Turn extends History {
  reused?: boolean
  tier?: Tier
  id: string
  action: Action
  instruction: string
  skill?: string
  engine: Engine
  model: string
  state: MessageState
  error?: string
  created: number
}
export interface Thread {
  scope?: string
  id: string
  title: string
  turns: Turn[]
  updated: number
}
export const MAX_SOURCE = 48000
export const MAX_ANSWER = 180000
export const MAX_INSTRUCTION = 8000
export const MAX_CONTEXT = 56000
export const MAX_HISTORY = 10
export const MODEL_INFO =
  'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17'
export const MODEL_TERMS = 'https://huggingface.co/FunAudioLLM/SenseVoiceSmall'
export const PROJECT_URL = 'https://github.com/seihn2/lingospan'
