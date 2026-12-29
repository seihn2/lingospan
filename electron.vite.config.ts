import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          lexicon: resolve('src/main/lexicon-worker.ts'),
          recognizer: resolve('src/audio/recognizer.ts'),
          interpreter: resolve('src/audio/interpreter.ts')
        },
        external: ['sherpa-onnx-node', 'selection-hook']
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          reader: resolve('src/renderer/reader.html')
        }
      }
    }
  }
})
