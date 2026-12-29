export type Skill = {
  name: string
  title: string
  description: string
  instructions: string
  pinned: boolean
}
export type SkillRef = Pick<Skill, 'name' | 'title' | 'description' | 'pinned'>
export const skillPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export function validName(s: string) {
  return (
    s.length > 0 &&
    s.length <= 63 &&
    skillPattern.test(s) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(s)
  )
}
