import { nameSchema } from '../harness/skills'
import { z } from 'zod'
import {
  actions,
  engines,
  languages,
  MAX_ANSWER,
  MAX_HISTORY,
  MAX_INSTRUCTION,
  MAX_SOURCE
} from '../shared/types'
const model = z
  .string()
  .trim()
  .max(160)
  .refine((s) => !s.startsWith('-') && !/[\x00-\x1f]/.test(s))
const source = z.object({ kind: z.enum(['selection', 'captions']), text: z.string().max(MAX_SOURCE) })
const previous = z.object({
  question: z.string().max(MAX_INSTRUCTION + 500),
  answer: z.string().max(MAX_ANSWER),
  source: source.optional()
})
export const taskSchema = z.object({
  selectionId: z.uuid().optional(),
  refresh: z.boolean().optional(),
  scope: z.string().max(80).optional(),
  id: z.uuid(),
  engine: z.enum(engines).optional(),
  task: z.object({
    action: z.enum(actions),
    instruction: z.string().max(MAX_INSTRUCTION),
    skill: nameSchema.optional(),
    source: source.optional(),
    history: z.array(previous).max(MAX_HISTORY)
  })
})
import { packs, defaultCaptionStyle } from '../shared/caption'
import { flows } from '../shared/screen'
export const screenFlowSchema = z.object({
  label: z.string().trim().min(1).max(32),
  instruction: z.string().trim().max(1200),
  source: z
    .string()
    .max(48)
    .regex(/^(?:auto|[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*)$/),
  target: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((t) => !/[\x00-\x1f\x7f]/.test(t)),
  opacity: z.number().min(20).max(100)
})
const screen = z
  .object({
    flows: z.array(screenFlowSchema).min(1).max(16),
    selected: z.number().int().min(0),
    hotkeys: z.boolean()
  })
  .refine((o) => o.selected < o.flows.length)
  .default(() => ({ flows: flows(), selected: 0, hotkeys: false }))
export const appearanceSchema = z.object({
  background: z.number().int().min(0).max(100),
  text: z.number().int().min(0).max(80),
  through: z.boolean()
})
export const settingsSchema = z.object({
  captionStyle: appearanceSchema.default(() => ({ ...defaultCaptionStyle })),
  captionEngine: z.enum(['model', ...packs]).default('model'),
  engine: z.enum(engines),
  models: z.record(z.enum(engines), model),
  receiveAudio: z.boolean().optional(),
  warmCodex: z.boolean().optional(),
  reuseTranslations: z.boolean().optional(),
  routes: z
    .partialRecord(
      z.enum(engines),
      z.object({ enabled: z.boolean(), quick: model, standard: model }).strict()
    )
    .optional(),
  target: z.enum(languages),
  fast: z.boolean(),
  baseURL: z.string().trim().max(1024),
  protocol: z.enum(['chat', 'responses']),
  tools: z.boolean(),
  autoSelection: z.boolean(),
  compatibility: z.boolean(),
  saveHistory: z.boolean(),
  subtitles: z.boolean(),
  screen,
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#955bea'),
  theme: z.enum(['system', 'light', 'dark'])
})
export const saveSchema = z.object({
  settings: settingsSchema,
  key: z.string().trim().max(4096).optional()
})
export const historySchema = z
  .array(
    z.object({
      id: z.uuid(),
      title: z.string().max(150),
      scope: z.string().max(80).optional(),
      updated: z.number().positive(),
      turns: z
        .array(
          previous.extend({
            id: z.uuid(),
            action: z.enum(actions),
            instruction: z.string().max(MAX_INSTRUCTION),
            skill: nameSchema.optional(),
            engine: z.enum(engines),
            model,
            tier: z.enum(['quick', 'standard', 'deep']).optional(),
            state: z.enum(['done', 'stopped', 'failed']),
            error: z.string().max(70).optional(),
            created: z.number().positive()
          })
        )
        .max(200)
    })
  )
  .max(50)
export function validate<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success) throw new Error('INPUT')
  return result.data
}
