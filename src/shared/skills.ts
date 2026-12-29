import type { Tier } from './routing'
export type Skill = {
  tier?: Tier
  name: string
  title: string
  description: string
  instructions: string
  pinned: boolean
}
export type SkillRef = Pick<Skill, 'name' | 'title' | 'description' | 'pinned' | 'tier'>
export const skillPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export function validName(s: string) {
  return (
    s.length > 0 &&
    s.length <= 63 &&
    skillPattern.test(s) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(s)
  )
}

export function editableIntent(s: string) {
  return s
    .replace(/^\s*\[?\d{1,2}:\d\d(?::\d\d)?\]?\s+.*$/gm, '')
    .replace(/(?:https?:\/\/|www\.)[^\s，。]+/giu, '[网址]')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '[邮箱]')
    .replace(/\b(?:sk-|ghp_|Bearer\s+)[^\s,]+/gi, '[凭据]')
    .replace(/(?:\b\d{4}\s*[年/.–-]\s*)?\b\d{1,2}\s*[月/.–-]\s*\d{1,2}日?/g, '[日期]')
    .replace(/\+?\d[\d -]{6,}\d/g, '[号码]')
    .replace(/(?:[a-z]:\\|\/(?:home|Users)\/)[^\s]+/giu, '[路径]')
    .replace(/([\p{Script=Han}]{2,4})(先生|女士|小姐|さん|様)/gu, '[姓名]$2')
    .trim()
    .slice(0, 1000)
}
export function reusableIntent(requirements: string[]) {
  const rules = requirements.map((s) => s.trim()).filter(Boolean)
  if (!rules.length || rules.length > 10) throw new Error('INPUT')
  const result =
    '将以下按时间排列的要求写成可复用的操作步骤。后面的修改优先，删除矛盾的旧要求。不得保留具体人名、机构、地址、日期、原文、客户或示例数据。只写泛化后的规则和输出格式，不要保存任何本次的答案。要求：\n' +
    JSON.stringify(rules)
  if (result.length > 4000) throw Error('LIMIT')
  return result
}
