import { randomUUID } from 'node:crypto'
import { readFile, lstat, mkdir, rename, rm, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { validName, type Skill } from '../shared/skills'
import type { RuntimeConfig } from '../shared/types'
import { runTask } from './index'

const title = z
  .string()
  .trim()
  .min(1)
  .max(36)
  .refine((s) => !/[\n\r\0<>]/.test(s))
export const nameSchema = z.string().refine(validName)
export const skillSchema = z.object({
  name: nameSchema,
  tier: z.enum(['quick', 'standard', 'deep']).optional(),
  title,
  description: z
    .string()
    .trim()
    .min(1)
    .max(900)
    .refine((s) => !/[\r\n\0<>]/.test(s)),
  instructions: z
    .string()
    .trim()
    .min(1)
    .max(12000)
    .refine((s) => !s.includes('\0')),
  pinned: z.boolean()
})
export function validateSkill(input: unknown) {
  const parsed = skillSchema.safeParse(input)
  if (!parsed.success) throw new Error('INVALID_SKILL')
  return parsed.data
}
export function toMarkdown(input: Skill, internal = false) {
  const skill = validateSkill(input)
  return [
    '---',
    'name: ' + skill.name,
    'description: ' + JSON.stringify(skill.description),
    ...(internal
      ? [
          'metadata:',
          '  lingospan-title: ' + JSON.stringify(skill.title),
          '  lingospan-pinned: ' + JSON.stringify(String(skill.pinned)),
          ...(skill.tier ? ['  lingospan-tier: ' + JSON.stringify(skill.tier)] : [])
        ]
      : []),
    '---',
    '',
    skill.instructions,
    ''
  ].join('\n')
}

export function parseSkill(text: string): Skill {
  try {
    if (Buffer.byteLength(text) > 65536) throw new Error()
    const match = /^---\n([\s\S]*?)\n---\s*\n([\s\S]+)$/.exec(
      text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
    )
    if (!match || match[1].length > 8000) throw new Error()
    const header = parse(match[1], {
      schema: 'core',
      maxAliasCount: 0,
      strict: true,
      uniqueKeys: true,
      logLevel: 'error'
    })
    return validateSkill({
      ...header,
      title: header.metadata?.['lingospan-title'] || String(header.name).slice(0, 36),
      pinned: header.metadata?.['lingospan-pinned'] === 'true',
      ...(['quick', 'standard', 'deep'].includes(header.metadata?.['lingospan-tier'])
        ? { tier: header.metadata['lingospan-tier'] }
        : {}),
      instructions: match[2]
    })
  } catch {
    throw new Error('INVALID_SKILL')
  }
}
export function parseGenerated(text: string) {
  try {
    if (text.length > 25000) throw new Error()
    const first = text.indexOf('{'),
      last = text.lastIndexOf('}')
    if (first < 0 || last <= first) throw new Error()
    const raw = JSON.parse(text.slice(first, last + 1))
    return validateSkill({ ...raw, pinned: true })
  } catch {
    throw new Error('INVALID_SKILL')
  }
}

export async function generateSkill(
  config: RuntimeConfig,
  intent: string,
  signal: AbortSignal,
  transport?: typeof fetch
) {
  if (!intent.trim() || intent.length > 4000) throw new Error('INPUT')
  const instruction = [
    'Create a single reusable text skill from the request below. Design the skill; do not carry out the sample task.',
    'Return only valid JSON (no fences), with four fields: name, title, description, instructions.',
    'name is a unique lowercase English kebab-case slug of 3 to 45 letters, digits or single hyphens.',
    'Use the user language for all other fields. title is a compact menu command of up to 14 characters.',
    'description is one sentence specifying when to use it. No angle brackets. instructions is an imperative Markdown string.',
    'Write only the relevant steps, output format and essential constraints. Make these instructions work for later inputs including selected text or video transcripts.',
    'Do not embed private sample content. No executable files, shell commands or tool use. Keep the skill useful without external side effects.',
    'Skill request (JSON string):',
    JSON.stringify(intent.trim())
  ].join('\n')
  const out = await runTask(
    { ...config, forcedTier: 'deep' },
    { action: 'ask', instruction, history: [] },
    () => {},
    signal,
    transport
  )
  signal.throwIfAborted()
  return parseGenerated(out)
}

async function safeFolder(folder: string) {
  const st = await lstat(folder)
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('INVALID_SKILL')
}
async function skillFile(folder: string, name: string) {
  if (!validName(name)) throw new Error('INVALID_SKILL')
  await safeFolder(folder)
  const dir = join(folder, name)
  await safeFolder(dir)
  const file = join(dir, 'SKILL.md')
  const st = await lstat(file)
  if (!st.isFile() || st.isSymbolicLink() || st.size > 65536) throw new Error('INVALID_SKILL')
  return file
}

export async function readSkill(folder: string, name: string) {
  const path = await skillFile(folder, name)
  const skill = parseSkill(await readFile(path, 'utf8'))
  if (skill.name !== name) throw new Error('INVALID_SKILL')
  return skill
}

export async function writeNew(root: string, skill: Skill, internal = false) {
  const md = toMarkdown(skill, internal)
  await mkdir(root, { recursive: true, mode: 0o700 })
  await safeFolder(root)
  const folder = join(root, skill.name)
  try {
    await mkdir(folder, { mode: 0o700 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('SKILL_EXISTS')
    throw new Error('SKILL_WRITE')
  }
  await writeFile(join(folder, 'SKILL.md'), md, { flag: 'wx', mode: 0o600 })
  return folder
}

export class Library {
  constructor(readonly root: string) {}
  async list() {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    await safeFolder(this.root)
    const found: Skill[] = []
    for (const e of await readdir(this.root, { withFileTypes: true })) {
      if (!e.isDirectory() || !validName(e.name)) continue
      try {
        found.push(await readSkill(this.root, e.name))
      } catch {
        /* Don't load broken or linked files. */
      }
    }
    return found.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
  }
  async add(skill: Skill, generated = false) {
    if ((await this.list()).filter((s) => s.pinned).length >= 3) skill = { ...skill, pinned: false }
    // The model can generate a duplicate slug. Keep both skills without
    // overwriting an existing directory. Imports and public exports stay strict.
    const stem = skill.name.slice(0, 58).replace(/-+$/, '')
    for (let i = 1; i <= 99; i++) {
      const entry = i === 1 ? skill : { ...skill, name: stem + '-' + i }
      try {
        await writeNew(this.root, entry, true)
        return entry
      } catch (e) {
        if (!generated || (e as Error).message !== 'SKILL_EXISTS') throw e
      }
    }
    throw new Error('SKILL_EXISTS')
  }
  async save(changed: Skill) {
    const skill = validateSkill(changed)
    if (skill.pinned && (await this.list()).filter((s) => s.name !== skill.name && s.pinned).length >= 3)
      throw new Error('PIN_LIMIT')
    const path = await skillFile(this.root, skill.name)
    const tmp = path + '.' + randomUUID() + '.tmp'
    await writeFile(tmp, toMarkdown(skill, true), { mode: 0o600, flag: 'wx' })
    await rename(tmp, path)
    return skill
  }
  async remove(name: string) {
    const path = await skillFile(this.root, name)
    await rm(path)
    // Intentionally never recursively delete a user-editable skill directory.
    const { rmdir } = await import('node:fs/promises')
    await rmdir(join(this.root, name)).catch(() => {})
  }
}
