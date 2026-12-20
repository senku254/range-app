import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Person } from '../db'
import { addDays, vibrate, ymd } from '../lib'
import { daysBetween, dueText, parseYmd, personDue } from '../life'
import { Check, Icon } from '../ui/bits'
import { PageHero, Section, useToast } from '../ui/layout'

const EVERY = [3, 7, 14, 30]

export default function Life() {
  const today = ymd()
  const bills = useLiveQuery(() => db.bills.orderBy('due').toArray(), [])
  const people = useLiveQuery(() => db.people.toArray(), [])
  const week = ymd(addDays(new Date(), 7))
  const dueBills = (bills ?? []).filter((b) => b.due <= week).length
  const dueP = (people ?? []).filter((p) => personDue(p, today)).length
  const sub = bills === undefined ? ' ' : dueBills || dueP
    ? [dueBills && `${dueBills} bill${dueBills > 1 ? 's' : ''} due this week`, dueP && `${dueP} check-in${dueP > 1 ? 's' : ''} waiting`].filter(Boolean).join(' and ') + '.'
    : 'Nothing due this week. Bills, the people who matter, and the errands that slip all live here.'
  return (
    <>
      <PageHero art="life" outline="LIFE" kicker={<>Life · admin and people</>} title={<>Keep life <em style={{ color: 'var(--ochre)' }}>running.</em></>} sub={sub} />
      <div className="page">
        <div className="grid-12">
          <Section className="c12" label="Bills and renewals" title="Bills live in Money now"><BillsLink /></Section>
          <Section className="c7" label="Documents, errands, admin" title="Errands"><Errands /></Section>
          <Section className="c5" label="Stay close" title="Check-ins"><People /></Section>
        </div>
      </div>
    </>
  )
}

/** Bills moved to Money (Plan), where they come off the top of the payday plan. */
function BillsLink() {
  const bills = useLiveQuery(() => db.bills.orderBy('due').limit(3).toArray(), [])
  const today = ymd()
  return (
    <a href="#/money/plan" className="card cut row" style={{ color: 'inherit', gap: 16, flexWrap: 'wrap', maxWidth: 760 }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 16 }}>{bills?.length ? bills.map((b) => `${b.name} ${dueText(b.due, today).toLowerCase()}`).join(' · ') : 'No bills yet.'}</div>
        <div className="small" style={{ marginTop: 4 }}>Rent, the loan and subscriptions sit in Money › Plan, where they come off the top of your payday plan and log under Bills when paid.</div>
      </div>
      <span className="row" style={{ gap: 8, color: 'var(--ochre)' }}>Open bills<Icon name="arrow" size={16} /></span>
    </a>
  )
}

function Errands() {
  const list = useLiveQuery(() => db.errands.toArray(), [])
  const [t, setT] = useState('')
  const [due, setDue] = useState('')
  const [toast, show] = useToast()
  const [since] = useState(() => Date.now() - 3 * 86400000)
  const today = ymd()
  const open = (list ?? []).filter((e) => !e.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const done = (list ?? []).filter((e) => e.done && e.doneAt && e.doneAt > since)
  const toSlate = async (title: string) => { await db.tasks.add({ title, tag: 'LIFE', date: today, done: false, createdAt: Date.now() }); show('Added to today’s slate') }
  return (
    <div className="card">
      {!open.length && <p className="empty">Nothing waiting. Add the things that slip: KRA returns, NHIF, ID renewal, a parcel to collect.</p>}
      <div className="rows">
        {open.map((e) => (
          <div key={e.id} className="row-item">
            <button onClick={() => { vibrate(15); db.errands.update(e.id!, { done: true, doneAt: Date.now() }) }} aria-label={`Done: ${e.title}`} style={{ border: 0, background: 'transparent', padding: 8, margin: -8 }}><Check on={false} /></button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="t">{e.title}</div>
              {e.due && <div className="s" style={{ color: e.due < today ? 'var(--red)' : e.due === today ? 'var(--orange)' : undefined }}>{dueText(e.due, today)}</div>}
            </div>
            <button className="textbtn" onClick={() => toSlate(e.title)}>To today</button>
            <button className="iconbtn" aria-label={`Delete ${e.title}`} onClick={() => db.errands.delete(e.id!)}><Icon name="x" size={16} /></button>
          </div>
        ))}
        {done.map((e) => (
          <div key={e.id} className="row-item" style={{ opacity: .5 }}>
            <button onClick={() => db.errands.update(e.id!, { done: false })} aria-label={`Not done: ${e.title}`} style={{ border: 0, background: 'transparent', padding: 8, margin: -8 }}><Check on /></button>
            <div className="t" style={{ flex: 1, textDecoration: 'line-through' }}>{e.title}</div>
          </div>
        ))}
      </div>
      <form className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); if (!t.trim()) return; db.errands.add({ title: t.trim(), due, done: false, createdAt: Date.now() }); setT(''); setDue('') }}>
        <input className="input" style={{ flex: '2 1 180px' }} aria-label="New errand" placeholder="Add an errand" value={t} onChange={(e) => setT(e.target.value)} />
        <input className="input" style={{ flex: '1 1 130px' }} type="date" aria-label="Due date (optional)" value={due} onChange={(e) => setDue(e.target.value)} />
        <button className="btn light" aria-label="Add errand" style={{ width: 52, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
      </form>
      {toast}
    </div>
  )
}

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
        <div className="s">{ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : `${ago} days ago`} · every {p.every}d</div>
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
      <div className="field"><span className="label">Every</span><div className="chips">{EVERY.map((n) => <button type="button" key={n} className={`chip${every === n ? ' on' : ''}`} onClick={() => setEvery(n)}>{n} DAYS</button>)}</div></div>
      <label className="field"><span className="label">Note (optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call, not text" /></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save</button></div>
    </form>
  )
}
