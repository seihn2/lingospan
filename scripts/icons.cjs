require('./notices.cjs')
const { Resvg } = require('@resvg/resvg-js')
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs')
const source = readFileSync('src/renderer/mark.svg', 'utf8')
const dir = 'build/generated/'
mkdirSync(dir, { recursive: true })
function render(size) {
  return new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng()
}
writeFileSync(dir + 'icon.png', render(1024))
writeFileSync(dir + 'tray.png', render(64))
async function generate() {
  const { default: ico } = await import('png-to-ico')
  const sizes = [256, 128, 64, 48, 32, 24, 16]
  writeFileSync(dir + 'icon.ico', await ico(sizes.map(render)))
  const icns = Object.entries({
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024
  }).map(([kind, size]) => {
    const png = render(size)
    const head = Buffer.alloc(8)
    head.write(kind)
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const buf = Buffer.concat([Buffer.from('icns0000'), ...icns])
  buf.writeUInt32BE(buf.length, 4)
  writeFileSync(dir + 'icon.icns', buf)
}
generate().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
