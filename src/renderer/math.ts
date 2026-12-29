import katex from 'katex'
import 'katex/dist/katex.min.css'
export function formula(el: HTMLElement) {
  const input = el.textContent || ''
  try {
    katex.render(input, el, {
      trust: false,
      throwOnError: true,
      strict: 'ignore',
      displayMode: el.dataset.formula === 'display',
      output: 'html',
      maxExpand: 250,
      maxSize: 10
    })
    el.setAttribute('aria-label', input)
  } catch {
    el.textContent = input
  }
}
