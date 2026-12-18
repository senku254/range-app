import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Bill, type Cadence, type Person } from '../db'
import { addDays, kes, vibrate, ymd } from '../lib'
import { daysBetween, dueText, nextDue, parseYmd, personDue } from '../life'
import { Check, Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, Section, useToast } from '../ui/layout'

const CADENCE: [Cadence, string][] = [['monthly', 'Monthly'], ['yearly', 'Yearly'], ['once', 'Once']]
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
          <Section className="c7" label="Bills and renewals" title="Due soon"><Bills /></Section>
          <Section className="c5" label="Every month" title="Fixed costs"><Fixed /></Section>
          <Section className="c7" label="Documents, errands, admin" title="Errands"><Errands /></Section>
          <Section className="c5" label="Stay close" title="Check-ins"><People /></Section>
        </div>
      </div>
    </>
  )
}

function Bills() {
  const bills = useLiveQuery(() => db.bills.orderBy('due').toArray(), [])
  const [adding, setAdding] = useState(false)
  const [toast, show] = useToast()
  const today = ymd()
  const pay = async (b: Bill) => {
    vibrate([30, 40, 30])
    if (b.logToMoney) await db.money.add({ kind: 'spent', amount: b.amount, note: b.name, date: today, createdAt: Date.now() })
    if (b.cadence === 'once') await db.bills.delete(b.id!)
    else await db.bills.update(b.id!, { due: nextDue(b.due, b.cadence) })
    show(`${b.name} paid${b.logToMoney ? ` · KES ${kes(b.amount)} logged in Money` : ''}`)
  }
  return (
    <div className="card">
      {!bills?.length && !adding && <p className="empty">Add rent, internet, phone, subscriptions and yearly renewals. RANGE puts them on Today before they're due, and logs them in Money when you mark them paid.</p>}
      <div className="rows">
        {bills?.map((b) => {
          const n = daysBetween(today, b.due)
          const tone = n < 0 ? 'var(--red)' : n <= 2 ? 'var(--orange)' : n <= 7 ? 'var(--bone)' : 'var(--dim)'
          return (
            <div key={b.id} className="row-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="t">{b.name}</div>
                <div className="s"><b style={{ color: tone }}>{dueText(b.due, today)}</b> · KES {kes(b.amount)} · {b.cadence}</div>
              </div>
              <button className={`btn sm${n <= 2 ? ' light' : ''}`} onClick={() => pay(b)}>Paid</button>
              <button className="iconbtn" aria-label={`Delete ${b.name}`} onClick={() => db.bills.delete(b.id!)}><Icon name="x" size={16} /></button>
            </div>
          )
        })}
      </div>
      {adding ? <BillForm onDone={() => setAdding(false)} /> : <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add a bill</button>}
      {toast}
    </div>
  )
}

function BillForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [cadence, setCadence] = useState<Cadence>('monthly')
  const [due, setDue] = useState(ymd())
  const [log, setLog] = useState(true)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(amount.replace(/[, ]/g, ''))
    if (!name.trim() || !n) return
    await db.bills.add({ name: name.trim(), amount: n, cadence, due, logToMoney: log, createdAt: Date.now() })
    onDone()
  }
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14, marginTop: 14, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: 2 }}><span className="label">Bill</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Home internet" /></label>
        <label className="field" style={{ flex: 1 }}><span className="label">KES</span><input className="input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="3,000" /></label>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="field"><span className="label">Repeats</span><div className="chips">{CADENCE.map(([k, l]) => <button type="button" key={k} className={`chip${cadence === k ? ' on' : ''}`} onClick={() => setCadence(k)}>{l.toUpperCase()}</button>)}</div></div>
        <label className="field" style={{ flex: 1, minWidth: 150 }}><span className="label">Next due</span><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value || ymd())} /></label>
      </div>
      <button type="button" className="row" onClick={() => setLog(!log)} aria-pressed={log} style={{ border: 0, background: 'transparent', padding: 0, gap: 12, textAlign: 'left', fontSize: 15, color: 'var(--muted)' }}>
        <Check on={log} />Log it in Money as spent when I mark it paid
      </button>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save bill</button></div>
    </form>
  )
}

function Fixed() {
  const bills = useLiveQuery(() => db.bills.toArray(), [])
  const monthly = (bills ?? []).filter((b) => b.cadence === 'monthly').reduce((a, b) => a + b.amount, 0)
  const yearly = (bills ?? []).filter((b) => b.cadence === 'yearly').reduce((a, b) => a + b.amount, 0)
  const total = monthly + yearly / 12
  return (
    <Tilt className="card cut" max={5}>
      <div className="label">Per month, with yearly renewals spread out</div>
      <div className="row" style={{ alignItems: 'baseline', gap: 10, marginTop: 10 }}>
        <span className="dot" style={{ fontSize: 44, lineHeight: .9 }}>{kes(total)}</span><span style={{ fontSize: 16, color: 'var(--muted)' }}>KES</span>
      </div>
      <div className="rows" style={{ marginTop: 14 }}>
        <div className="kv"><span className="small" style={{ fontSize: 15 }}>Monthly bills</span><span className="mono">{kes(monthly)}</span></div>
        <div className="kv"><span className="small" style={{ fontSize: 15 }}>Yearly ÷ 12</span><span className="mono">{kes(yearly / 12)}</span></div>
        <div className="kv"><span className="small" style={{ fontSize: 15 }}>3 months covered</span><span className="mono" style={{ color: 'var(--fluoro)' }}>{kes(total * 3)}</span></div>
      </div>
      <p className="small" style={{ margin: '10px 0 0' }}>Use the last line as your emergency fund target in Money.</p>
    </Tilt>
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
