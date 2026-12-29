// Compile both source dictionaries at build time. The desktop app only opens
// compressed pages for terms it needs. No full tokenizer/model loaded at startup.
const path = require('node:path')
const fs = require('node:fs')
const { gzipSync } = require('node:zlib')
const { createHash } = require('node:crypto')
const { unzipSync } = require('fflate')
const kuromoji = require('kuromoji')
const root = path.resolve(__dirname, '..')
const output = path.join(root, 'build/generated/japanese')
const source =
  'https://github.com/seihn2/lingoshelf/releases/download/dictionary-packs-v1/lingoshelf-ja-zh.zip'
const checksum = 'ca307d3339b8202ada6969b0cb9fbea0d4e01b1c39540794ae4f82a4c5b5cb66'
const local = path.join(output, '..', 'lingoshelf-ja-zh.zip')

function verified(bytes) {
  if (bytes.length !== 3364153 || createHash('sha256').update(bytes).digest('hex') !== checksum)
    throw Error('Unexpected LingoShelf dictionary. Check the source and version.')
  return bytes
}
async function dictionary() {
  if (process.env.LINGOSPAN_JA_ZH) return verified(fs.readFileSync(process.env.LINGOSPAN_JA_ZH))
  if (fs.existsSync(local)) return verified(fs.readFileSync(local))
  const response = await fetch(source, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw Error('Cannot fetch LingoShelf Japanese dictionary: ' + response.status)
  const bytes = verified(Buffer.from(await response.arrayBuffer()))
  fs.writeFileSync(local, bytes)
  return bytes
}
function writePages(table, file) {
  const words = [...table.keys()].sort()
  const headers = [],
    pages = []
  let offset = 0
  for (let at = 0; at < words.length; at += 144) {
    const rows = words.slice(at, at + 144).map((w) => [w, table.get(w)])
    const block = gzipSync(Buffer.from(JSON.stringify(rows)))
    headers.push([words[at], offset, block.byteLength])
    pages.push(block)
    offset += block.byteLength
  }
  const data = Buffer.from(JSON.stringify(headers))
  const size = Buffer.alloc(4)
  size.writeUInt32LE(data.length)
  fs.writeFileSync(path.join(output, file), Buffer.concat([size, data, ...pages]))
  console.log(file, words.length, 'forms in', headers.length, 'pages')
}
function compileGlosses(zip) {
  const files = unzipSync(zip)
  const idx = Buffer.from(files['lingoshelf-ja-zh.idx'])
  const dict = Buffer.from(files['lingoshelf-ja-zh.dict'])
  const glosses = new Map(),
    entries = []
  for (let i = 0; i < idx.length;) {
    const end = idx.indexOf(0, i)
    if (end < 0) throw Error('Bad StarDict index')
    const name = idx.toString('utf8', i, end)
    const offset = idx.readUInt32BE(end + 1)
    const len = idx.readUInt32BE(end + 5)
    const gloss = dict
      .toString('utf8', offset, offset + len)
      .split('\0')
      .at(-1)
      .trim()
    entries.push(gloss)
    if (gloss) glosses.set(name, gloss)
    i = end + 9
  }
  if (entries.length !== 112182) throw Error('Bad StarDict count')
  const syn = Buffer.from(files['lingoshelf-ja-zh.syn'])
  for (let i = 0; i < syn.length;) {
    const end = syn.indexOf(0, i)
    if (end < 0) throw Error('Bad StarDict synonym')
    const name = syn.toString('utf8', i, end)
    const gloss = entries[syn.readUInt32BE(end + 1)]
    if (gloss && !glosses.has(name)) glosses.set(name, gloss)
    i = end + 5
  }
  writePages(glosses, 'glosses.dat')
  for (const name of ['ATTRIBUTION.txt', 'SOURCES.txt'])
    fs.writeFileSync(path.join(output, name), files[name])
  fs.appendFileSync(
    path.join(output, 'ATTRIBUTION.txt'),
    '\nLingoSpan: removed the phonetic field, expanded synonyms and repacked the LingoShelf Japanese-Chinese data into indexed pages. The adapted glosses.dat remains CC BY-SA 4.0.\nSource: ' +
      source +
      '\n'
  )
}
async function compileReadings() {
  const folder = path.join(root, 'node_modules/kuromoji')
  for (const name of ['LICENSE-2.0.txt', 'NOTICE.md'])
    fs.copyFileSync(path.join(folder, name), path.join(output, name))
  const tokenizer = await new Promise((resolve, reject) =>
    kuromoji.builder({ dicPath: path.join(folder, 'dict') }).build((e, t) => (e ? reject(e) : resolve(t)))
  )
  const dict = tokenizer.token_info_dictionary
  const forms = new Map()
  for (const ids of Object.values(dict.target_map)) {
    for (const id of ids) {
      if (!Number.isSafeInteger(id)) continue
      const [key, pos, , , , , inflection, root, reading] = dict.getFeatures(id).split(',')
      if (!key || !reading || reading === '*' || !root || root === '*' || pos === '記号') continue
      const list = forms.get(key) || []
      const left = dict.dictionary.getShort(id),
        right = dict.dictionary.getShort(id + 2)
      const cost = dict.dictionary.getShort(id + 4)
      const prior = list.find(
        (row) =>
          row[0] === root && row[1] === reading && row[2] === pos && row[4] === left && row[5] === right
      )
      if (prior) prior[3] = Math.min(prior[3], cost)
      else {
        list.push([root, reading, pos, cost, left, right])
        forms.set(key, list)
      }
    }
  }
  for (const options of forms.values()) options.sort((a, b) => a[3] - b[3])
  if (!forms.get('招き')?.some((x) => x[0] === '招く')) throw Error('Unknown IPADIC format')
  writePages(forms, 'ipadic.dat')
  fs.copyFileSync(path.join(folder, 'dict/cc.dat.gz'), path.join(output, 'costs.gz'))
}
async function main() {
  fs.mkdirSync(output, { recursive: true })
  const marker = path.join(output, 'version')
  const version = createHash('sha256').update(fs.readFileSync(__filename)).digest('hex')
  if (
    [
      'version',
      'glosses.dat',
      'ipadic.dat',
      'costs.gz',
      'ATTRIBUTION.txt',
      'SOURCES.txt',
      'LICENSE-2.0.txt',
      'NOTICE.md'
    ].every((f) => fs.existsSync(path.join(output, f))) &&
    fs.readFileSync(marker, 'utf8') === version
  )
    return
  compileGlosses(await dictionary())
  await compileReadings()
  fs.writeFileSync(marker, version)
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
