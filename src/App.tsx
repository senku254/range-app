import { useCallback, useEffect, useState } from 'react'
import { db, getKV } from './db'
import { ymd } from './lib'
import { Icon, Wordmark } from './ui/bits'
import Today from './screens/Today'
import Wake from './screens/Wake'
import Ventures from './screens/Ventures'
import Money from './screens/Money'
import Studio from './screens/Studio'
import Settings from './screens/Settings'
import Review from './screens/Review'
import Interests from './screens/Interests'
import AskPanel from './screens/AskPanel'
import CaptureSheet from './screens/CaptureSheet'
import Boundary from './ui/Boundary'
import Palette from './screens/Palette'

export type Route = 'today' | 'wake' | 'ventures' | 'money' | 'studio' | 'review' | 'interests' | 'settings' | 'ask'
const ROUTES: Route[] = ['today', 'wake', 'ventures', 'money', 'studio', 'review', 'interests', 'settings', 'ask']
const readHash = (): { route: Route; capture: boolean } => {
  const h = location.hash.replace('#/', '')
  if (h === 'capture') return { route: 'today', capture: true }
  return { route: (ROUTES.includes(h as Route) ? h : 'today') as Route, capture: false }
}

function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [q])
  return m
}

export const go = (r: Route) => { location.hash = `#/${r}` }

export default function App() {
  const [{ route, capture: capFromHash }, setNav] = useState(readHash)
  const [capture, setCapture] = useState(capFromHash)
  const [palette, setPalette] = useState(false)
  const desktop = useMedia('(min-width: 1100px)')
  const tablet = useMedia('(min-width: 760px)')

  useEffect(() => {
    const f = () => { const n = readHash(); setNav(n); if (n.capture) setCapture(true) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])

  useEffect(() => {
    // First open of the morning, before court is logged: show the wake screen.
    if (location.hash) return
    ;(async () => {
      const done = await db.court.get(ymd())
      const wake = await getKV('wakeTime', '05:40')
      const h = new Date().getHours(); const [wh] = wake.split(':').map(Number)
      if (!done && h >= wh - 1 && h < 9) go('wake')
    })()
  }, [])

  const openCapture = useCallback(() => setCapture(true), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'n' || e.key === 'c') { e.preventDefault(); setCapture(true) }
      const map: Record<string, Route> = { '1': 'today', '2': 'ventures', '3': 'money', '4': 'studio', '5': 'review', '6': 'interests', '7': 'settings' }
      if (map[e.key]) go(map[e.key])
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const closeCapture = () => { setCapture(false); if (location.hash === '#/capture') history.replaceState(null, '', '#/today') }

  if (route === 'wake') return <Wake />

  const screen = {
    today: <Today desktop={tablet} onCapture={openCapture} />,
    ventures: <Ventures />,
    money: <Money />,
    studio: <Studio />,
    review: <Review />,
    interests: <Interests />,
    settings: <Settings />,
    ask: <div style={{ padding: '24px 22px' }}><AskPanel full /></div>,
    wake: null,
  }[route]

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', position: 'relative' }}>
      <div className="grain" />
      {tablet && <Sidebar route={route} onCapture={openCapture} onPalette={() => setPalette(true)} />}
      <main style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1, paddingBottom: tablet ? 0 : 110 }}>
        {!tablet && <TopBar route={route} />}
        <div key={route} className="rise"><Boundary>{screen}</Boundary></div>
      </main>
      {desktop && route !== 'ask' && (
        <aside style={{ width: 340, flexShrink: 0, borderLeft: '1px solid var(--line2)', padding: '28px 22px', position: 'sticky', top: 0, height: '100dvh', zIndex: 1, display: 'flex' }}>
          <AskPanel />
        </aside>
      )}
      {!tablet && <BottomNav route={route} onCapture={openCapture} />}
      {capture && <CaptureSheet onClose={closeCapture} />}
      {palette && <Palette onClose={() => setPalette(false)} onCapture={() => { setPalette(false); setCapture(true) }} />}
    </div>
  )
}

const NAV: { r: Route; label: string; icon: string }[] = [
  { r: 'today', label: 'Today', icon: 'today' },
  { r: 'ventures', label: 'Ventures', icon: 'ventures' },
  { r: 'money', label: 'Money', icon: 'money' },
  { r: 'studio', label: 'Studio', icon: 'studio' },
  { r: 'review', label: 'Review', icon: 'book' },
  { r: 'interests', label: 'Interests', icon: 'spark' },
  { r: 'settings', label: 'Settings', icon: 'settings' },
]

function TopBar({ route }: { route: Route }) {
  return (
    <div className="between" style={{ padding: 'calc(18px + var(--safe-t)) 22px 0' }}>
      <a href="#/today" aria-label="Today"><Wordmark color={route === 'studio' ? 'var(--ochre)' : 'var(--bone)'} /></a>
      <div className="row" style={{ gap: 4 }}>
        <a href="#/ask" aria-label="Ask RANGE" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="spark" color="var(--ochre)" /></a>
        <a href="#/settings" aria-label="Settings" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="settings" color={route === 'settings' ? 'var(--bone)' : 'var(--dim)'} /></a>
      </div>
    </div>
  )
}

function BottomNav({ route, onCapture }: { route: Route; onCapture: () => void }) {
  const items = NAV.slice(0, 4)
  const btn = (n: typeof NAV[number]) => (
    <a key={n.r} href={`#/${n.r}`} aria-label={n.label} aria-current={route === n.r ? 'page' : undefined}
      style={{ width: 52, height: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      <Icon name={n.icon} color={route === n.r ? 'var(--bone)' : 'var(--dim)'} />
      <span style={{ width: 4, height: 4, background: route === n.r ? 'var(--fluoro)' : 'transparent' }} />
    </a>
  )
  return (
    <nav aria-label="Main" style={{ position: 'fixed', left: 14, right: 14, bottom: 'calc(16px + var(--safe-b))', height: 66, background: 'rgba(21,21,23,.94)', backdropFilter: 'blur(10px)', border: '1px solid #222327', borderRadius: 33, display: 'flex', alignItems: 'center', justifyContent: 'space-around', zIndex: 40 }}>
      {btn(items[0])}{btn(items[1])}
      <button onClick={onCapture} aria-label="Capture" className="stamp" style={{ width: 60, height: 54, border: 0, background: 'var(--fluoro)', display: 'flex', alignItems: 'center', justifyContent: 'center', clipPath: 'polygon(18% 0,100% 0,82% 100%,0 100%)' }}>
        <Icon name="plus" color="#0B0B0C" size={24} sw={2.6} />
      </button>
      {btn(items[2])}{btn(items[3])}
    </nav>
  )
}

function Sidebar({ route, onCapture, onPalette }: { route: Route; onCapture: () => void; onPalette: () => void }) {
  const [lock, setLock] = useState('')
  useEffect(() => { getKV('monthlyLock', '').then(setLock) }, [route])
  return (
    <aside style={{ width: 232, flexShrink: 0, borderRight: '1px solid var(--line2)', padding: '28px 16px', display: 'flex', flexDirection: 'column', gap: 6, position: 'sticky', top: 0, height: '100dvh', zIndex: 1 }}>
      <div style={{ margin: '0 0 22px 12px' }}><Wordmark w={96} /></div>
      <button onClick={onPalette} className="row" style={{ height: 40, padding: '0 12px', border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--dim)', fontSize: 13, marginBottom: 6 }}>
        <Icon name="search" size={16} /><span style={{ flex: 1, textAlign: 'left' }}>Search or ask</span><span className="mono" style={{ fontSize: 10, border: '1px solid var(--line)', padding: '2px 5px' }}>CTRL K</span>
      </button>
      <button onClick={onCapture} className="btn primary stamp" style={{ marginBottom: 12, justifyContent: 'flex-start', gap: 10 }}><Icon name="plus" size={16} color="#0B0B0C" sw={2.6} />Capture<span className="mono" style={{ marginLeft: 'auto', fontSize: 10, fontStyle: 'normal', opacity: .6 }}>N</span></button>
      {NAV.map((n, i) => {
        const on = route === n.r
        return (
          <a key={n.r} href={`#/${n.r}`} aria-current={on ? 'page' : undefined} className="row" style={{ height: 42, padding: '0 12px', color: on ? '#0B0B0C' : 'var(--muted)', background: on ? 'var(--fluoro)' : 'transparent', fontSize: 14, fontWeight: on ? 700 : 400 }}>
            <Icon name={n.icon} size={18} color={on ? '#0B0B0C' : 'var(--dim)'} />{n.label}<span className="mono" style={{ marginLeft: 'auto', fontSize: 10, opacity: .5 }}>{i + 1}</span>
          </a>
        )
      })}
      <div style={{ flex: 1 }} />
      <div className="card cut">
        <div className="label">{new Date().toLocaleString('en', { month: 'long' }).toUpperCase()} LOCK</div>
        <div style={{ fontSize: 13, marginTop: 8, color: 'var(--fluoro)', lineHeight: 1.35 }}>{lock || 'Set one goal for the month in Today.'}</div>
      </div>
    </aside>
  )
}
