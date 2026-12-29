const { buildSync } = require('esbuild')
buildSync({
  entryPoints: ['src/cli.ts'],
  outfile: 'out/cli.cjs',
  platform: 'node',
  target: 'node22',
  bundle: true,
  format: 'cjs',
  banner: { js: '#!/usr/bin/env node' },
  external: ['sherpa-onnx-node', 'selection-hook']
})
if (process.platform !== 'win32') require('node:fs').chmodSync('out/cli.cjs', 0o755)
