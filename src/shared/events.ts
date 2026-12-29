import type { CardDraft, Doc, Notebook, Project } from './notebook'
import type { JapaneseResult } from './japanese'
import type { CaptionStyle, Pack, PackStatus } from './caption'
import type { Skill, SkillRef } from './skills'
import type { Action, BackendStatus, Cue, Engine, Preferences, Task, Thread } from './types'

import type { ScreenFlow, OverlayData } from './screen'
export type AudioStatus = 'idle' | 'loading' | 'listening' | 'finishing'
export type Playback = { bytes: Uint8Array; token: string; speed: 1 | 0.8 }
export type Listening = {
  on: boolean
  mask: 'show' | 'source' | 'hidden'
  speed: 1 | 0.8
  clips: number[]
  hotkeys: boolean
  playing?: number
}
export type AudioInfo = {
  session?: string
  practice?: Listening
  status: AudioStatus
  level: number
  count: number
  partial: string
  last?: Cue
  error?: string
}
export type Setup = {
  floating: boolean
  captionKey: string
  packStatus: PackStatus
  interpreting?: { target: string; waiting: number }
  settings: Preferences
  hasKey: boolean
  installed: boolean
  progress?: number
  screenKey: boolean
  shortcut: string
  selectionReady: boolean
  system: 'darwin' | 'win32' | 'other'
  history: Thread[]
  skills: Skill[]
  audio?: AudioInfo
  cues?: Cue[]
  historyError?: string
  appVersion: string
}
export type View = 'desk' | 'selection' | 'caption' | 'quick' | 'layer'
export type QuickSelection = {
  id: string
  projectName?: string
  scope?: string
  text: string
  action: Action
  skill?: SkillRef
  settings: Preferences
}
export type EventData =
  | { type: 'replyMedia'; id: string; media: import('./answer').ReplyAsset[] }
  | { type: 'stopReading'; clear?: boolean }
  | { type: 'warmPlayback' }
  | { type: 'readVoice'; job: import('./voice').ReadJob }
  | { type: 'cancelVoice'; id: string }
  | ({ type: 'voiceBlock' } & import('./voice').VoiceBlock)
  | ({ type: 'voiceEnd' } & import('./voice').VoiceEnd)
  | { type: 'voiceProgress'; id: string; complete: boolean }
  | { type: 'projectCues'; audio?: AudioInfo; cues: Cue[] }
  | { type: 'modelUsed'; reused?: boolean; id: string; model: string; tier: import('./routing').Tier }
  | { type: 'delta'; id: string; text: string }
  | { type: 'finish'; id: string; error?: string }
  | { type: 'painting'; active: boolean }
  | { type: 'paint'; data: OverlayData }
  | { type: 'quick'; payload: QuickSelection }
  | { type: 'clearQuick' }
  | { type: 'handoff'; thread: Thread }
  | { type: 'picked'; text: string; action: Action; skill?: string }
  | { type: 'notebookChanged' }
  | { type: 'skills'; skills: Skill[] }
  | { type: 'notice'; code: string }
  | { type: 'packs'; status: PackStatus; error?: string }
  | { type: 'interpreting'; waiting: number; target: string; error?: string }
  | { type: 'replay'; clip: Playback }
  | { type: 'corrected'; cue: Cue; index: number }
  | { type: 'translated'; index: number; cue: Cue }
  | { type: 'audio'; state: AudioInfo; cue?: Cue }
  | { type: 'download'; progress: number | null; installed: boolean; error?: string }
  | { type: 'display'; accent: string; theme: Preferences['theme'] }
  | { type: 'open'; page: 'settings' | 'captions' | 'chat' | 'screen' }
  | { type: 'barCleared' }
  | { type: 'barLibrary'; id: string; items: SkillRef[]; open: boolean }
  | { type: 'bar'; id: string; pinned: SkillRef[]; accent: string; theme: Preferences['theme'] }
  | { type: 'captionStyle'; style: CaptionStyle }
  | { type: 'float'; enabled: boolean; captionKey: string }
export interface Commands {
  voiceStart: [import('./voice').ReadJob, void]
  voiceBlock: [import('./voice').VoiceBlock, void]
  voiceEnd: [import('./voice').VoiceEnd, void]
  voiceOpen: [import('./voice').NativeRead, string]
  voiceLine: [import('./voice').NativeLine, void]
  voiceClose: [string, void]
  lookup: [string, JapaneseResult]
  notebook: [undefined, Notebook]
  saveCard: [{ scope: string; draft: CardDraft }, boolean]
  discardCard: [string, void]
  exportCards: [{ scope: string; ids: string[]; format?: 'anki' | 'exchange' }, boolean]
  chooseCards: [undefined, CardDraft[] | null]
  importCards: [{ scope: string; entries: CardDraft[] }, number]
  changeProject: [{ scope: string; select?: string; update?: Project; remove?: string }, Notebook]
  importDoc: [undefined, Doc | null]
  ocrLanguages: [undefined, string[]]
  translateScreen: [ScreenFlow | null, void]
  icon: [Uint8Array, void]
  editSelection: [
    { turn: string; op: 'apply' | 'undo' | 'status' },
    'ready' | 'applied' | 'restored' | 'check' | 'copy'
  ]
  quickReady: [string, void]
  quickInit: [undefined, QuickSelection | null]
  handoff: [Thread, void]
  init: [undefined, Setup]
  scan: [undefined, BackendStatus[]]
  models: [Engine, string[]]
  save: [{ settings: Preferences; key?: string }, Omit<Setup, 'history' | 'skills'>]
  remember: [Thread[], void]
  start: [
    { selectionId?: string; refresh?: boolean; id: string; task: Task; scope?: string; engine?: Engine },
    void
  ]
  cancel: [string, void]
  download: ['online' | 'choose' | 'stop', void]
  getPack: [Pack | 'stop', void]
  interpret: [boolean, void]
  practice: [{ session: string; on: boolean; mask: Listening['mask']; speed: Listening['speed'] }, void]
  replay: [{ session: string; index: number; previous: boolean }, void]
  replayDone: [string, void]
  correct: [{ session: string; index: number; text: string }, void]
  capture: ['start' | 'stop', void]
  export: ['srt' | 'vtt' | 'txt', boolean]
  float: [boolean, void]
  captionStyle: [Partial<CaptionStyle>, void]
  previewCaption: [Pick<CaptionStyle, 'background' | 'text'>, void]
  skillBar: [{ id: string; open: boolean }, void]
  barCombine: [
    { id: string; keys: string[] },
    Pick<Skill, 'title' | 'instructions'> & { tier: import('./routing').Tier }
  ]
  barPin: [{ id: string; name: string; pinned: boolean }, void]
  barCreate: [
    { id: string; title: string; instructions: string; tier: import('./routing').Tier; pinned: boolean },
    SkillRef
  ]
  pick: [{ id: string; action: Action; skill?: string }, void]
  draftSkill: [string[], Skill]
  trySkill: [{ draft: Skill; sample: string }, string]
  storeDraft: [Skill, Skill]
  createSkill: [string, Skill]
  cancelSkill: [undefined, void]
  editSkill: [Skill, Skill]
  removeSkill: [string, void]
  publishSkill: [{ name: string; target: 'codex' | 'folder' }, boolean]
  importSkill: [undefined, Skill | null]
  copy: [string, void]
  window: ['close' | 'minimize' | 'zoom' | 'show' | 'open-captions' | 'quit', void]
  link: ['model' | 'terms' | 'project' | 'permissions', void]
}
export interface Bridge {
  view: View
  call: <K extends keyof Commands>(
    key: K,
    ...args: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
  ) => Promise<Commands[K][1]>
  listen: (callback: (event: EventData) => void) => () => void
}
