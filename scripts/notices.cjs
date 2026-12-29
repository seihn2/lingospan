// Generate notices for code bundled by electron-vite/esbuild and native modules
// included directly. Resolve from each package, including nested dependencies.
const fs = require('node:fs')
const path = require('node:path')
const top = path.resolve(__dirname, '..')
const roots = [
  '@browsermt/bergamot-translator',
  'electron',
  'react',
  'react-dom',
  'lucide-react',
  'dompurify',
  'marked',
  'katex',
  'highlight.js',
  'zod',
  'ai',
  '@ai-sdk/openai',
  '@ai-sdk/openai-compatible',
  '@agentclientprotocol/sdk',
  'yaml',
  'selection-hook',
  'sherpa-onnx-node'
]
const notices = new Map()
function visit(name, lookup, optional = false) {
  let dir = lookup
  let folder
  while (dir !== path.dirname(dir)) {
    const p = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(p, 'package.json'))) {
      folder = p
      break
    }
    dir = path.dirname(dir)
  }
  if (!folder) {
    if (optional) return
    throw new Error('Missing dependency ' + name)
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'))
  const id = pkg.name + '@' + pkg.version
  if (notices.has(id)) return
  const files = fs
    .readdirSync(folder)
    .filter((f) => /^(licen[cs]e|notice)([. -]|$)/i.test(f) && fs.statSync(path.join(folder, f)).isFile())
  let lines = files.map((f) => fs.readFileSync(path.join(folder, f), 'utf8').trim())
  if (name === '@browsermt/bergamot-translator') {
    lines.push(
      'Sources: https://github.com/browsermt/bergamot-translator and https://www.npmjs.com/package/@browsermt/bergamot-translator/v/' +
        pkg.version +
        ' . Offline wrapper: https://github.com/seihn2/lingospan/blob/main/scripts/bergamot.cjs . Translation packs are supplied separately by Mozilla. See https://github.com/mozilla/translations .'
    )
    lines.push(fs.readFileSync(path.join(top, 'licenses', 'Bergamot-MPL-2.0.txt'), 'utf8').trim())
  }
  if (pkg.name.startsWith('sherpa-onnx-')) {
    lines.push(
      'Copyright The next-gen Kaldi team. See licenses/sherpa-onnx-LICENSE.txt. ONNX Runtime license and notices are included in licenses/.'
    )
  }
  if (!lines.length && name === '@ai-sdk/provider-utils' && pkg.license === 'Apache-2.0') {
    // This subpackage points to the Vercel AI SDK monorepo license.
    lines.push(fs.readFileSync(path.join(top, 'node_modules', 'ai', 'LICENSE'), 'utf8').trim())
  }
  if (!lines.length) throw new Error('Missing license for ' + id)
  notices.set(id, [id + ' (' + (pkg.license || 'see license') + ')', ...lines].join('\n\n'))
  if (name === 'electron') return // Electron's own distribution includes Chromium notices.
  for (const dep of Object.keys(pkg.dependencies || {})) visit(dep, folder)
  for (const dep of Object.keys(pkg.optionalDependencies || {})) visit(dep, folder, true)
}
for (const name of roots) visit(name, top)
const out = path.join(top, 'build', 'generated')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(
  path.join(out, 'THIRD_PARTY_NOTICES.txt'),
  [...notices.keys()]
    .sort()
    .map((k) => notices.get(k))
    .join('\n\n' + '='.repeat(72) + '\n\n') + '\n'
)
console.log('Third-party notices:', notices.size)
