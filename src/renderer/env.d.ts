/// <reference types="vite/client" />
import type { Bridge } from '../shared/events'
declare global {
  interface Window {
    span: Bridge
  }
}
