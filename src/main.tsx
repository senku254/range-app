import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/archivo/wdth-italic.css'
import '@fontsource/doto/900.css'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/700.css'
import './index.css'
import App from './App'
import { db, ensureSeed, repairPots } from './db'
import { keepReminders } from './reminders'
import { initSync } from './sync'
import { AppGuard, BootNote } from './ui/Boot'

// Sync hooks go in before seeding so every record gets a device-safe id.
const sync = initSync()
const root = createRoot(document.getElementById('root')!)
let started = false
const start = () => {
  started = true
  root.render(
    <StrictMode>
      <AppGuard><App /></AppGuard>
    </StrictMode>,
  )
  // Once sync is up, make sure this device's reminder address still works.
  void Promise.resolve(sync).then(keepReminders).catch(() => {})
}
// Never a black screen while the database opens: if an older RANGE window is holding it, or it's slow, say so.
// When it does open, the app replaces the note.
let blocked = false
let stage = 'opening your data'
db.on('blocked', () => { blocked = true; if (!started) root.render(<BootNote kind="blocked" />) })
const slow = setTimeout(() => { if (!started && !blocked) root.render(<BootNote kind="slow" stage={stage} />) }, 6000)
ensureSeed()
  .then(() => { stage = 'setting up your pots'; return repairPots() })
  .catch((e) => console.error('RANGE start-up', e))
  .finally(() => { clearTimeout(slow); start() })

// Updates: the new version downloads in the background. When it takes over, reload once so it shows,
// but never while you're typing; then it waits until you switch away from the app.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller
  let done = false
  const reload = () => { if (!done) { done = true; location.reload() } }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return
    const tag = document.activeElement?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reload() })
    } else reload()
  })
  // An installed app can stay open for days, so look for a new version whenever it comes back to the front.
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}
