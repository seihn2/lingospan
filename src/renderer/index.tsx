import { Layer } from './Screen'
import { createRoot } from 'react-dom/client'
import { Quick } from './Quick'
import { Desk } from './Desk'
import { Bar, FloatingCaption } from './overlays'
import './styles.css'

const view = window.span.view
document.body.dataset.view = view
createRoot(document.getElementById('root')!).render(
  view === 'layer' ? (
    <Layer />
  ) : view === 'selection' ? (
    <Bar />
  ) : view === 'caption' ? (
    <FloatingCaption />
  ) : view === 'quick' ? (
    <Quick />
  ) : (
    <Desk />
  )
)
