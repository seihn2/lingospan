import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { app, desktopCapturer } from 'electron'
import { childEnvironment } from '../harness/environment'
import { filteredLabels, fitSize, type ScreenFlow, type ScreenRegion } from '../shared/screen'
import { setTimeout as pause } from 'node:timers/promises'

export function tool() {
  const win = process.platform === 'win32'
  const file = win ? 'system-text.exe' : 'system-text'
  return app.isPackaged
    ? join(process.resourcesPath, 'native', file)
    : join(app.getAppPath(), 'resources', 'native', win ? 'win-x64' : '', file)
}

function run(args: string[], signal: AbortSignal, data?: Buffer): Promise<unknown> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(tool(), args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 35000,
      signal,
      env: childEnvironment('audio')
    })
    let text = ''
    child.on('error', () => reject(new Error('OCR_FAILURE')))
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      text += chunk
      if (text.length > 2000000) child.kill()
    })
    child.stdin.on('error', () => {})
    child.once('close', (code) => {
      if (code !== 0) return reject(new Error(code === 3 ? 'OCR_LANGUAGE' : 'OCR_FAILURE'))
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('OCR_FAILURE'))
      }
    })
    child.stdin.end(data)
  })
}
export async function selectedTextAtPointer(
  point: Electron.Point,
  blocked: string[],
  signal: AbortSignal
) {
  const result = (await run(
    ['--selected-text', String(point.x), String(point.y), ...blocked],
    AbortSignal.any([signal, AbortSignal.timeout(2200)])
  )) as Record<string, unknown> | null
  if (typeof result?.text !== 'string' || typeof result.programName !== 'string')
    throw new Error('NO_SELECTION')
  return { text: result.text, programName: result.programName }
}

export async function availableOCR() {
  const list = await run(['--languages'], AbortSignal.timeout(30000))
  return Array.isArray(list) ? (list.filter((x) => typeof x === 'string') as string[]) : []
}

// Adapted from Penumbra's take-screenshot.ts. Refuse a mismatched display
// rather than taking a fallback screen. Never write the image to disk.
export async function readScreen(target: Electron.Display, flow: ScreenFlow, signal: AbortSignal) {
  const size = fitSize(target.size, target.scaleFactor)
  let pixels: Buffer | undefined
  let width = 0,
    height = 0
  for (let attempt = 0; attempt < 2 && !pixels; attempt++) {
    signal.throwIfAborted()
    if (attempt) await pause(120, undefined, { signal })
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: size,
      fetchWindowIcons: false
    })
    const source = sources.find((x) => x.display_id === String(target.id))
    if (!source?.thumbnail || source.thumbnail.isEmpty()) continue
    const frame = source.thumbnail
    const res = frame.getSize()
    width = res.width
    height = res.height
    if (width < 1 || height < 1 || width > 4096 || height > 4096) continue
    const raw = frame.toBitmap({ scaleFactor: 1 })
    if (raw.byteLength === width * height * 4) pixels = raw
  }
  signal.throwIfAborted()
  if (!pixels) throw new Error('SCREEN_CAPTURE')
  let data
  try {
    data = await run([String(width), String(height), flow.source], signal, pixels)
  } finally {
    pixels.fill(0)
  }
  signal.throwIfAborted()
  if (!Array.isArray(data)) throw new Error('OCR_FAILURE')
  const labels = filteredLabels(data as ScreenRegion[])
  if (!labels.length) throw new Error('OCR_EMPTY')
  return labels
}
