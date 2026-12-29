import { parentPort, workerData } from 'node:worker_threads'
import { JapaneseDictionary } from './japanese'
const dictionary = new JapaneseDictionary(workerData)
parentPort!.on('message', ({ id, text }: { id: number; text: string }) => {
  try {
    parentPort!.postMessage({ id, result: dictionary.lookup(text) })
  } catch {
    parentPort!.postMessage({ id })
  }
})
