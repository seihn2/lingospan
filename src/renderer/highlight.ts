import hljs from 'highlight.js/lib/core'
import python from 'highlight.js/lib/languages/python'
import js from 'highlight.js/lib/languages/javascript'
import ts from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import shell from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import html from 'highlight.js/lib/languages/xml'
import sql from 'highlight.js/lib/languages/sql'
import java from 'highlight.js/lib/languages/java'
import cpp from 'highlight.js/lib/languages/cpp'
import rust from 'highlight.js/lib/languages/rust'
import go from 'highlight.js/lib/languages/go'
for (const [id, lang] of Object.entries({
  python,
  javascript: js,
  typescript: ts,
  json,
  bash: shell,
  css,
  xml: html,
  sql,
  java,
  cpp,
  rust,
  go
}))
  hljs.registerLanguage(id, lang)
export function paint(el: HTMLElement) {
  const language = el.dataset.lang || ''
  const code = el.textContent || ''
  if (!code || code.length > 40000 || !hljs.getLanguage(language)) return
  el.innerHTML = hljs.highlight(code, { language, ignoreIllegals: true }).value
}
