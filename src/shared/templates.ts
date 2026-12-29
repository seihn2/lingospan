import type { Tier } from './routing'
import type { Skill, SkillRef } from './skills'

export type Starter = { title: string; label: string; instructions: string; tier: Tier; keywords: string }
export const starters: Starter[] = [
  {
    title: '日语标音',
    label: '给汉字标假名，保留原来的断句',
    tier: 'quick',
    keywords: '日語 標音 读音 ふりがな 注音 五十音 furigana',
    instructions:
      '按原句顺序给日文汉字标注平假名，格式为「漢字（かんじ）」。保留原来的假名、标点和换行，不重复注音。专名读音不确定时标明，不要猜。'
  },
  {
    title: '拆解长句',
    label: '先找主干，再看修饰和省略',
    tier: 'standard',
    keywords: '長句 文法 语法 語法 句子 分析 N1',
    instructions:
      '先用目标语言简要解释整句。按意思把原句分成几段，保留原文。找出主干、修饰关系、被省略的主语和关键语法。最后只解释最容易误读的一处。'
  },
  {
    title: '双语对照',
    label: '逐句保留原文和中文译文',
    tier: 'quick',
    keywords: '雙語 對照 翻译 翻譯 translation',
    instructions:
      '按句逐一输出原文和自然的译文，译成设置中的目标语言。每组之间空一行。不加标题，保留人名、数字、术语和原有语气。'
  },
  {
    title: '提取生词',
    label: '挑出值得记的词和固定搭配',
    tier: 'standard',
    keywords: '生詞 单词 詞彙 词汇 英文 词组 单词本 vocabulary',
    instructions:
      '从选文中挑出至多五个关键生词或固定搭配。每项给出原形、读音、用目标语言解释的语境义和原文中的短例。不要补造原文内容。'
  },
  {
    title: '礼貌回复',
    label: '用原文的语言拟一份简短回复',
    tier: 'quick',
    keywords: '禮貌 回覆 邮件 郵件 英语 日文 敬语 email',
    instructions:
      '用来信的语言写一段简短自然的礼貌回复。保留对方的称呼、数字和日期。不擅自答应条件，也不杜撰个人信息。需要确认的地方留空。只输出回复正文。'
  },
  {
    title: '整理待办',
    label: '列出事项、负责人和时间',
    tier: 'standard',
    keywords: '待辦 任务 会议 纪要 to-do todo',
    instructions:
      '把原文明确约定的事项整理成短清单。每项列出事项、负责人、时间和对应原话。未明确的信息标为待确认，不把建议写成承诺。'
  },
  {
    title: '提炼一句话',
    label: '只留最重要的结论和限定条件',
    tier: 'quick',
    keywords: '摘要 總結 濃縮 缩短 压缩',
    instructions: '把选文用目标语言概括成一句话，保留最重要的结论、关键数字与限制条件，不加标题或套话。'
  },
  {
    title: '检查论证',
    label: '区分事实、推断和缺失证据',
    tier: 'deep',
    keywords: '論證 分析 逻辑 邏輯 证据 研究 paper',
    instructions:
      '指出作者的中心论点，再逐项列出对应的原文证据。分清事实与推断，标明缺失的前提、其他可能解释和最值得补查的证据。不要把文中没有的内容当成事实。'
  },
  {
    title: '粤拼跟读',
    label: '看港式口语和声调，点一句听粤语',
    tier: 'quick',
    keywords: '粵拼 粵語 粤语 廣東話 发音 發音 香港 跟讀 jyutping cantonese 声调 读音',
    instructions:
      '將每個句子寫成三行。第一行是繁體中文書面語，第二行是自然的香港粵語口語，第三行按第二行逐字寫香港語言學學會粵拼，每個音節以 1 至 6 的數字標聲調，以空格分開。保留意思、語氣和人名。每組之間空一行，組內不空行。只輸出這三行一組的正文，不加標題、標籤、Markdown 或播放連結。'
  }
]
export const jyutpingStarter = starters[8]
export function matchesSkill(item: SkillRef | Starter, query: string) {
  const text = (
    'name' in item ? [item.title, item.name, item.description] : [item.title, item.label, item.keywords]
  )
    .join(' ')
    .normalize('NFKC')
    .toLowerCase()
  return query
    .trim()
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

// User skills are slugs. Prefix template IDs so a user name can never shadow a starter.
export const starterKey = (s: Starter) => 'starter/' + starters.indexOf(s)
export function combineSkills(keys: string[], library: Skill[]) {
  if (keys.length < 2 || keys.length > 4 || new Set(keys).size !== keys.length)
    throw Error('INVALID_SKILL')
  const parts = keys.map((key) => {
    const part = key.startsWith('starter/')
      ? starters.find((s) => starterKey(s) === key)
      : library.find((s) => s.name === key)
    if (!part) throw Error('INVALID_SKILL')
    return part
  })
  const tier: Tier = parts.some((s) => !s.tier || s.tier === 'deep')
    ? 'deep'
    : parts.some((s) => s.tier === 'standard')
      ? 'standard'
      : 'quick'
  const instructions = [
    '针对同一段选文，依次完成下列任务。以各项名称为小标题，格式和字数要求只适用于所在的部分。',
    ...parts.map((s, i) => i + 1 + '. ' + s.title + '\n' + s.instructions)
  ].join('\n\n')
  if (instructions.length > 12000) throw Error('SKILL_TOO_LONG')
  // Keep each name legible within the editable 36 UTF-16 units, including non-BMP characters.
  const width = Math.floor((36 - (parts.length - 1) * 3) / parts.length)
  const title = parts
    .map((s) =>
      s.title.length <= width
        ? s.title
        : s.title
            .slice(0, width - 1)
            .replace(/[\ud800-\udbff]$/, '')
            .trimEnd() + '…'
    )
    .join(' + ')
  return { title, instructions, tier }
}
