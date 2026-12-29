import { jyutpingStarter } from '../shared/templates'
import { useState } from 'react'
import {
  AudioLines,
  ArrowRight,
  Check,
  Download,
  FileText,
  FolderOutput,
  LoaderCircle,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
  X
} from 'lucide-react'
import { type Skill } from '../shared/skills'
import { type Setup } from '../shared/events'
import { errorCode, message } from '../shared/errors'
import { labels } from '../shared/types'
import { Toggle, IconButton } from './ui'

const call = window.span.call
interface Props {
  setup: Setup
  seed: string
  close: () => void
  use: (s: Skill) => void
  lock: (busy: boolean) => void
  note: (text: string) => void
}
export function SkillDialog({ setup, seed, close, use, lock, note }: Props) {
  const [idea, write] = useState(seed)
  const [skill, edit] = useState<Skill>()
  const [busy, setBusy] = useState(false)
  const [confirm, verify] = useState<'remove' | 'codex'>()
  const [error, warn] = useState('')
  const [created, mark] = useState(false)
  const original = setup.skills.find((x) => x.name === skill?.name)
  const changed = skill && original && JSON.stringify(skill) !== JSON.stringify(original)
  const engine = labels[setup.settings.engine]
  function show(item?: Skill) {
    edit(item)
    warn('')
    mark(false)
    verify(undefined)
  }
  async function working(run: () => Promise<void>) {
    if (busy) return
    try {
      warn('')
      setBusy(true)
      lock(true)
      await run()
    } catch (e) {
      warn(message(errorCode(e)))
    } finally {
      setBusy(false)
      lock(false)
    }
  }
  function generate() {
    if (!idea.trim()) return
    void working(async () => {
      const item = await call('createSkill', idea.trim())
      show(item)
      mark(true)
      write('')
    })
  }
  const save = async () => {
    if (!skill) throw new Error('INVALID_SKILL')
    const saved = changed ? await call('editSkill', skill) : skill
    show(saved)
    return saved
  }
  function publish(target: 'codex' | 'folder') {
    void working(async () => {
      const s = await save()
      const ok = await call('publishSkill', { name: s.name, target })
      if (ok) note(target === 'codex' ? '已添加到 Codex，可用 $' + s.name + ' 调用。' : '已导出 SKILL.md')
    })
  }
  return (
    <div
      className="backdrop"
      onMouseDown={() => {
        if (!busy && !changed) close()
      }}
    >
      <section
        className="settings skills"
        role="dialog"
        aria-label="Skill 工作室"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <aside>
          <h2>我的 Skill</h2>
          <button className={!skill ? 'active' : ''} disabled={busy} onClick={() => show()}>
            <Plus />
            创建 Skill
          </button>
          <div className="skillList">
            {setup.skills.map((s) => (
              <button
                key={s.name}
                disabled={busy}
                className={s.name === skill?.name ? 'active' : ''}
                onClick={() => show(s)}
              >
                {s.pinned ? <Pin /> : <FileText />}
                <span>{s.title}</span>
              </button>
            ))}
          </div>
          <div className="grow" />
          <button
            disabled={busy}
            onClick={() =>
              working(async () => {
                const s = await call('importSkill')
                if (s) show(s)
              })
            }
          >
            <Upload />
            导入 SKILL.md
          </button>
        </aside>
        <div className="setContent">
          <header>
            <h2>{skill ? '编辑 Skill' : '创建 Skill'}</h2>
            <IconButton disabled={busy} label="关闭 Skill" onClick={close}>
              <X />
            </IconButton>
          </header>
          {!skill ? (
            <div className="setBody idea">
              <div className="ideaTitle">
                <span className="art">
                  <WandSparkles />
                </span>
                <h2>把常做的事，变成一个 Skill</h2>
              </div>
              <p>用一句话描述你想做的事。{engine} 会写好指令，保存在本机。</p>
              <textarea
                aria-label="描述技能"
                autoFocus
                placeholder="例如，选中日文单词后，标出假名、中文释义，再给两个自然的例句。"
                disabled={busy}
                value={idea}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing)
                    generate()
                }}
                maxLength={4000}
              />
              <h3>试试这些想法</h3>
              <div className="suggest">
                <button
                  disabled={busy}
                  onClick={() =>
                    working(async () => {
                      const saved = setup.skills.find(
                        (s) => s.instructions === jyutpingStarter.instructions
                      )
                      if (saved) {
                        show(saved)
                        return
                      }
                      const { title, instructions, label, tier } = jyutpingStarter
                      const added = await call('storeDraft', {
                        title,
                        instructions,
                        tier,
                        description: label,
                        name: 'cantonese-jyutping',
                        pinned: setup.skills.filter((s) => s.pinned).length < 3
                      })
                      show(added)
                      mark(true)
                    })
                  }
                >
                  <AudioLines />
                  粤拼跟读
                </button>
                {[
                  [
                    '日语精读',
                    '选中日语词句时，给出假名读音、自然中文翻译，解释容易混淆的语法，再给两个例句。'
                  ],
                  [
                    '视频笔记',
                    '把带时间码的字幕整理成三到五条要点。每条保留原始时间码和一句原文，结尾提出一个值得再看的问题。'
                  ],
                  [
                    '英文邮件',
                    '把我的意思写成简短自然的英文邮件。保留人名和数字，不擅自承诺时间，输出主题和正文。'
                  ]
                ].map(([name, text]) => (
                  <button disabled={busy} key={name} onClick={() => write(text)}>
                    {name}
                    <ArrowRight />
                  </button>
                ))}
              </div>
              <p className="skillHint">每个 Skill 都是可编辑的文字指令。LingoSpan 不会执行其中的脚本。</p>
            </div>
          ) : (
            <div className="setBody editor">
              {created && (
                <p className="saved">
                  <Check />
                  已保存到本机{skill.pinned ? '，已固定到划词浮条' : ''}
                </p>
              )}
              <div className="labelRow">
                <b>名称</b>
                <small>/{skill.name}</small>
              </div>
              <input
                aria-label="技能名称"
                maxLength={36}
                disabled={busy}
                value={skill.title}
                onChange={(e) => edit({ ...skill, title: e.target.value })}
              />
              <label>
                用途
                <input
                  maxLength={900}
                  disabled={busy}
                  value={skill.description}
                  onChange={(e) => edit({ ...skill, description: e.target.value })}
                />
              </label>
              <label>
                指令
                <textarea
                  disabled={busy}
                  aria-label="技能指令"
                  value={skill.instructions}
                  maxLength={12000}
                  onChange={(e) => edit({ ...skill, instructions: e.target.value })}
                />
              </label>
              <label>
                模型分级
                <select
                  aria-label="技能模型分级"
                  disabled={busy}
                  value={skill.tier || 'deep'}
                  onChange={(e) => edit({ ...skill, tier: e.target.value as Skill['tier'] })}
                >
                  <option value="quick">快速 · 翻译与改写</option>
                  <option value="standard">常规 · 解释与整理</option>
                  <option value="deep">深入 · 推理与分析</option>
                </select>
                <small>仅在当前服务开启「按任务选模型」时生效。</small>
              </label>
              <div className="option">
                <b>固定到划词浮条</b>
                <Toggle
                  disabled={busy}
                  label="固定到划词浮条"
                  on={skill.pinned}
                  change={(v) => edit({ ...skill, pinned: v })}
                />
              </div>
              {confirm ? (
                <div className="skillConfirm">
                  <p>
                    {confirm === 'codex'
                      ? '确认已检查指令。将写入 ~/.agents/skills/' +
                        skill.name +
                        '/SKILL.md，供 Codex 发现和使用。不会覆盖已有同名技能。'
                      : '从本机技能库删除这个 Skill？导出的副本会保留。'}
                  </p>
                  <button className="textAction" onClick={() => verify(undefined)}>
                    取消
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      confirm === 'codex'
                        ? publish('codex')
                        : working(async () => {
                            await call('removeSkill', skill.name)
                            show()
                          })
                    }
                  >
                    {confirm === 'codex' ? '确认添加' : '确认删除'}
                  </button>
                </div>
              ) : (
                <div className="fileButtons">
                  <button className="textAction" disabled={busy} onClick={() => verify('codex')}>
                    <FolderOutput />
                    添加到 Codex
                  </button>
                  <button className="textAction" disabled={busy} onClick={() => publish('folder')}>
                    <Download />
                    导出
                  </button>
                  <div className="grow" />
                  <IconButton label="删除技能" disabled={busy} onClick={() => verify('remove')}>
                    <Trash2 />
                  </IconButton>
                </div>
              )}
            </div>
          )}
          <footer>
            {error ? <span role="alert">{error}</span> : <small>{engine}</small>}
            <div className="grow" />
            {skill ? (
              <>
                <button
                  className="secondary"
                  disabled={!changed || busy}
                  onClick={() =>
                    working(async () => {
                      await save()
                      note('Skill 已保存')
                    })
                  }
                >
                  保存
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => working(async () => use(await save()))}
                >
                  <Sparkles />
                  立即使用
                </button>
              </>
            ) : busy ? (
              <>
                <button className="secondary" onClick={() => call('cancelSkill')}>
                  停止
                </button>
                <button className="primary" disabled>
                  <LoaderCircle className="spin" />
                  正在创建
                </button>
              </>
            ) : (
              <button className="primary" disabled={!idea.trim()} onClick={generate}>
                <Sparkles />
                一键创建
              </button>
            )}
          </footer>
        </div>
      </section>
    </div>
  )
}
