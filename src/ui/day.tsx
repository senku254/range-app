import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV } from '../db'
import { hhmm, kes, monthName, notify, vibrate, ymd } from '../lib'
import {
  COUNTS_AFTER, endRun, finishFocus, focusOptions, getTargets, NO_FOCUS, runTime, setTarget, tickItem, undoFinish, weekTargets,
  type DayItem, type Focus, type FocusDone, type FocusRun, type Targets,
} from '../day'
import { Check, Icon, Wordmark } from './bits'
import { Sheet } from './sheet'
import { toast } from './toast'
import { useNow } from './hooks'

/* The pieces Today, the morning plan, the evening close, Tasks and Review share. */

export const LineHead = ({ title, note }: { title: ReactNode; note?: ReactNode }) => <div className="line-head"><h2 className="h-section">{title}</h2>{note && <span>{note}</span>}</div>

/** The photo, wordmark and Skip at the top of the morning plan and the evening close. */
export function FullHead({ art, title, action }: { art: string; title: string; action: ReactNode }) {
  return (
    <header className="full-head">
      <img src={art} alt="" fetchPriority="high" />
      <div className="topbar"><Wordmark w={78} />{action}</div>
      <h1 className="h-display">{title}</h1>
    </header>
  )
}

/* ───────────── the one thing ───────────── */

/** Pick a different one thing: one tap on a RANGE Kit step, a job, an idea or a task, or your own words. */
export function SwapSheet({ title, current, onPick, onClose }: { title: string; current: string; onPick: (f: Focus) => void; onClose: () => void }) {
  const groups = useLiveQuery(() => focusOptions(), [])
  const [own, setOwn] = useState('')
  const pick = (f: Focus) => { vibrate(20); onPick(f); onClose() }
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (own.trim()) pick({ title: own.trim(), tag: 'TASK' }) }}>
        <input className="input" aria-label="Your own one thing" placeholder="Or write your own" value={own} onChange={(e) => setOwn(e.target.value)} style={{ minWidth: 0 }} />
        <button className="btn" disabled={!own.trim()}>Use it</button>
      </form>
      {groups?.map((g) => {
        const items = g.items.filter((f) => f.title !== current)
        return items.length > 0 && (
          <section key={g.group}>
            <LineHead title={g.group} />
            <div className="items">{items.map((f) => <button key={`${f.ref?.kind}-${f.ref?.id}`} className="item" onClick={() => pick(f)}><span className="t">{f.title}</span><Icon name="arrow" size={18} color="var(--dim)" /></button>)}</div>
          </section>
        )
      })}
      {groups && !groups.some((g) => g.items.some((f) => f.title !== current)) && <p className="empty">Nothing else is open. Write your own above.</p>}
    </Sheet>
  )
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** The yellow card. One per day, and the only yellow on the screen. */
export function OneThing() {
  const focus = useLiveQuery(() => getKV<Focus>('focus', NO_FOCUS), [])
  const run = useLiveQuery(() => getKV<FocusRun | null>('focusRun', null), [])
  const minutes = useLiveQuery(() => getKV('focusMinutes', 30), []) ?? 30
  const log = useLiveQuery(() => getKV<FocusDone[]>('focusDoneLog', []), [])
  const more = useLiveQuery(() => getKV('focusMore', 0), [])
  const now = useNow(run ? 1000 : 60000)
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const blocks = useLiveQuery(() => db.focus.where('startedAt').aboveOrEqual(from).toArray(), [from])
  const [swap, setSwap] = useState(false)
  if (!focus || run === undefined || !log || more === undefined) return <section className="one" aria-busy="true" style={{ minHeight: 210 }} />

  const last = log.filter((d) => d.at >= from).at(-1)
  const t = runTime(run, Math.max(now.getTime(), run?.startedAt ?? 0))
  const paused = !!run && !t.running && t.left > 0
  const already = blocks?.reduce((a, b) => a + b.minutes, 0) ?? 0
  const long = focus.title.length > 44 ? 'shout long' : 'shout'

  const finish = async () => {
    vibrate([30, 40, 30])
    if (run) await endRun(focus.title)
    const entry = await finishFocus(focus)
    toast(entry.ventureTaskId ? 'Done, and ticked in RANGE Kit' : 'Done', () => undoFinish(entry))
  }
  const toggle = () => {
    vibrate(20)
    if (!run) { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); return setKV('focusRun', { startedAt: Date.now(), minutes }) }
    if (t.running) return setKV('focusRun', { ...run, pausedLeft: t.left })
    return setKV('focusRun', { startedAt: Date.now() - (run.minutes * 60 - t.left) * 1000, minutes: run.minutes })
  }
  const stop = async () => { const m = await endRun(focus.title); toast(m ? `${m} minutes logged. Today counts.` : `Stopped. ${COUNTS_AFTER} minutes makes the day count.`) }

  if (last && !run && more < last.at) return (
    <section className="one cut done" aria-label="The one thing">
      <h1 className={last.title.length > 44 ? 'shout long' : 'shout'}>{last.title}</h1>
      <p>Done. That’s today’s one thing, so anything after this is extra.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => setKV('focusMore', last.at)}>{focus.title ? 'Do the next one' : 'Pick another'}</button>
        <button className="btn ghost" onClick={() => undoFinish(last)}>Undo</button>
      </div>
    </section>
  )
  return (
    <section className="one cut" aria-label="The one thing">
      <div className="between" style={{ fontSize: 15, fontWeight: 600 }}><span>The one thing</span>{focus.title && !run && <button className="link" onClick={() => setSwap(true)}>Swap</button>}{run && <button className="link" onClick={stop}>Stop</button>}</div>
      <h1 className={long}>{focus.title || 'Pick one thing for today'}</h1>
      {run && <div className="stack" style={{ gap: 8 }}>
        <span className="num" style={{ fontSize: 34, lineHeight: 1, fontWeight: 800 }} role="timer" aria-label={`${Math.ceil(t.left / 60)} minutes left`}>{mmss(t.left)}</span>
        <div className="bar" aria-hidden="true"><i style={{ width: `${t.spent / (run.minutes * 60) * 100}%` }} /></div>
      </div>}
      <div className="between">
        <p>{!focus.title ? 'Ten minutes on it makes the day count.'
          : run ? (t.spent >= COUNTS_AFTER * 60 ? 'That counts. Keep going if it’s flowing.' : paused ? 'Paused.' : 'Ten minutes counts.')
          : already >= COUNTS_AFTER ? `${already} minutes in. Today counts.` : 'Ten minutes counts.'}
          {focus.title && <><br /><button className="link" onClick={finish} style={{ margin: '-6px 0 -12px' }}>Mark done</button></>}
        </p>
        {focus.title
          ? <button className="btn ink" onClick={toggle}><Icon name={t.running ? 'pause' : 'play'} size={16} sw={2.4} />{t.running ? 'Pause' : paused ? 'Resume' : 'Start'}</button>
          : <button className="btn ink" onClick={() => setSwap(true)}>Choose</button>}
      </div>
      {swap && <SwapSheet title="Swap the one thing" current={focus.title} onClose={() => setSwap(false)} onPick={(f) => {
        const before = focus
        setKV('focus', f); toast(`Today’s one thing: ${f.title}`, () => setKV('focus', before))
      }} />}
    </section>
  )
}

/** Watches a running timer on every screen, and logs it when time is up. */
export function FocusWatcher() {
  const run = useLiveQuery(() => getKV<FocusRun | null>('focusRun', null), [])
  useEffect(() => {
    if (!run || run.pausedLeft !== undefined) return
    const t = setTimeout(async () => {
      const { title } = await getKV<Focus>('focus', NO_FOCUS)
      const m = await endRun(title)
      if (!m) return
      vibrate([200, 100, 200])
      toast(`${m} minutes on ${title}. Today counts.`)
      notify('Time’s up', `${m} minutes on ${title}. Mark it done or leave it for tomorrow.`)
    }, Math.max(0, runTime(run).left * 1000))
    return () => clearTimeout(t)
  }, [run])
  return null
}

/* ───────────── lists ───────────── */

export function ItemRow({ item }: { item: DayItem }) {
  const tick = async () => {
    vibrate(15)
    await tickItem(item, !item.done)
    if (item.kind === 'job') toast(item.done ? 'Back to open' : 'Marked delivered', () => tickItem(item, item.done))
  }
  return (
    <button className={`item${item.done ? ' is-done' : ''}`} aria-pressed={item.done} onClick={tick}>
      <Check on={item.done} /><span className="t">{item.title}</span><span className={`n${item.hot ? ' hot' : ''}`}>{item.note}</span>
    </button>
  )
}

/** Court as a line in the list: tick it when you went, or skip it. */
export function CourtRow() {
  const today = ymd()
  const rec = useLiveQuery(async () => (await db.court.get(today)) ?? null, [today])
  const at = useLiveQuery(() => getKV('courtTime', '06:00'), [])
  if (rec === undefined) return null
  if (rec) return (
    <button className="item is-done" aria-pressed="true" onClick={() => db.court.delete(today)}>
      <Check on={rec.status === 'went'} /><span className="t">Court</span><span className="n">{rec.status === 'went' ? 'Done' : 'Skipped'}</span>
    </button>
  )
  return (
    <div className="item" style={{ padding: 0 }}>
      <button className="item" style={{ flex: 1, width: 'auto' }} aria-pressed="false" onClick={() => { vibrate(30); db.court.put({ date: today, status: 'went' }) }}><Check on={false} /><span className="t">Court</span><span className="n">{hhmm() < (at ?? '06:00') ? at : ''}</span></button>
      <button className="textbtn quiet" style={{ padding: '0 4px' }} onClick={() => db.court.put({ date: today, status: 'skipped' })} aria-label="Skip court today">Skip</button>
    </div>
  )
}

export function MoneyLine({ safe, onSpend }: { safe: number; onSpend: () => void }) {
  return (
    <div className="between">
      <a href="#/money" style={{ fontSize: 15, lineHeight: 1.4, color: 'var(--muted)' }}>
        <span className="num" style={{ display: 'block', fontSize: 24, lineHeight: 1.15, fontWeight: 750, color: safe < 0 ? '#FF8F7F' : 'var(--bone)' }}>KES {kes(Math.abs(safe))}</span>{safe < 0 ? 'over for today' : 'safe to spend today'}
      </a>
      <button className="btn fill" onClick={onSpend}><Icon name="plus" size={18} />Spend</button>
    </div>
  )
}

/* ───────────── weekly targets ───────────── */

export function WeekTargetsView({ edit = false }: { edit?: boolean }) {
  const w = useLiveQuery(() => weekTargets(), [])
  const [editing, setEditing] = useState(false)
  if (!w) return <section style={{ minHeight: 140 }} aria-busy="true" />
  return (
    <section>
      <div className="line-head"><h2 className="h-section">This week</h2>
        {edit ? <button className="textbtn" aria-expanded={editing} onClick={() => setEditing(!editing)} style={{ marginTop: -11 }}>{editing ? 'Done' : 'Change targets'}</button> : <span>{skipText(w.skipsLeft)}</span>}
      </div>
      {editing ? <TargetEditor cap={w.cap} /> : (
        <div style={{ marginTop: 4 }}>
          {w.rows.map((r) => (
            <div key={r.key} className="target">
              <span style={{ width: 116, fontSize: 15 }}>{r.label}</span>
              <span className="cells" aria-hidden="true">{Array.from({ length: r.target }, (_, i) => <i key={i} className={i < r.done ? 'on' : i >= r.target - r.skipped ? 'skip' : ''} />)}</span>
              <span className="num" style={{ width: 48, textAlign: 'right', fontSize: 14, color: 'var(--muted)' }}>{r.done} of {r.target}</span>
            </div>
          ))}
          {edit && <p className="small" style={{ margin: '8px 0 0' }}>{skipText(w.skipsLeft)}. A striped block is a day a skip has covered.</p>}
        </div>
      )}
    </section>
  )
}
const skipText = (n: number) => n === 1 ? '1 skip left' : n ? `${n} skips left` : 'No skips left'

function TargetEditor({ cap }: { cap: number }) {
  const t = useLiveQuery(() => getTargets(), [])
  if (!t) return null
  const rows: [keyof Targets, string, number][] = [['court', 'Court days', 7], ['training', 'Training sessions, court included', 14], ['under', `Days under KES ${kes(cap)}`, 7], ['skips', 'Skips you get', 5]]
  return (
    <div className="items" style={{ marginTop: 4 }}>
      {rows.map(([k, label, max]) => (
        <div key={k} className="item">
          <span className="t">{label}</span>
          <button className="btn sm" aria-label={`Fewer: ${label}`} disabled={t[k] <= (k === 'skips' ? 0 : 1)} style={{ width: 44, padding: 0 }} onClick={() => setTarget(k, t[k] - 1)}><Icon name="minus" size={16} /></button>
          <span className="num" aria-live="polite" style={{ width: 24, textAlign: 'center', fontWeight: 700 }}>{t[k]}</span>
          <button className="btn sm" aria-label={`More: ${label}`} disabled={t[k] >= max} style={{ width: 44, padding: 0 }} onClick={() => setTarget(k, t[k] + 1)}><Icon name="plus" size={16} /></button>
        </div>
      ))}
    </div>
  )
}

/** The month's one goal, editable where it's shown. */
export function MonthGoal() {
  const goal = useLiveQuery(() => getKV('monthlyLock', ''), [])
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState('')
  const month = monthName()
  const save = () => { setKV('monthlyLock', v.trim()); setEdit(false) }
  if (edit) return (
    <form onSubmit={(e) => { e.preventDefault(); save() }} style={{ flex: '1 1 280px', maxWidth: 420 }}>
      <input className="input" autoFocus aria-label={`${month}’s goal`} placeholder={`One goal for ${month}`} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Escape') setEdit(false) }} />
    </form>
  )
  return <button onClick={() => { setV(goal ?? ''); setEdit(true) }} title="Edit" style={{ minHeight: 44, padding: 0, border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 16, lineHeight: 1.4, textAlign: 'left' }}>{goal ? `${month}’s goal: ${goal}` : `Set one goal for ${month}`}</button>
}
