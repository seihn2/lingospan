import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, EventData, View } from '../shared/events'

const view = (process.argv.find((v) => v.startsWith('--lingospan-view='))?.split('=')[1] ||
  'desk') as View
const callbacks = new Set<(event: EventData) => void>()
const queued: EventData[] = []
ipcRenderer.on('lingospan:event', (_event, data: EventData) => {
  if (callbacks.size) for (const fn of callbacks) fn(data)
  else if (queued.length < 40) queued.push(data)
})
const api: Bridge = {
  view,
  call: async (name, ...args) => {
    const response = await ipcRenderer.invoke('lingospan:command', name, args[0])
    if (!response.ok) throw new Error(response.error)
    return response.value
  },
  listen(listener: (event: EventData) => void) {
    callbacks.add(listener)
    for (const item of queued.splice(0)) listener(item)
    return () => {
      callbacks.delete(listener)
    }
  }
}
contextBridge.exposeInMainWorld('span', api)
