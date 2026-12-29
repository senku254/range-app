import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { openAssistant } from '../assistant'
import { db, type Person, type TrainKind } from '../db'
import { addDays, vibrate, ymd } from '../lib'
import { bodyWeek, daysBetween, parseYmd, personDue } from '../life'
import { Check, Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, PageTabs, Section, useToast } from '../ui/layout'
import { WeekTargetsView } from '../ui/day'
import { RoutineSection } from './Routine'
import { SuggestList, useSuggest } from './Skills'

const KINDS: [TrainKind, string][] = [['GYM', 'Gym'], ['RUN', 'Run'], ['SKILLS', 'Ball skills'], ['GAME', 'Pickup game'], ['MOBILITY', 'Mobility'], ['OTHER', 'Other']]
const KIND_LABEL = Object.fromEntries(KINDS) as Record<TrainKind, string>
const MINUTES = [20, 30, 45, 60, 90]
const EFFORT = ['Easy', 'Steady', 'Solid', 'Hard', 'All out']
const HABIT_IDEAS = ['Stretch 10 min', 'Drink 3L of water', 'Read 10 pages', 'No phone for the first 30 min', 'In bed by 22:30']
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

type T = 'training' | 'habits' | 'people'
const TABS = [['training', 'Training'], ['habits', 'Habits and sleep'], ['people', 'Check-ins']] as const

export default function You({ sub }: { sub?: string }) {
  const [tab, setTab] = useState<T>(TABS.some(([k]) => k === sub) ? sub as T : 'training')
  const week = useLiveQuery(() => bodyWeek(), [ymd()])
  const due = useLiveQuery(() => db.people.toArray().then((l) => l.filter((p) => personDue(p)).length), [])
  const left = week ? Math.max(0, week.target - week.sessions) : 0
  const line = tab === 'training' ? (week ? (left ? `${week.sessions} of ${week.target} sessions this week, ${left} to go. Court counts.` : `${week.sessions} sessions this week. Target hit, so rest counts too.`) : ' ')
    : tab === 'habits' ? 'Small things, daily. Missed days show as gaps and nothing more.'
    : due ? `${due} check-in${due > 1 ? 's' : ''} waiting.` : 'The people you want to stay close to, and how often.'
  return (
    <>
      <PageHero art={tab === 'people' ? 'life' : 'body'} title="You" sub={line} />
      <PageTabs tabs={TABS} value={tab} onChange={setTab} label="You" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        <div className="grid-12">
          {tab === 'training' && <>
            <div className="c7 stack" style={{ gap: 'var(--s6)' }}>
              <RoutineSection />
              <WeekTargetsView edit />
              <WeekCard />
            </div>
            <Section className="c5" title="Log a session" id="log"><LogSession /></Section>
            <Section className="c12" title="Last 14 days" action={<Patterns />}><Recent /></Section>
          </>}
          {tab === 'habits' && <>
            <Section className="c7" title="Habits" action={<Patterns />}><Habits /></Section>
            <Section className="c5" label="Last night" title="Sleep"><Sleep /></Section>
          </>}
          {tab === 'people' && <Section className="c7" title="Check-ins"><People /></Section>}
        </div>
      </div>
    </>
  )
}

const Patterns = () => <button className="btn sm" onClick={() => openAssistant('Any patterns in my sleep, training and habits?')}>Look for patterns</button>

function WeekCard() {
  const week = useLiveQuery(() => bodyWeek(), [ymd()])
  if (!week) return <div className="card" style={{ minHeight: 220 }} />
  const today = ymd()
  return (
    <Tilt className="card cut" max={5}>
      <div className="between" style={{ alignItems: 'flex-end' }}>
        <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
          <span className="dot" style={{ fontSize: 64, lineHeight: .85, color: 'var(--bone)' }}>{week.sessions}</span>
          <span style={{ fontSize: 17, color: 'var(--muted)' }}>of {week.target} sessions</span>
        </div>
      </div>
      <div className="days" style={{ marginTop: 22 }}>
        {week.per.map((p, i) => {
          const n = (p.court ? 1 : 0) + p.sessions.length
          const future = p.date > today
          return (
            <div key={p.date} className="day" title={[p.court && 'Court', ...p.sessions.map((s) => KIND_LABEL[s.kind])].filter(Boolean).join(', ')}>
              <span className={`box${n > 1 ? ' on' : n === 1 ? (p.court ? ' on' : ' half') : ''}${p.date === today && !n ? ' today' : ''}`} style={{ opacity: future ? .4 : 1 }}>{n > 1 ? n : ''}</span>
              <span className="d" style={{ color: p.date === today ? 'var(--bone)' : undefined }}>{DOW[i]}</span>
            </div>
          )
        })}
      </div>
      <div className="row" style={{ gap: 20, marginTop: 20, flexWrap: 'wrap' }}>
        <span className="small row" style={{ gap: 8 }}><span style={{ width: 12, height: 12, background: 'var(--bone)' }} /><b style={{ color: 'var(--bone)' }}>{week.courtDays}</b> court</span>
        <span className="small row" style={{ gap: 8 }}><span style={{ width: 12, height: 12, background: '#6B7079' }} /><b style={{ color: 'var(--bone)' }}>{week.sessions - week.courtDays}</b> other</span>
        <span className="small"><b style={{ color: 'var(--bone)' }}>{week.minutes}</b> min logged</span>
      </div>
    </Tilt>
  )
}

function LogSession() {
  const [kind, setKind] = useState<TrainKind>('GYM')
  const [min, setMin] = useState(45)
  const [effort, setEffort] = useState(3)
  const [note, setNote] = useState('')
  const [date, setDate] = useState(ymd())
  const [toast, show] = useToast()
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    await db.training.add({ kind, minutes: min, effort, note: note.trim(), date, createdAt: Date.now() })
    vibrate([30, 40, 30]); setNote(''); show(`${KIND_LABEL[kind]} logged · ${min} min`)
  }
  return (
    <form onSubmit={save} className="card stack" style={{ gap: 18 }}>
      <div className="field"><span className="label">What</span>
        <div className="chips">{KINDS.map(([k, l]) => <button type="button" key={k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
      </div>
      <div className="field"><span className="label">Minutes</span>
        <div className="chips">{MINUTES.map((m) => <button type="button" key={m} className={`chip${min === m ? ' on' : ''}`} onClick={() => setMin(m)}>{m}</button>)}</div>
      </div>
      <div className="field"><span className="label">Effort: {EFFORT[effort - 1].toLowerCase()}</span>
        <div className="row" style={{ gap: 4 }} role="radiogroup" aria-label="Effort">
          {EFFORT.map((l, i) => <button type="button" key={l} role="radio" aria-checked={effort === i + 1} aria-label={l} onClick={() => setEffort(i + 1)}
            style={{ flex: 1, height: 44, border: 0, padding: 0, background: 'transparent', display: 'flex', alignItems: 'center' }}>
            <span style={{ width: '100%', height: 10 + i * 4, background: i < effort ? 'var(--bone)' : '#2A2C30', display: 'block', alignSelf: 'flex-end' }} /></button>)}
        </div>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: 2 }}><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Legs, 5 × 5 squats" /></label>
        <label className="field" style={{ flex: 1.3 }}><span className="label">Day</span><input className="input" type="date" value={date} max={ymd()} onChange={(e) => setDate(e.target.value || ymd())} /></label>
      </div>
      <button className="btn primary cut stamp">Log session</button>
      {(kind === 'SKILLS' || kind === 'GAME') && <Drills />}
      {toast}
    </form>
  )
}

const BALL = { skills: ['ball'], text: 'basketball drills handles shooting footwork', why: 'for ball skills' }
/** Drills you saved from reels and TikToks, for a ball-skills session. */
function Drills() {
  const items = useSuggest(BALL, 3)
  return (
    <div>
      <span className="label">Drills from your saves</span>
      <div style={{ marginTop: 4 }}><SuggestList items={items} empty="Save drill reels in Studio › Skills (or share them to RANGE) and they show up here." /></div>
    </div>
  )
}

function Habits() {
  const days = Array.from({ length: 14 }, (_, i) => ymd(addDays(new Date(), i - 13)))
  const habits = useLiveQuery(() => db.habits.orderBy('order').toArray(), [])
  const done = useLiveQuery(() => db.habitDays.where('date').aboveOrEqual(days[0]).toArray(), [days[0]])
  const [name, setName] = useState('')
  const today = days[13]
  const has = (id: number, d: string) => !!done?.some((x) => x.habitId === id && x.date === d)
  const toggle = (id: number, d: string) => { vibrate(15); const key = `${id}|${d}`; return has(id, d) ? db.habitDays.delete(key) : db.habitDays.put({ key, habitId: id, date: d }) }
  const add = (n: string) => { if (!n.trim()) return; db.habits.add({ name: n.trim(), order: (habits?.length ?? 0) + 1, createdAt: Date.now() }); setName('') }
  const remove = async (id: number) => { await db.habitDays.where('habitId').equals(id).delete(); await db.habits.delete(id) }
  return (
    <div className="card">
      {!habits?.length && (
        <>
          <p className="empty">Pick one or two small things to repeat. Missed days just show as gaps, nothing more.</p>
          <div className="chips" style={{ marginTop: 6 }}>{HABIT_IDEAS.map((h) => <button key={h} className="chip" onClick={() => add(h)}>+ {h}</button>)}</div>
        </>
      )}
      <div className="rows">
        {habits?.map((h) => {
          const streak = (() => { let n = 0; for (let i = 13; i >= 0; i--) { if (has(h.id!, days[i])) n++; else if (i !== 13) break } return n })()
          return (
            <div key={h.id} className="row-item" style={{ flexWrap: 'wrap', rowGap: 10 }}>
              <button onClick={() => toggle(h.id!, today)} aria-pressed={has(h.id!, today)} aria-label={`${h.name} done today`} style={{ border: 0, background: 'transparent', padding: 8, margin: -8 }}><Check on={has(h.id!, today)} /></button>
              <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                <div className="t">{h.name}</div>
                <div className="s">{streak ? `${streak} day${streak > 1 ? 's' : ''} running` : 'Not today yet'}</div>
              </div>
              <div className="row" style={{ gap: 3 }} aria-label={`Last 14 days of ${h.name}`}>
                {days.map((d) => <button key={d} onClick={() => toggle(h.id!, d)} aria-label={`${h.name} ${d}`} style={{ width: 12, height: 24, border: 0, padding: 0, background: has(h.id!, d) ? 'var(--bone)' : d === today ? '#3A3D42' : '#24262A' }} />)}
              </div>
              <button className="iconbtn" aria-label={`Remove ${h.name}`} onClick={() => remove(h.id!)}><Icon name="x" size={16} /></button>
            </div>
          )
        })}
      </div>
      <form className="row" style={{ gap: 8, marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); add(name) }}>
        <input className="input" aria-label="New habit" placeholder="Add a habit" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn light" aria-label="Add habit" style={{ width: 52, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
      </form>
    </div>
  )
}

function Sleep() {
  const days = Array.from({ length: 14 }, (_, i) => ymd(addDays(new Date(), i - 13)))
  const nights = useLiveQuery(() => db.sleep.where('date').aboveOrEqual(days[0]).toArray(), [days[0]])
  const today = days[13]
  const last = nights?.find((n) => n.date === today)
  const logged = (nights ?? []).filter((n) => n.date >= days[7])
  const avg = logged.length ? logged.reduce((a, b) => a + b.hours, 0) / logged.length : 0
  const set = (h: number) => { vibrate(15); db.sleep.put({ date: today, hours: h }) }
  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
        <span className="dot" style={{ fontSize: 56, lineHeight: .85 }}>{last ? last.hours : '–'}</span>
        <span style={{ fontSize: 17, color: 'var(--muted)' }}>{last ? 'hours last night' : 'How long did you sleep?'}</span>
      </div>
      <div className="chips" style={{ marginTop: 16 }}>
        {[5, 6, 6.5, 7, 7.5, 8, 9].map((h) => <button key={h} className={`chip${last?.hours === h ? ' on' : ''}`} onClick={() => set(h)}>{h}h</button>)}
      </div>
      <div className="bars" style={{ height: 76, marginTop: 20 }} role="img" aria-label={`Sleep, last 14 nights. 7-day average ${avg ? avg.toFixed(1) : 'not logged'} hours.`}>
        {days.map((d) => {
          const n = nights?.find((x) => x.date === d)
          return <div key={d} style={{ flex: 1, height: n ? `${Math.min(100, n.hours / 10 * 100)}%` : 4, background: n ? (n.hours >= 7 ? 'var(--bone)' : n.hours >= 6 ? '#8E9A2A' : 'var(--orange)') : '#24262A' }} />
        })}
      </div>
      <div className="between" style={{ marginTop: 10 }}>
        <span className="meta">14 nights</span>
        <span className="small">{avg ? <>7-day average <b style={{ color: 'var(--bone)' }}>{avg.toFixed(1)}h</b></> : 'Log a few nights to see your average'}</span>
      </div>
    </div>
  )
}

function Recent() {
  const from = ymd(addDays(new Date(), -13))
  const list = useLiveQuery(() => db.training.where('date').aboveOrEqual(from).reverse().sortBy('date'), [from])
  const court = useLiveQuery(() => db.court.where('date').aboveOrEqual(from).filter((c) => c.status === 'went').count(), [from])
  if (!list?.length) return <div className="card"><p className="empty">No sessions logged in the last two weeks{court ? `, but you made court ${court} time${court > 1 ? 's' : ''}` : ''}. Log your next gym or run above.</p></div>
  return (
    <div className="card rows">
      {list.map((t) => (
        <div key={t.id} className="row-item">
          <span className="meta" style={{ width: 64, flexShrink: 0 }}>{parseYmd(t.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t">{KIND_LABEL[t.kind]} · {t.minutes} min</div>
            <div className="s">{EFFORT[t.effort - 1]}{t.note ? ` · ${t.note}` : ''}</div>
          </div>
          <button className="iconbtn" aria-label="Delete session" onClick={() => db.training.delete(t.id!)}><Icon name="x" size={16} /></button>
        </div>
      ))}
    </div>
  )
}

/* ───────────── check-ins ───────────── */

const EVERY = [3, 7, 14, 30]

function People() {
  const people = useLiveQuery(() => db.people.toArray(), [])
  const [adding, setAdding] = useState(false)
  const today = ymd()
  const sorted = [...(people ?? [])].sort((a, b) => (daysBetween(b.last, today) - b.every) - (daysBetween(a.last, today) - a.every))
  return (
    <div className="card">
      {!people?.length && !adding && <p className="empty">Add the people you want to stay close to, and how often. RANGE nudges you on Today when it's been a while. No scores, just a reminder.</p>}
      <div className="rows">
        {sorted.map((p) => <PersonRow key={p.id} p={p} today={today} />)}
      </div>
      {adding ? <PersonForm onDone={() => setAdding(false)} /> : <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add someone</button>}
    </div>
  )
}

function PersonRow({ p, today }: { p: Person; today: string }) {
  const ago = daysBetween(p.last, today)
  const due = personDue(p, today)
  return (
    <div className="row-item">
      <span style={{ width: 10, height: 10, borderRadius: '50%', background: due ? 'var(--ochre)' : '#3A3D42', flexShrink: 0 }} aria-hidden="true" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">{p.name}</div>
        <div className="s">{ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : `${ago} days ago`}, every {p.every} days</div>
        {p.note && <div className="s">{p.note}</div>}
      </div>
      {ago > 0 ? <button className={`btn sm${due ? ' light' : ''}`} onClick={() => { vibrate(20); db.people.update(p.id!, { last: today, log: [...new Set([...(p.log ?? (p.last >= ymd(new Date(p.createdAt)) ? [p.last] : [])), today])] }) }}>Checked in</button>
        : <span className="meta" style={{ color: 'var(--ochre)' }}>Done</span>}
      <button className="iconbtn" aria-label={`Remove ${p.name}`} onClick={() => db.people.delete(p.id!)}><Icon name="x" size={16} /></button>
    </div>
  )
}

function PersonForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [every, setEvery] = useState(7)
  const [note, setNote] = useState('')
  return (
    <form className="stack" style={{ gap: 14, marginTop: 14, paddingTop: 16, borderTop: '1px solid var(--line)' }}
      onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; db.people.add({ name: name.trim(), every, note: note.trim(), last: ymd(addDays(parseYmd(ymd()), -every)), createdAt: Date.now() }); onDone() }}>
      <label className="field"><span className="label">Who</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mum" /></label>
      <div className="field"><span className="label">Every</span><div className="chips">{EVERY.map((n) => <button type="button" key={n} className={`chip${every === n ? ' on' : ''}`} onClick={() => setEvery(n)}>{n} days</button>)}</div></div>
      <label className="field"><span className="label">Note (optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call, not text" /></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save</button></div>
    </form>
  )
}
