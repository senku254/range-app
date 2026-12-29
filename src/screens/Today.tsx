import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, type Idea, type IdeaItem } from '../db'
import { kes, ymd } from '../lib'
import { closeDue, dayList, focusGone, settleFocus } from '../day'
import { dueText } from '../life'
import { eventTime, eventsOn, refreshCalendar, type CalCache } from '../online'
import { DEFAULT_PLAN, envTone, envelope, getFuliza, getMoneyLeft, getPlan } from '../money'
import { parseEmbed } from '../embed'
import { Icon, Seg } from '../ui/bits'
import { useMedia, useNow } from '../ui/hooks'
import { CourtRow, ItemRow, LineHead, MoneyLine, MonthGoal, OneThing, WeekTargetsView } from '../ui/day'
import { toast } from '../ui/toast'
import { openMoneyLog } from './MoneyLog'
import { DrillOffer } from './Routine'
import { logSalary } from './Payday'

/** Rows shown before "Show all". Ticked things sit at the bottom, so what's folded away is mostly done. */
const SHOWN = { phone: 5, laptop: 6 }

export default function Today() {
  const wide = useMedia('(min-width: 760px)')
  const now = useNow(30000)
  const today = ymd(now)
  const close = useLiveQuery(() => closeDue(now), [now.getHours(), today])
  const gone = useLiveQuery(() => focusGone(), [])
  useEffect(() => { settleFocus(today); refreshCalendar() }, [today])
  useEffect(() => { if (gone) settleFocus(today) }, [gone, today])

  return (
    <div className="day-page">
      {wide && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: '4px 24px' }}>
          <h2 className="h-display">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <MonthGoal />
        </div>
      )}
      <div className="day-cols">
        <div className="day-main">
          {close && (
            <a href="#/close" className="panel row" style={{ minHeight: 60, padding: '10px 16px' }}>
              <span style={{ flex: 1 }}><b style={{ display: 'block', fontSize: 16 }}>Close the day</b><span className="small">Missed spends, tomorrow’s one thing</span></span>
              <Icon name="arrow" size={18} color="var(--muted)" />
            </a>
          )}
          <OneThing />
          {!wide && <Spotlights />}
          <TodayList today={today} now={now} add={wide} />
          <DrillOffer today={today} />
          {!wide && <Money today={today} />}
        </div>
        {wide && (
          <div className="day-side">
            <Money today={today} full />
            <WeekTargetsView />
            <Spotlights head />
          </div>
        )}
      </div>
    </div>
  )
}

function TodayList({ today, now, add }: { today: string; now: Date; add: boolean }) {
  const items = useLiveQuery(() => dayList(today), [today])
  const court = useLiveQuery(async () => (await db.court.get(today)) ?? null, [today])
  const cal = useLiveQuery(() => getKV<CalCache | null>('calendarCache', null), [])
  const [all, setAll] = useState(false)
  if (!items || court === undefined) return <section style={{ minHeight: 240 }} aria-busy="true" />
  const events = eventsOn(cal?.events ?? [], today).filter((e) => e.allDay || new Date(e.end) > now)
  const done = items.filter((i) => i.done).length + (court?.status === 'went' ? 1 : 0)
  const total = items.length + (court?.status === 'skipped' ? 0 : 1)
  const rows = [
    ...events.map((e, i) => {
      const live = !e.allDay && new Date(e.start) <= now
      return (
        <div key={`event-${i}`} className="item">
          <span style={{ width: 24, display: 'flex', justifyContent: 'center' }}><Icon name="today" size={18} color="var(--ochre)" /></span>
          <span className="t">{e.title}{e.location && <span className="small" style={{ display: 'block' }}>{e.location}</span>}</span>
          <span className="n" style={{ color: 'var(--ochre)' }}>{live ? 'Now' : eventTime(e)}</span>
        </div>
      )
    }),
    ...(court ? [] : [<CourtRow key="court" />]),
    ...items.filter((i) => !i.done).map((i) => <ItemRow key={i.key} item={i} />),
    ...(court ? [<CourtRow key="court" />] : []),
    ...items.filter((i) => i.done).map((i) => <ItemRow key={i.key} item={i} />),
  ]
  const shown = add ? SHOWN.laptop : SHOWN.phone
  const hidden = all ? 0 : rows.length > shown + 1 ? rows.length - shown : 0
  return (
    <section aria-label="Today’s list">
      <LineHead title="Today" note={`${done} of ${total} done`} />
      <div className="items">{hidden ? rows.slice(0, shown) : rows}</div>
      {!items.length && !events.length && <p className="empty">Nothing else today. Tap + to add something.</p>}
      <div className="row" style={{ gap: 20 }}>
        {hidden > 0 && <button className="textbtn" onClick={() => setAll(true)}>Show {hidden} more</button>}
        <a href="#/tasks" className="textbtn quiet">All tasks</a>
      </div>
      {add && <AddToday today={today} />}
    </section>
  )
}

function AddToday({ today }: { today: string }) {
  const [v, setV] = useState('')
  return (
    <form style={{ marginTop: 12 }} onSubmit={async (e) => {
      e.preventDefault(); if (!v.trim()) return
      const title = v.trim(); setV('')
      const id = await db.tasks.add({ title, tag: 'TASK', date: today, done: false, createdAt: Date.now() })
      toast('Added to today', () => db.tasks.delete(id))
    }}>
      <input className="input" aria-label="Add something for today" placeholder="Add something for today" enterKeyHint="done" value={v} onChange={(e) => setV(e.target.value)} />
    </form>
  )
}

/** What's safe to spend, plus the two money things that can't wait: Fuliza owed and a salary that's waiting to be split. */
function Money({ today, full }: { today: string; full?: boolean }) {
  const entries = useLiveQuery(() => db.money.where('date').above(ymd(new Date(Date.now() - 10 * 86400000))).toArray(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const fuliza = useLiveQuery(() => getFuliza(), [])
  const left = useLiveQuery(() => getMoneyLeft(today), [today])
  if (!entries || !left) return <section style={{ minHeight: full ? 144 : 48 }} aria-busy="true" />
  const env = envelope(entries, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today, left.daily)
  const notes = [
    !left.period.split && { href: '#/payday', text: 'Your salary is in. Decide where it goes', hot: false },
    left.period.split && left.period.next <= today && { tap: logSalary, text: left.period.next === today ? 'It’s payday. Log your salary when it lands' : 'Has your salary landed? Log it', hot: false },
    !!fuliza?.owed && { href: '#/money', text: `Fuliza: KES ${kes(fuliza.owed)} owed${fuliza.due ? `, due ${dueText(fuliza.due, today).toLowerCase()}` : ''}`, hot: true },
  ].filter((n) => !!n)
  return (
    <section aria-label="Money" className={full ? 'panel' : undefined} style={full ? { padding: 20 } : undefined}>
      <MoneyLine safe={env.safe} onSpend={() => openMoneyLog({ mode: 'spend' })} />
      {full && <><div style={{ marginTop: 16 }}><Seg pct={env.pct * 100} color={envTone(env.pct)} /></div><p className="small" style={{ margin: '8px 0 0' }}>KES {kes(env.spent)} of {kes(env.weekCap)} spent this week</p></>}
      {notes.map((n) => {
        const look = { className: 'row', style: { minHeight: 44, gap: 8, fontSize: 15, color: n.hot ? '#FF9A52' : 'var(--bone)', marginBottom: full ? -12 : 0 }, children: <>{n.text}<Icon name="arrow" size={16} /></> }
        return 'tap' in n ? <button key={n.text} onClick={n.tap} {...look} style={{ ...look.style, padding: 0, border: 0, background: 'none', textAlign: 'left' }} /> : <a key={n.text} href={n.href} {...look} />
      })}
    </section>
  )
}

/** An idea you've spotlit: a slim card with its next shot. The board is one tap away. */
function Spotlights({ head }: { head?: boolean }) {
  const spots = useLiveQuery(async () => {
    const ideas = await db.ideas.filter((i) => i.spotlight && i.status !== 'done').toArray()
    return Promise.all(ideas.map(async (idea) => ({ idea, items: await db.ideaItems.where('ideaId').equals(idea.id!).sortBy('order') })))
  }, [])
  if (!spots?.length) return null
  const cards = spots.map((s) => <Spot key={s.idea.id} {...s} />)
  return head ? <section className="stack" style={{ gap: 12 }}><LineHead title="Spotlight" />{cards}</section> : <>{cards}</>
}
function Spot({ idea, items }: { idea: Idea; items: IdeaItem[] }) {
  const thumb = items.filter((i) => i.kind === 'REF').map((i) => parseEmbed(i.url ?? '')?.thumb).find(Boolean)
  const shots = items.filter((i) => i.kind === 'SHOT')
  const next = shots.find((s) => !s.done)
  const size = { WIDE: 'wide', MED: 'medium', CU: 'close-up', INSERT: 'insert', MOVE: 'move' }[next?.size ?? 'MED']
  return (
    <a href={`#/ideas/${idea.id}`} className="spotline">
      <img src={thumb ?? '/art/notebook.webp'} alt="" referrerPolicy="no-referrer" onError={(e) => { const i = e.currentTarget; if (!i.src.endsWith('notebook.webp')) i.src = '/art/notebook.webp' }} />
      <span className="stack" style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <span className="serif" style={{ fontSize: 22, lineHeight: 1.1 }}>{idea.title}</span>
        <span style={{ fontSize: 14, lineHeight: 1.35, color: 'var(--muted)' }}>{next ? `Next shot: ${size}, ${next.text}` : shots.length ? 'All shots in. Time to cut it.' : 'Add the first shot'}{idea.due ? `. Due ${dueText(idea.due).toLowerCase()}` : ''}</span>
      </span>
      <Icon name="arrow" size={18} color="var(--muted)" />
    </a>
  )
}
