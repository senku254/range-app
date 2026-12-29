import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, type Errand, type Job, type Task } from '../db'
import { clashes } from '../clash'
import { ymd } from '../lib'
import { dayList, tickItem, type DayItem } from '../day'
import { dueText } from '../life'
import { refreshCalendar } from '../online'
import { Check, Icon } from '../ui/bits'
import { ItemRow, LineHead } from '../ui/day'
import { toast } from '../ui/toast'

/** Everything open in one place: today, what's coming, errands with no date, jobs, and RANGE Kit steps when it's on. */
export default function Tasks() {
  const today = ymd()
  const list = useLiveQuery(() => dayList(today), [today])
  const tasks = useLiveQuery(() => db.tasks.filter((t) => !t.done).sortBy('date'), [])
  const errands = useLiveQuery(() => db.errands.filter((e) => !e.done).toArray(), [])
  const jobs = useLiveQuery(() => db.jobs.filter((j) => j.stage < 4).toArray(), [])
  const kit = useLiveQuery(async () => (await getKitOn()) ? db.ventureTasks.orderBy('order').filter((t) => !t.done).toArray() : [], [])
  const clash = useLiveQuery(() => clashes(), [])
  useEffect(() => { void refreshCalendar() }, [])
  if (!list || !tasks || !errands || !jobs || !kit) return null

  const rows = [...tasks.map((r) => ({ kind: 'task' as const, r, due: r.date })), ...errands.map((r) => ({ kind: 'errand' as const, r, due: r.due }))]
  const now = rows.filter((x) => x.due && x.due <= today)
  const ahead = rows.filter((x) => x.due > today).sort((a, b) => a.due.localeCompare(b.due))
  const undated = rows.filter((x) => !x.due)
  const row = (x: typeof rows[number]) => <EditRow key={`${x.kind}-${x.r.id}`} kind={x.kind} r={x.r} due={x.due} today={today} of={x.kind === 'task' ? jobs.find((j) => j.id === x.r.jobId)?.title : undefined} />
  const doneToday = list.filter((i) => i.done)
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <h1 className="h-display" style={{ marginBottom: 24 }}>Tasks</h1>
      <Add today={today} />
      <div className="stack" style={{ gap: 32, marginTop: 28 }}>
        <section>
          <LineHead title="Today" note={now.length ? `${now.length} open` : undefined} />
          <div className="items">{now.map(row)}{doneToday.map((i) => <ItemRow key={i.key} item={i} />)}</div>
          {!now.length && !doneToday.length && <p className="empty">Nothing for today.</p>}
        </section>
        {ahead.length > 0 && <section><LineHead title="Coming up" note={`${ahead.length}`} /><div className="items">{ahead.map(row)}</div></section>}
        {undated.length > 0 && <section><LineHead title="No date" note="Pick one to see it on Today" /><div className="items">{undated.map(row)}</div></section>}
        {jobs.length > 0 && <section>
          <LineHead title="Jobs" note={<a href="#/studio" className="textbtn" style={{ minHeight: 0 }}>Open Studio</a>} />
          <div className="items">{jobs.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).map((j) => <JobRow key={j.id} j={j} today={today} clash={clash?.find((c) => c.kind === 'job' && c.id === j.id)?.text} />)}</div>
        </section>}
        {kit.length > 0 && <section>
          <LineHead title="RANGE Kit steps" note={<a href="#/kit" className="textbtn" style={{ minHeight: 0 }}>Open RANGE Kit</a>} />
          <div className="items">{kit.slice(0, 5).map((t) => <TickRow key={t.id} kind="kit" id={t.id!} title={t.title} />)}</div>
        </section>}
      </div>
    </div>
  )
}

const TickRow = ({ kind, id, title, note, hot, under }: { kind: DayItem['kind']; id: number; title: string; note?: string; hot?: boolean; under?: string }) => (
  <button className="item" aria-pressed="false" onClick={async () => { await tickItem({ kind, id }, true); toast(kind === 'job' ? 'Marked delivered' : 'Done', () => tickItem({ kind, id }, false)) }}>
    <Check on={false} /><span className="t">{title}{under && <span className="small" style={{ display: 'block', color: '#FF9A52' }}>{under}</span>}</span>{note && <span className={`n${hot ? ' hot' : ''}`}>{note}</span>}
  </button>
)
const JobRow = ({ j, today, clash }: { j: Job; today: string; clash?: string }) => <TickRow kind="job" id={j.id!} title={j.title} note={j.due ? dueText(j.due, today) : 'No date'} hot={!!j.due && j.due <= today} under={clash} />

function EditRow({ kind, r, due, today, of }: { kind: 'task' | 'errand'; r: Task | Errand; due: string; today: string; of?: string }) {
  const id = r.id!
  const first = (r as Errand).firstDue ?? due
  const move = async (date: string) => {
    if (kind === 'task') { if (date) await db.tasks.update(id, { date, rolls: 0 }) }
    else await db.errands.update(id, { due: date, rolls: 0, firstDue: undefined })
  }
  const remove = async () => {
    if (kind === 'task') { await db.tasks.delete(id); toast('Deleted', () => db.tasks.put(r as Task)) }
    else { await db.errands.delete(id); toast('Deleted', () => db.errands.put(r as Errand)) }
  }
  return (
    <div className="item" style={{ gap: 4, padding: 0 }}>
      <button className="item" style={{ flex: 1, width: 'auto', minWidth: 0 }} aria-pressed="false" onClick={async () => { await tickItem({ kind, id }, true); toast('Done', () => tickItem({ kind, id }, false)) }}>
        <Check on={false} /><span className="t">{r.title}{(of || (first && first !== today)) && <span className="small" style={{ display: 'block' }}>{first && first !== today && <span style={{ color: first < today ? '#FF9A52' : undefined }}>{dueText(first, today)}{of && ', '}</span>}{of && `${first && first !== today ? 'for' : 'For'} ${of}`}</span>}</span>
      </button>
      <label className="iconbtn" style={{ position: 'relative' }} title="Move to another day">
        <Icon name="today" size={18} /><span className="vh">Move {r.title} to</span>
        <input type="date" value={due} onChange={(e) => move(e.target.value)} onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* the field opens on its own */ } }} style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%' }} />
      </label>
      <button className="iconbtn" aria-label={`Delete ${r.title}`} onClick={remove}><Icon name="x" size={16} /></button>
    </div>
  )
}

/** With a date it's a task for that day; without one it waits under No date. */
function Add({ today }: { today: string }) {
  const [t, setT] = useState('')
  const [due, setDue] = useState(today)
  return (
    <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={async (e) => {
      e.preventDefault(); const title = t.trim(); if (!title) return
      setT('')
      if (due) { const id = await db.tasks.add({ title, tag: 'TASK', date: due, done: false, createdAt: Date.now() }); toast('Added', () => db.tasks.delete(id)) }
      else { const id = await db.errands.add({ title, due: '', done: false, createdAt: Date.now() }); toast('Added with no date', () => db.errands.delete(id)) }
    }}>
      <input className="input" style={{ flex: '2 1 220px' }} aria-label="New task" placeholder="Add a task or errand" enterKeyHint="done" value={t} onChange={(e) => setT(e.target.value)} />
      <input className="input" style={{ flex: '1 1 140px' }} type="date" aria-label="Day (clear it for no date)" value={due} onChange={(e) => setDue(e.target.value)} />
      <button className="btn light" disabled={!t.trim()}>Add</button>
    </form>
  )
}
