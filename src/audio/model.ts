import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { MODEL_INFO } from '../shared/types'

export const modelRevision = '2365baeacb507f821a0c8120fcee3d484dba7a07'
export interface ModelFile {
  name: string
  bytes: number
  hash: string
  url?: string
}
const speechFiles: ModelFile[] = [
  {
    name: 'tokens.txt',
    bytes: 315894,
    hash: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc'
  },
  {
    name: 'model.int8.onnx',
    bytes: 239233841,
    hash: 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51'
  }
]
export async function modelAvailable(
  folder: string,
  verify = false,
  files: readonly ModelFile[] = speechFiles
) {
  try {
    for (const file of files) {
      const path = join(folder, file.name)
      if ((await stat(path)).size !== file.bytes) return false
      if (verify) {
        const h = createHash('sha256')
        for await (const chunk of createReadStream(path)) h.update(chunk)
        if (h.digest('hex') !== file.hash) return false
      }
    }
    return true
  } catch {
    return false
  }
}

// Work in a sibling staging directory. A cancellation or bad download never
// overwrites an existing verified installation or deletes the user's source.
export async function installModel(
  folder: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
  source?: string,
  transport: typeof fetch = fetch,
  files: readonly ModelFile[] = speechFiles
) {
  const bytes = files.reduce((n, f) => n + f.bytes, 0)
  const staging = folder + '.stage-' + randomUUID()
  let done = 0,
    last = -1
  await mkdir(staging, { recursive: true, mode: 0o700 })
  try {
    for (const file of files) {
      signal.throwIfAborted()
      const h = createHash('sha256')
      let got = 0
      let input: Readable
      if (source) {
        input = createReadStream(join(source, file.name))
      } else {
        const url = file.url ?? MODEL_INFO + '/resolve/' + modelRevision + '/' + file.name
        const reply = await transport(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!reply.ok || !reply.body) throw new Error('DOWNLOAD_FAILED')
        input = Readable.fromWeb(reply.body as any)
      }
      const meter = new Transform({
        transform(chunk, _encoding, cb) {
          got += chunk.length
          if (got > file.bytes) return cb(new Error('MODEL_INVALID'))
          h.update(chunk)
          const p = Math.floor(((done + got) / bytes) * 100)
          if (p !== last) {
            last = p
            progress(p)
          }
          cb(null, chunk)
        }
      })
      await pipeline(
        input,
        meter,
        createWriteStream(join(staging, file.name), { mode: 0o600, flags: 'wx' }),
        { signal }
      )
      if (got !== file.bytes || h.digest('hex') !== file.hash) throw new Error('MODEL_INVALID')
      done += got
    }
    signal.throwIfAborted()
    await mkdir(folder, { recursive: true, mode: 0o700 })
    for (const file of files) await rename(join(staging, file.name), join(folder, file.name))
  } catch (e) {
    signal.throwIfAborted()
    throw new Error(
      source || (e as Error).message === 'MODEL_INVALID' ? 'MODEL_INVALID' : 'DOWNLOAD_FAILED'
    )
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
