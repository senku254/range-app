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
import Body from './screens/Body'
import Life from './screens/Life'
import { Art } from './ui/depth'
import AskPanel from './screens/AskPanel'
import CaptureSheet from './screens/CaptureSheet'
import Boundary from './ui/Boundary'
import Palette from './screens/Palette'
import Ideas from './screens/Ideas'
import Rewards from './screens/Rewards'
import { RewardLayer } from './ui/reward'
import ShareSheet, { readShare } from './screens/ShareSheet'
import MoneyLog, { type LogInit } from './screens/MoneyLog'
import { isMpesa } from './money'
import { useLiveQuery } from 'dexie-react-hooks'

export type Route = 'today' | 'wake' | 'ventures' | 'money' | 'studio' | 'ideas' | 'body' | 'life' | 'rewards' | 'review' | 'interests' | 'settings' | 'ask'
const ROUTES: Route[] = ['today', 'wake', 'ventures', 'money', 'studio', 'ideas', 'body', 'life', 'rewards', 'review', 'interests', 'settings', 'ask']
/** `#/ideas/12` opens board 12: the part after the route is passed to the screen. */
const readHash = (): { route: Route; capture: boolean; sub?: string } => {
  const [h, sub] = location.hash.replace('#/', '').split('/')
  if (h === 'capture') return { route: 'today', capture: true }
  return { route: (ROUTES.includes(h as Route) ? h : 'today') as Route, capture: false, sub }
}

function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [q])
  return m
}

export const go = (r: Route) => { location.hash = `#/${r}` }

export default function App() {
  const [{ route, capture: capFromHash, sub }, setNav] = useState(readHash)
  const [capture, setCapture] = useState(capFromHash)
  const [palette, setPalette] = useState(false)
  // What another app shared at start-up. An M-Pesa text goes straight to the money sheet; links go to the share sheet.
  const [boot] = useState<string | null>(readShare)
  const [shared, setShared] = useState<string | null>(boot && !isMpesa(boot) ? boot : null)
  const [menu, setMenu] = useState(false)
  const [moneyLog, setMoneyLog] = useState<LogInit | null>(boot && isMpesa(boot) ? { mode: 'mpesa', text: boot } : null)
  // XP pops and level-ups only when you've turned rewards on (Settings).
  const rewardsOn = useLiveQuery(() => getKV('rewardsOn', false).catch(() => false), [])
  useEffect(() => {
    const f = (e: Event) => setMoneyLog((e as CustomEvent<LogInit>).detail ?? {})
    addEventListener('range:money-log', f)
    return () => removeEventListener('range:money-log', f)
  }, [])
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
      const r = NAV[Number(e.key) - 1]?.r
      if (r) go(r)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const closeCapture = () => { setCapture(false); if (location.hash === '#/capture') history.replaceState(null, '', '#/today') }

  if (route === 'wake') return <Wake />

  const screen = {
    today: <Today desktop={tablet} onCapture={openCapture} />,
    ventures: <Ventures />,
    money: <Money sub={sub} />,
    studio: <Studio sub={sub} />,
    ideas: <Ideas sub={sub} />,
    rewards: <Rewards />,
    body: <Body />,
    life: <Life />,
    review: <Review />,
    interests: <Interests />,
    settings: <Settings />,
    ask: <div className="page" style={{ maxWidth: 760 }}><AskPanel full /></div>,
    wake: null,
  }[route]

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', position: 'relative' }}>
      <div className="grain" />
      {tablet && <Sidebar route={route} onCapture={openCapture} onPalette={() => setPalette(true)} />}
      <main style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1, paddingBottom: tablet ? 0 : 110, background: route === 'studio' ? 'var(--umber)' : undefined }}>
        {!tablet && <TopBar route={route} onMenu={() => setMenu(true)} />}
        <div key={`${route}/${sub ?? ''}`} className="rise"><Boundary>{screen}</Boundary></div>
      </main>
      {desktop && route === 'today' && (
        <aside style={{ width: 360, flexShrink: 0, borderLeft: '1px solid var(--line2)', padding: '32px 24px', position: 'sticky', top: 0, height: '100dvh', zIndex: 2, display: 'flex', background: 'var(--carbon)' }}>
          <AskPanel />
        </aside>
      )}
      {!tablet && <BottomNav route={route} onCapture={openCapture} />}
      {menu && <MoreSheet route={route} onClose={() => setMenu(false)} />}
      {capture && <CaptureSheet onClose={closeCapture} />}
      {rewardsOn && <RewardLayer />}
      {shared !== null && <ShareSheet text={shared} onClose={() => setShared(null)} />}
      {moneyLog && <MoneyLog init={moneyLog} onClose={() => setMoneyLog(null)} />}
      {palette && <Palette onClose={() => setPalette(false)} onCapture={() => { setPalette(false); setCapture(true) }} />}
    </div>
  )
}

const NAV: { r: Route; label: string; icon: string; art?: string; sub?: string }[] = [
  { r: 'today', label: 'Today', icon: 'today' },
  { r: 'ideas', label: 'Ideas', icon: 'idea', art: 'notebook', sub: 'Boards, moodboards, shot lists' },
  { r: 'money', label: 'Money', icon: 'money', art: 'kit' },
  { r: 'studio', label: 'Studio', icon: 'studio', art: 'studio' },
  { r: 'ventures', label: 'Ventures', icon: 'ventures', art: 'ventures', sub: 'RANGE Kit plan, gates, 90 days' },
  { r: 'body', label: 'Body', icon: 'body', art: 'body', sub: 'Training, habits, sleep' },
  { r: 'life', label: 'Life', icon: 'life', art: 'life', sub: 'Bills, errands, people' },
  { r: 'rewards', label: 'Rewards', icon: 'trophy', art: 'wake', sub: 'Level, streak, badges' },
  { r: 'review', label: 'Review', icon: 'book', art: 'review', sub: 'Week, month, quarter' },
  { r: 'interests', label: 'Interests', icon: 'spark', art: 'interests', sub: 'F1, NBA, film + your own' },
  { r: 'settings', label: 'Settings', icon: 'settings', sub: 'Day, AI, sync, backup' },
]

function TopBar({ route, onMenu }: { route: Route; onMenu: () => void }) {
  return (
    <div className="topbar">
      <a href="#/today" aria-label="Today" style={{ width: 'auto', justifyContent: 'flex-start' }}><Wordmark w={92} color={route === 'studio' ? 'var(--ochre)' : 'var(--bone)'} /></a>
      <div className="row" style={{ gap: 0 }}>
        <a href="#/ask" aria-label="Ask RANGE"><Icon name="spark" size={22} color="var(--ochre)" /></a>
        <button onClick={onMenu} aria-label="More screens"><Icon name="grid" size={20} color="var(--muted)" /></button>
      </div>
    </div>
  )
}

/** Phone menu for everything beyond the four bottom tabs, each with its photo. */
function MoreSheet({ route, onClose }: { route: Route; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  const items = NAV.slice(4)
  return (
    <div className="sheet-back" onClick={onClose}>
      <nav className="sheet rise" aria-label="More screens" onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 40, height: 4, background: '#3A3D42', margin: '0 auto' }} />
        <div className="between"><div className="h-section">Everything else</div><button onClick={onClose} className="textbtn quiet">Close</button></div>
        <div className="menu-grid">
          {items.map((n) => (
            <a key={n.r} href={`#/${n.r}`} onClick={onClose} className="menu-tile cut" aria-current={route === n.r ? 'page' : undefined} style={route === n.r ? { outline: '2px solid var(--fluoro)', outlineOffset: -2 } : undefined}>
              {n.art ? <Art name={n.art} height="100%" /> : <span className="art" style={{ background: 'linear-gradient(160deg,#1B1C1F,#111113)' }} />}
              <b>{n.label}</b><span>{n.sub}</span>
            </a>
          ))}
          <a href="#/ask" onClick={onClose} className="menu-tile cut" style={{ background: 'linear-gradient(160deg,#211B12,#111113)' }}>
            <b style={{ color: 'var(--sand)' }}>Ask RANGE</b><span>Questions about your records</span>
          </a>
        </div>
      </nav>
    </div>
  )
}

function BottomNav({ route, onCapture }: { route: Route; onCapture: () => void }) {
  const items = NAV.slice(0, 4)
  const btn = (n: typeof NAV[number]) => (
    <a key={n.r} href={`#/${n.r}`} aria-current={route === n.r ? 'page' : undefined}>
      <Icon name={n.icon} size={22} color={route === n.r ? 'var(--fluoro)' : 'var(--dim)'} />
      <span>{n.label}</span>
    </a>
  )
  return (
    <nav aria-label="Main" className="bnav">
      {btn(items[0])}{btn(items[1])}
      <button onClick={onCapture} aria-label="Capture" className="stamp" style={{ width: 64, height: 56, flexShrink: 0, margin: '0 4px', border: 0, background: 'var(--fluoro)', display: 'flex', alignItems: 'center', justifyContent: 'center', clipPath: 'polygon(18% 0,100% 0,82% 100%,0 100%)' }}>
        <Icon name="plus" color="#0B0B0C" size={26} sw={2.6} />
      </button>
      {btn(items[2])}{btn(items[3])}
    </nav>
  )
}

function Sidebar({ route, onCapture, onPalette }: { route: Route; onCapture: () => void; onPalette: () => void }) {
  const [lock, setLock] = useState('')
  useEffect(() => { getKV('monthlyLock', '').then(setLock) }, [route])
  const link = (n: typeof NAV[number], i: number) => (
    <a key={n.r} href={`#/${n.r}`} aria-current={route === n.r ? 'page' : undefined} className="side-link">
      <Icon name={n.icon} size={19} color={route === n.r ? '#0B0B0C' : 'var(--dim)'} />{n.label}{i < 9 && <span className="k">{i + 1}</span>}
    </a>
  )
  return (
    <aside className="side">
      <div style={{ margin: '0 0 24px 12px' }}><Wordmark w={104} /></div>
      <button onClick={onPalette} className="row" style={{ height: 44, padding: '0 12px', border: '1px solid var(--line)', background: 'var(--panel)', color: 'var(--dim)', fontSize: 15, marginBottom: 8 }}>
        <Icon name="search" size={17} /><span style={{ flex: 1, textAlign: 'left' }}>Search or ask</span><span className="mono" style={{ fontSize: 11, border: '1px solid var(--line)', padding: '2px 6px' }}>CTRL K</span>
      </button>
      <button onClick={onCapture} className="btn primary stamp" style={{ marginBottom: 14, justifyContent: 'flex-start', gap: 10 }}><Icon name="plus" size={17} color="#0B0B0C" sw={2.6} />Capture<span className="mono" style={{ marginLeft: 'auto', fontSize: 11, fontStyle: 'normal', opacity: .6 }}>N</span></button>
      {NAV.slice(0, 5).map(link)}
      <div className="label side-group">You</div>
      {NAV.slice(5, 8).map((n, i) => link(n, i + 5))}
      <div className="label side-group">Look back</div>
      {NAV.slice(8).map((n, i) => link(n, i + 8))}
      <a href="#/ask" aria-current={route === 'ask' ? 'page' : undefined} className="side-link"><Icon name="spark" size={19} color={route === 'ask' ? '#0B0B0C' : 'var(--ochre)'} />Ask RANGE</a>
      <div style={{ flex: 1, minHeight: 20 }} />
      <a href="#/review" className="card cut" style={{ color: 'inherit' }}>
        <div className="label">{new Date().toLocaleString('en', { month: 'long' }).toUpperCase()} LOCK</div>
        <div style={{ fontSize: 15, marginTop: 8, color: 'var(--fluoro)', lineHeight: 1.4, fontWeight: 600 }}>{lock || 'Set one goal for the month in Review.'}</div>
      </a>
    </aside>
  )
}
