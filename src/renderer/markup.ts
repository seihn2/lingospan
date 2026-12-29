import { Marked } from 'marked'
import DOMPurify from 'dompurify'

// Restrict the grammar at the Markdown boundary. Math and code renderers
// receive only text nodes, never arbitrary HTML, resource URLs or style rules.
const escapeText = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const mathToken = (src: string) => {
  const pair = src.startsWith('\\(')
    ? '\\)'
    : src.startsWith('\\[')
      ? '\\]'
      : src.startsWith('$$')
        ? '$$'
        : src.startsWith('$')
          ? '$'
          : ''
  if (!pair) return
  const sample = src.slice(0, 8192)
  const end = sample.indexOf(pair, pair.length)
  if (end <= pair.length) return
  const text = src.slice(pair.length, end)
  if (pair === '$' && (/^\s|\s$|\n/.test(text) || /^\d/.test(src.slice(end + 1)))) return
  return {
    type: 'equation',
    raw: src.slice(0, end + pair.length),
    text,
    display: pair === '$$' || pair === '\\]'
  }
}
const parser = new Marked({
  async: false,
  gfm: true,
  breaks: true,
  renderer: {
    html: () => '',
    image: ({ text }) => escapeText(text),
    link({ tokens }) {
      return this.parser.parseInline(tokens)
    }
  },
  extensions: [
    {
      name: 'equation',
      level: 'inline',
      start(src) {
        const at = src.search(/\$|\\[([]/)
        return at === -1 ? undefined : at
      },
      tokenizer: mathToken,
      renderer(t) {
        return (
          '<span data-formula="' +
          (t.display ? 'display' : 'inline') +
          '">' +
          escapeText(t.text) +
          '</span>'
        )
      }
    }
  ]
})
export function answerMarkup(text: string) {
  const raw = parser.parse(text, { async: false })
  const safe = DOMPurify.sanitize(raw, {
    ALLOWED_TAGS: [
      'p',
      'strong',
      'em',
      's',
      'del',
      'kbd',
      'hr',
      'blockquote',
      'ol',
      'li',
      'ul',
      'br',
      'pre',
      'code',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'sup',
      'sub',
      'span'
    ],
    ALLOWED_ATTR: ['start', 'align', 'class', 'data-formula'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false
  })
  return safe
    .replaceAll(
      '<table>',
      '<div class="replyData"><div class="dataHeading"><span>表格</span><button type="button" data-copy="table">复制表格</button></div><div class="tableScroll"><table>'
    )
    .replaceAll('</table>', '</table></div></div>')
    .replace(/<pre><code(?: class="language-([^"]*)")?>/g, (_, kind = '') => {
      const lang = /^[\w+#.-]{1,28}$/.test(kind) ? kind : ''
      return (
        '<div class="replyData"><div class="dataHeading"><span>' +
        (lang || '纯文本') +
        '</span><button type="button" data-copy="code">复制代码</button></div><pre><code data-lang="' +
        lang +
        '">'
      )
    })
    .replaceAll('</code></pre>', '</code></pre></div>')
}
export function enhanceAnswer(root: HTMLElement) {
  const formulas = Array.from(root.querySelectorAll<HTMLElement>('[data-formula]'))
  if (formulas.length)
    void import('./math')
      .then(({ formula }) => {
        for (const el of formulas.slice(0, 100)) if (root.contains(el)) formula(el)
      })
      .catch(() => {})
  const code = Array.from(root.querySelectorAll<HTMLElement>('code[data-lang]:not([data-lang=""])'))
  if (code.length)
    void import('./highlight')
      .then(({ paint }) => {
        for (const el of code) if (root.contains(el)) paint(el)
      })
      .catch(() => {})
}
export function copyBlock(target: EventTarget) {
  if (!(target instanceof HTMLButtonElement) || !target.dataset.copy) return
  const box = target.closest('.replyData')
  if (!box) return
  const content =
    target.dataset.copy === 'table'
      ? Array.from(box.querySelectorAll('tr'), (tr) =>
          Array.from(tr.cells, (td) => td.innerText.trim().replace(/[\r\n\t]/g, ' ')).join('\t')
        ).join('\n')
      : box.querySelector('pre code')?.textContent || ''
  const label = target.dataset.copy === 'table' ? '复制表格' : '复制代码'
  void window.span
    .call('copy', content)
    .then(
      () => {
        target.textContent = '已复制'
      },
      () => {
        target.textContent = '复制失败'
      }
    )
    .finally(() =>
      setTimeout(() => {
        target.textContent = label
      }, 1300)
    )
}
