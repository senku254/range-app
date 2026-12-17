import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, KIT_PATH, type MoneyKind } from '../db'
import { kes, monthShort, vibrate, ymd } from '../lib'
import { Icon, Label, Seg } from '../ui/bits'

export default function Money() {
  const entries = useLiveQuery(() => db.money.orderBy('createdAt').reverse().toArray(), [])
  const goals = useLiveQuery(() => db.goals.orderBy('order').toArray(), [])
  const board = useLiveQuery(() => db.board.orderBy('order').toArray(), [])
  const [form, setForm] = useState<MoneyKind | null>(null)
  const saved = (id: string) => (entries ?? []).filter((m) => m.kind === 'saved' && m.goalId === id).reduce((a, b) => a + b.amount, 0)
  const kit = saved('kit')
  const now = new Date()
  const month = now.toISOString().slice(0, 7)
  const sum = (k: MoneyKind) => (entries ?? []).filter((m) => m.kind === k && m.date.startsWith(month)).reduce((a, b) => a + b.amount, 0)
  // actual cumulative kit savings by month of 2027
  const actual = KIT_PATH.map((_, i) => {
    const end = `2027-${String(i + 1).padStart(2, '0')}-31`
    return (entries ?? []).filter((m) => m.kind === 'saved' && m.goalId === 'kit' && m.date <= end).reduce((a, b) => a + b.amount, 0)
  })
  const curM = now.getFullYear() === 2027 ? now.getMonth() : now.getFullYear() < 2027 ? -1 : 11
  const max = 235134
  const cycle = (id: number, s: string) => db.board.update(id, { status: s === 'next' ? 'done' : s === 'done' ? 'later' : 'next' })

  return (
    <div style={{ padding: '20px 22px', maxWidth: 980 }} className="stack">
      <Label>Kit fund · first 2-light kit</Label>
      <div className="between" style={{ alignItems: 'flex-end', marginTop: 8 }}>
        <div className="dot" style={{ fontSize: 52, lineHeight: .9 }}>{kes(kit)}</div>
        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'right', lineHeight: 1.6 }}>KES<br />OF 215,000</div>
      </div>
      <div style={{ marginTop: 12 }}><Seg pct={kit / 215000 * 100} h={12} /></div>
      <div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 8, letterSpacing: '.08em', lineHeight: 1.6 }}>8,000/MO · 15,000/MO FROM MAY · + 30% COMMISSION · BUY DEC 2027</div>

      <section style={{ marginTop: 20 }}>
        <div className="between"><Label>Plan vs actual · KES '000</Label><div className="row" style={{ gap: 10 }}><span className="label"><span style={{ display: 'inline-block', width: 8, height: 8, background: '#3A3D42', marginRight: 5 }} />PLAN</span><span className="label"><span style={{ display: 'inline-block', width: 8, height: 8, background: 'var(--fluoro)', marginRight: 5 }} />SAVED</span></div></div>
        <div className="row" style={{ gap: 4, marginTop: 10, alignItems: 'flex-end' }} role="img" aria-label={`Kit fund plan for 2027, ending at 235,134 KES in December. Saved so far: ${kes(kit)} KES.`}>
          {KIT_PATH.map((v, i) => (
            <div key={i} className="stack" style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <div style={{ width: '100%', height: 80, display: 'flex', alignItems: 'flex-end', position: 'relative' }}>
                <div style={{ width: '100%', height: Math.max(2, v / max * 80), background: i === curM ? '#5A5D63' : '#2E3034' }} />
                {i <= curM && actual[i] > 0 && <div style={{ position: 'absolute', left: '25%', width: '50%', bottom: 0, height: Math.max(2, Math.min(80, actual[i] / max * 80)), background: 'var(--fluoro)' }} />}
              </div>
              <span className="mono" style={{ fontSize: 9, color: i === curM ? 'var(--fluoro)' : 'var(--dim)' }}>{monthShort(i)[0]}</span>
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8, marginTop: 20 }}>
        <button className="btn" onClick={() => setForm('spent')}>+ Spent</button>
        <button className="btn" onClick={() => setForm('earned')}>+ Earned</button>
        <button className="btn light" onClick={() => setForm('saved')}>+ Saved</button>
      </div>
      {form && <LogForm kind={form} onDone={() => setForm(null)} goals={goals?.map((g) => ({ id: g.id, name: g.name })) ?? []} />}

      <div className="row" style={{ gap: 8, marginTop: 14 }}>
        {(['earned', 'spent', 'saved'] as MoneyKind[]).map((k) => (
          <div key={k} className="card" style={{ flex: 1, padding: 12 }}><Label>{k} · {monthShort(now.getMonth())}</Label><div className="mono" style={{ fontSize: 14, marginTop: 6 }}>{kes(sum(k))}</div></div>
        ))}
      </div>

      <section style={{ marginTop: 20 }}>
        <Label>Goals</Label>
        {goals?.map((g) => <GoalRow key={g.id} id={g.id} name={g.name} note={g.note} target={g.target} saved={saved(g.id)} />)}
      </section>

      <section style={{ marginTop: 20 }}>
        <Label>Recent</Label>
        {(entries ?? []).slice(0, 12).map((m) => (
          <div key={m.id} className="listrow">
            <span className="mono" style={{ fontSize: 10, width: 54, color: m.kind === 'earned' ? 'var(--fluoro)' : m.kind === 'saved' ? 'var(--ochre)' : 'var(--orange)', letterSpacing: '.1em' }}>{m.kind.toUpperCase()}</span>
            <span style={{ flex: 1, fontSize: 14 }}>{m.note || '—'}<span className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginLeft: 8 }}>{m.date.slice(5)}</span></span>
            <span className="mono" style={{ fontSize: 13 }}>{kes(m.amount)}</span>
            <button aria-label="Delete entry" onClick={() => db.money.delete(m.id!)} style={{ border: 0, background: 'transparent', width: 32, height: 32 }}><Icon name="x" size={14} color="var(--dim)" /></button>
          </div>
        ))}
        {!entries?.length && <p style={{ color: 'var(--dim)', fontSize: 14 }}>Nothing logged yet. Your first KES 8,000 goes in on payday.</p>}
      </section>

      <section style={{ marginTop: 20 }}>
        <Label>Studio board · tap to move</Label>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {board?.map((b) => (
            <button key={b.id} onClick={() => cycle(b.id!, b.status)} className="mono" style={{ padding: '8px 10px', fontSize: 11, border: b.status === 'done' ? 0 : '1px solid #2A2C30', background: b.status === 'done' ? 'var(--bone)' : 'transparent', color: b.status === 'done' ? '#0B0B0C' : b.status === 'later' ? 'var(--dim)' : '#C9CCD1' }}>
              {b.name}{b.status === 'later' && ' · later'}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

function LogForm({ kind, goals, onDone }: { kind: MoneyKind; goals: { id: string; name: string }[]; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState(kind === 'saved' ? 'Standing order' : '')
  const [goal, setGoal] = useState('kit')
  const [date, setDate] = useState(ymd())
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(amount.replace(/[, ]/g, '')); if (!n) return
    await db.money.add({ kind, amount: n, note: note.trim(), goalId: kind === 'saved' ? goal : undefined, date, createdAt: Date.now() })
    vibrate(30); onDone()
  }
  return (
    <form onSubmit={submit} className="card cut stack" style={{ gap: 10, marginTop: 10 }}>
      <div className="between"><Label>Log {kind}</Label><button type="button" onClick={onDone} aria-label="Cancel" style={{ border: 0, background: 'transparent' }}><Icon name="x" size={16} color="var(--dim)" /></button></div>
      <label className="stack" style={{ gap: 6 }}><span className="label">Amount (KES)</span><input className="input" inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="8,000" /></label>
      <label className="stack" style={{ gap: 6 }}><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'earned' ? 'Brokered day commission' : kind === 'spent' ? 'Transport' : ''} /></label>
      <div className="row" style={{ gap: 8 }}>
        {kind === 'saved' && <label className="stack" style={{ gap: 6, flex: 1 }}><span className="label">Goal</span><select className="input" value={goal} onChange={(e) => setGoal(e.target.value)}>{goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <label className="stack" style={{ gap: 6, flex: 1 }}><span className="label">Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <button className="btn primary">Log it</button>
    </form>
  )
}

function GoalRow({ id, name, note, target, saved }: { id: string; name: string; note: string; target: number | null; saved: number }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(String(target ?? ''))
  return (
    <div className="listrow" style={{ display: 'block' }}>
      <div className="between">
        <div><div style={{ fontSize: 14 }}>{name}</div><div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 3 }}>{note}</div></div>
        {edit ? (
          <form onSubmit={(e) => { e.preventDefault(); db.goals.update(id, { target: Number(v.replace(/[, ]/g, '')) || null }); setEdit(false) }} className="row" style={{ gap: 6 }}>
            <input className="input" aria-label={`Target for ${name}`} inputMode="numeric" autoFocus value={v} onChange={(e) => setV(e.target.value)} style={{ width: 110, padding: '8px 10px' }} />
            <button className="btn sm light">Set</button>
          </form>
        ) : (
          <button onClick={() => setEdit(true)} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: target ? 'var(--muted)' : 'var(--fluoro)', textAlign: 'right' }}>
            {kes(saved)}{target ? ` / ${kes(target)}` : ' · SET TARGET'}
          </button>
        )}
      </div>
      {!!target && <div style={{ marginTop: 8 }}><Seg pct={saved / target * 100} h={6} /></div>}
    </div>
  )
}
