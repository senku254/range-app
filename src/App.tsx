import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, dropOldChats, getKitOn, getKV } from './db'
import { planDue, type FocusRun } from './day'
import { ymd } from './lib'
import { isMpesa } from './money'
import { Icon, Wordmark } from './ui/bits'
import Boundary from './ui/Boundary'
import { FocusWatcher } from './ui/day'
import { useMedia, useNow, useReturns } from './ui/hooks'
import { dropShared, readShare, sharedFiles, type Shared } from './shared'
import { Toaster } from './ui/toast'
import Assistant, { AssistantButton } from './screens/Assistant'
import CaptureSheet, { type SortInit } from './screens/CaptureSheet'
import EveningClose from './screens/EveningClose'
import Ideas from './screens/Ideas'
import Interests from './screens/Interests'
import Kit from './screens/Kit'
import Money from './screens/Money'
import MoneyLog, { type LogInit } from './screens/MoneyLog'
import MorningPlan from './screens/MorningPlan'
import Palette from './screens/Palette'
import PaydayPlan from './screens/PaydayPlan'
import Review from './screens/Review'
import Settings from './screens/Settings'
import ShareSheet from './screens/ShareSheet'
import Studio from './screens/Studio'
import Tasks from './screens/Tasks'
import Today from './screens/Today'
import Wake from './screens/Wake'
import You from './screens/You'

export type Route = 'today' | 'plan' | 'close' | 'payday' | 'tasks' | 'wake' | 'ideas' | 'money' | 'studio' | 'kit' | 'you' | 'review' | 'interests' | 'settings'
const ROUTES: Route[] = ['today', 'plan', 'close', 'payday', 'tasks', 'wake', 'ideas', 'money', 'studio', 'kit', 'you', 'review', 'interests', 'settings']
/** Addresses from before the screens were regrouped, so old bookmarks and shortcuts still land somewhere sensible. */
const MOVED: Record<string, { route: Route; sub?: string }> = { ventures: { route: 'kit' }, body: { route: 'you' }, life: { route: 'you', sub: 'people' }, rewards: { route: 'today' } }

/** `#/ideas/12` opens board 12: the part after the route is passed to the screen. */
const readHash = (): { route: Route; capture: boolean; ask?: boolean; sub?: string } => {
  const [h, sub] = location.hash.replace('#/', '').split('/')
  if (h === 'capture') return { route: 'today', capture: true }
  // Ask RANGE used to be a screen of its own; its address opens the assistant.
  if (h === 'ask') return { route: 'today', capture: false, ask: true }
  if (MOVED[h]) return { ...MOVED[h], capture: false }
  return { route: (ROUTES.includes(h as Route) ? h : 'today') as Route, capture: false, sub }
}
export const go = (r: Route) => { location.hash = `#/${r}` }

export const NAV: { r: Route; label: string; icon: string; sub?: string }[] = [
  { r: 'today', label: 'Today', icon: 'today' },
  { r: 'ideas', label: 'Ideas', icon: 'idea' },
  { r: 'money', label: 'Money', icon: 'money' },
  { r: 'studio', label: 'Studio', icon: 'studio' },
  { r: 'kit', label: 'RANGE Kit', icon: 'kit', sub: 'Plan, next steps, bookings' },
  { r: 'you', label: 'You', icon: 'you', sub: 'Training, sleep, habits, check-ins' },
  { r: 'review', label: 'Review', icon: 'book', sub: 'Week, month, quarter' },
  { r: 'interests', label: 'Interests', icon: 'news', sub: 'F1, NBA, film and your own topics' },
  { r: 'settings', label: 'Settings', icon: 'settings', sub: 'Day, reminders, assistant, sync, backup' },
]
const BAR = NAV.slice(0, 4)
/** What the assistant calls the screens that aren't in the menu. */
const WHERE: Partial<Record<Route, string>> = { plan: 'the morning plan', close: 'the evening close', payday: 'the salary walk-through', tasks: 'Tasks', wake: 'the wake screen' }
/** The menu, without RANGE Kit while it's on hold. */
export const useNav = () => { const on = useLiveQuery(() => getKitOn(), []); return on ? NAV : NAV.filter((n) => n.r !== 'kit') }

export default function App() {
  const [{ route, capture: capFromHash, ask: askFromHash, sub }, setNav] = useState(readHash)
  const [capture, setCapture] = useState(capFromHash)
  // A note from the inbox, opened in Capture to be sorted.
  const [sort, setSort] = useState<SortInit | null>(null)
  const [palette, setPalette] = useState(false)
  // What another app shared at start-up. An M-Pesa text goes straight to the money sheet; links go to the share sheet.
  const [share] = useState(readShare)
  const boot = share && 'text' in share ? share.text : null
  const [shared, setShared] = useState<Shared | null>(boot !== null && !isMpesa(boot) ? { text: boot, files: [] } : null)
  const [menu, setMenu] = useState(false)
  const [moneyLog, setMoneyLog] = useState<LogInit | null>(boot && isMpesa(boot) ? { mode: 'mpesa', text: boot } : null)
  // The assistant: closed, or open with a question handed to it.
  const [ask, setAsk] = useState<{ q: string; n: number } | null>(askFromHash ? { q: '', n: 0 } : null)
  const tablet = useMedia('(min-width: 760px)')
  const beside = useMedia('(min-width: 1360px)')
  const returns = useReturns()
  const nav = useNav()
  // The morning plan opens in place of Today. It's checked when you arrive or come back, never while you're in the middle of something.
  const plan = useLiveQuery(async () => route === 'today' && !(await getKV<FocusRun | null>('focusRun', null)) && await planDue(), [route, returns])

  useEffect(() => {
    const f = (e: Event) => setMoneyLog((e as CustomEvent<LogInit>).detail ?? {})
    const g = (e: Event) => setSort((e as CustomEvent<SortInit>).detail)
    const h = (e: Event) => setAsk((now) => ({ q: (e as CustomEvent<string>).detail, n: (now?.n ?? 0) + 1 }))
    addEventListener('range:money-log', f); addEventListener('range:sort', g); addEventListener('range:ask', h)
    void dropOldChats()
    return () => { removeEventListener('range:money-log', f); removeEventListener('range:sort', g); removeEventListener('range:ask', h) }
  }, [])

  // A shared video is waiting in the share box. One you closed RANGE on before saving opens again.
  useEffect(() => { if (boot === null) sharedFiles(share && 'key' in share ? share.key : undefined).then((s) => s && setShared(s)).catch(() => {}) }, [share, boot])

  useEffect(() => {
    const f = () => { const n = readHash(); setNav(n); setMenu(false); if (n.capture) setCapture(true); if (n.ask) setAsk({ q: '', n: 0 }); else if (n.route === 'wake') setAsk(null) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])

  useEffect(() => {
    // A tapped reminder, when RANGE is already open.
    const f = (e: MessageEvent) => { if (e.data?.type === 'range:open' && typeof e.data.url === 'string') location.hash = new URL(e.data.url, location.origin).hash }
    navigator.serviceWorker?.addEventListener('message', f)
    return () => navigator.serviceWorker?.removeEventListener('message', f)
  }, [])

  useEffect(() => {
    // First open of the morning, before court is logged: show the wake screen.
    if (location.hash) return
    ;(async () => {
      const done = await db.court.get(ymd())
      const wake = await getKV('wakeTime', '05:40')
      const h = new Date().getHours(); const [wh] = wake.split(':').map(Number)
      if (!done && h >= wh - 1 && h < 8) go('wake')
    })()
  }, [])

  const openCapture = useCallback(() => setCapture(true), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return }
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role=dialog]')) return
      if (e.key === 'n' || e.key === 'c') { e.preventDefault(); setCapture(true) }
      const r = nav[Number(e.key) - 1]?.r
      if (r) go(r)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [nav.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scrollTo(0, 0) }, [route, sub])

  const closeCapture = () => { setCapture(false); if (location.hash === '#/capture') history.replaceState(null, '', '#/today') }
  const closeAsk = () => { setAsk(null); if (location.hash === '#/ask') history.replaceState(null, '', '#/today') }
  const home = () => { if (location.hash !== '#/today') location.hash = '#/today'; scrollTo(0, 0) }

  const overlays = <>
    {capture && <CaptureSheet onClose={closeCapture} />}
    {sort && <CaptureSheet sort={sort} onClose={() => setSort(null)} />}
    {shared && <ShareSheet shared={shared} onClose={() => { void dropShared(shared.key); setShared(null) }} />}
    {moneyLog && <MoneyLog init={moneyLog} onClose={() => setMoneyLog(null)} />}
    {palette && <Palette onClose={() => setPalette(false)} onCapture={() => { setPalette(false); setCapture(true) }} />}
    {/* The wake screen has one job, and its buttons sit where this would. */}
    {ask ? <Assistant route={route} where={WHERE[route] ?? NAV.find((n) => n.r === route)?.label ?? 'RANGE'} sub={sub} first={ask} beside={beside} onClose={closeAsk} /> : route !== 'wake' && <AssistantButton onOpen={() => setAsk({ q: '', n: 0 })} />}
    <FocusWatcher />
    <Toaster />
  </>

  if (route === 'wake') return <><Wake />{overlays}</>
  if (route === 'today' && plan === undefined) return overlays
  if (route === 'plan' || (route === 'today' && plan)) return <><Boundary><MorningPlan onDone={home} /></Boundary>{overlays}</>
  if (route === 'close') return <><Boundary><EveningClose onDone={home} /></Boundary>{overlays}</>

  if (route === 'payday') return <><Boundary><PaydayPlan onDone={() => { location.hash = '#/money/plan' }} /></Boundary>{overlays}</>

  const screen = {
    today: <Today />,
    tasks: <Tasks />,
    kit: <Kit sub={sub} />,
    money: <Money sub={sub} />,
    studio: <Studio sub={sub} />,
    ideas: <Ideas sub={sub} />,
    you: <You sub={sub} />,
    review: <Review />,
    interests: <Interests />,
    settings: <Settings />,
  }[route]

  return (
    <div className={ask && beside ? 'with-ai' : undefined} style={{ minHeight: '100dvh', display: 'flex', position: 'relative' }}>
      {tablet && <Sidebar route={route} onCapture={openCapture} onPalette={() => setPalette(true)} />}
      <main style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1, paddingBottom: tablet ? 0 : 'calc(96px + var(--safe-b))', background: route === 'studio' ? 'var(--umber)' : undefined }}>
        {!tablet && <TopBar route={route} onMenu={() => setMenu(true)} />}
        <div key={`${route}/${sub ?? ''}`} className="rise"><Boundary>{screen}</Boundary></div>
      </main>
      {menu && !tablet && <Menu route={route} onClose={() => setMenu(false)} />}
      {!tablet && <BottomNav route={route} onCapture={openCapture} />}
      {overlays}
    </div>
  )
}

function TopBar({ route, onMenu }: { route: Route; onMenu: () => void }) {
  const now = useNow(60000)
  return (
    <header className="topbar">
      <a href="#/today" aria-label="RANGE, go to Today"><Wordmark w={78} color={route === 'studio' ? 'var(--sand)' : 'var(--bone)'} /></a>
      <div className="row" style={{ gap: 4 }}>
        {route === 'today' && <span>{now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}</span>}
        <button className="sq" onClick={onMenu} aria-label="Menu"><Icon name="grid" size={20} /></button>
      </div>
    </header>
  )
}

/** Everything beyond the bar, one plain row each. */
function Menu({ route, onClose }: { route: Route; onClose: () => void }) {
  const rest = useNav().slice(BAR.length)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k)
    document.documentElement.style.overflow = 'hidden'
    return () => { removeEventListener('keydown', k); document.documentElement.style.overflow = '' }
  }, [onClose])
  return (
    <div className="menu rise">
      <div className="topbar"><Wordmark w={78} /><button className="sq" autoFocus onClick={onClose} aria-label="Close menu" style={{ color: 'var(--bone)' }}><Icon name="x" size={22} /></button></div>
      <nav aria-label="Everything else" style={{ padding: '16px 20px 0' }}>
        <h1 className="h-display" style={{ marginBottom: 12 }}>Everything else</h1>
        {rest.map((n) => (
          <a key={n.r} href={`#/${n.r}`} onClick={onClose} className="menu-row" aria-current={route === n.r ? 'page' : undefined}>
            <Icon name={n.icon} size={22} color="var(--muted)" /><span style={{ flex: 1 }}><b>{n.label}</b><small>{n.sub}</small></span><Icon name="arrow" size={18} color="var(--dim)" />
          </a>
        ))}
      </nav>
    </div>
  )
}

function BottomNav({ route, onCapture }: { route: Route; onCapture: () => void }) {
  const on = route === 'tasks' ? 'today' : route
  const tab = (n: typeof NAV[number]) => <a key={n.r} href={`#/${n.r}`} aria-current={on === n.r ? 'page' : undefined}><Icon name={n.icon} size={22} />{n.label}</a>
  return (
    <nav aria-label="Main" className="bnav">
      {tab(BAR[0])}{tab(BAR[1])}
      <button onClick={onCapture} aria-label="Capture" className="stamp"><Icon name="plus" color="#0B0B0C" size={26} sw={2.6} /></button>
      {tab(BAR[2])}{tab(BAR[3])}
    </nav>
  )
}

function Sidebar({ route, onCapture, onPalette }: { route: Route; onCapture: () => void; onPalette: () => void }) {
  const rest = useNav().slice(BAR.length)
  const on = route === 'tasks' ? 'today' : route
  const link = (n: typeof NAV[number], i: number) => (
    <a key={n.r} href={`#/${n.r}`} aria-current={on === n.r ? 'page' : undefined} className="side-link">
      <Icon name={n.icon} size={19} />{n.label}{i < 9 && <span className="k" aria-hidden="true">{i + 1}</span>}
    </a>
  )
  return (
    <nav className="side" aria-label="Main">
      <a href="#/today" aria-label="RANGE, go to Today" style={{ margin: '0 0 20px 12px' }}><Wordmark w={104} /></a>
      <button onClick={onCapture} className="btn light stamp" style={{ height: 44, padding: '0 16px', justifyContent: 'flex-start', flexShrink: 0 }}><Icon name="plus" size={18} color="#0B0B0C" sw={2.4} />Capture<span aria-hidden="true" style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 500 }}>N</span></button>
      <button onClick={onPalette} className="side-link" style={{ marginBottom: 12 }}><Icon name="search" size={19} />Search<span className="k" aria-hidden="true">Ctrl K</span></button>
      {BAR.map(link)}
      <div style={{ height: 16, flexShrink: 0 }} />
      {rest.map((n, i) => link(n, i + BAR.length))}
    </nav>
  )
}
