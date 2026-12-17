import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, KIT_PATH, type MoneyKind } from '../db'
import { kes, monthName, monthShort, vibrate, ymd } from '../lib'
import { Icon, Seg } from '../ui/bits'
import { parseYmd } from '../life'
import { PageHero, Section, Stat } from '../ui/layout'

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
    <>
      <PageHero art="kit" outline="KES" kicker={<>Money · kit fund · first 2-light kit</>}
        title={<>{kes(kit)} <em style={{ color: 'var(--fluoro)', fontSize: '.55em' }}>of 215,000</em></>}
        sub="8,000 a month, 15,000 from May, plus 30% of commission. Buy in December 2027.">
        <div style={{ maxWidth: 620 }}><Seg pct={kit / 215000 * 100} h={12} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8, marginTop: 18, maxWidth: 520 }}>
          <button className="btn light" style={{ padding: 0 }} onClick={() => setForm('saved')}><Icon name="plus" size={16} color="#0B0B0C" />Saved</button>
          <button className="btn" style={{ background: 'rgba(11,11,12,.6)', padding: 0 }} onClick={() => setForm('earned')}><Icon name="plus" size={16} />Earned</button>
          <button className="btn" style={{ background: 'rgba(11,11,12,.6)', padding: 0 }} onClick={() => setForm('spent')}><Icon name="plus" size={16} />Spent</button>
        </div>
      </PageHero>
      <div className="page">
        {form && <div style={{ maxWidth: 620, marginBottom: 'var(--s5)' }}><LogForm kind={form} onDone={() => setForm(null)} goals={goals?.map((g) => ({ id: g.id, name: g.name })) ?? []} /></div>}
        <div className="grid-12">
          <Section className="c12" label={monthName(now)} title="This month">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 'var(--gap)' }}>
              <Stat label="Earned" value={kes(sum('earned'))} of="KES" />
              <Stat label="Spent" value={kes(sum('spent'))} of="KES" />
              <Stat label="Saved" value={kes(sum('saved'))} of="KES" hi />
            </div>
          </Section>

          <Section className="c7" label="KES thousands, 2027" title="Plan vs saved" action={<div className="row" style={{ gap: 14 }}><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: '#3A3D42', marginRight: 6 }} />Plan</span><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--fluoro)', marginRight: 6 }} />Saved</span></div>}>
            <div className="card">
              <div className="row" style={{ gap: 6, alignItems: 'flex-end' }} role="img" aria-label={`Kit fund plan for 2027, ending at 235,134 KES in December. Saved so far: ${kes(kit)} KES.`}>
                {KIT_PATH.map((v, i) => (
                  <div key={i} className="stack" style={{ flex: 1, alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11, color: i === curM ? 'var(--fluoro)' : 'var(--faint)' }}>{Math.round(v / 1000)}</span>
                    <div style={{ width: '100%', height: 140, display: 'flex', alignItems: 'flex-end', position: 'relative' }}>
                      <div style={{ width: '100%', height: Math.max(2, v / max * 140), background: i === curM ? '#5A5D63' : '#2E3034' }} />
                      {i <= curM && actual[i] > 0 && <div style={{ position: 'absolute', left: '22%', width: '56%', bottom: 0, height: Math.max(2, Math.min(140, actual[i] / max * 140)), background: 'var(--fluoro)' }} />}
                    </div>
                    <span className="mono" style={{ fontSize: 12, color: i === curM ? 'var(--fluoro)' : 'var(--dim)' }}>{monthShort(i)[0]}</span>
                  </div>
                ))}
              </div>
              {curM < 0 && <p className="small" style={{ margin: '14px 0 0' }}>The plan starts in January 2027 with KES 5,000.</p>}
            </div>
          </Section>

          <Section className="c5" label="Tap the amount to set a target" title="Goals">
            <div className="card rows">
              {goals?.map((g) => <GoalRow key={g.id} id={g.id} name={g.name} note={g.note} target={g.target} saved={saved(g.id)} />)}
            </div>
          </Section>

          <Section className="c7" label="Latest first" title="Recent">
            <div className="card rows">
              {(entries ?? []).slice(0, 12).map((m) => (
                <div key={m.id} className="row-item">
                  <span className="meta" style={{ width: 70, flexShrink: 0, color: m.kind === 'earned' ? 'var(--fluoro)' : m.kind === 'saved' ? 'var(--ochre)' : 'var(--orange)' }}>{m.kind}</span>
                  <div style={{ flex: 1, minWidth: 0 }}><div className="t">{m.note || 'No note'}</div><div className="s">{parseYmd(m.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</div></div>
                  <span className="mono" style={{ fontSize: 15 }}>{kes(m.amount)}</span>
                  <button className="iconbtn" aria-label="Delete entry" onClick={() => db.money.delete(m.id!)}><Icon name="x" size={16} /></button>
                </div>
              ))}
              {!entries?.length && <p className="empty">Nothing logged yet. Your first KES 8,000 goes in on payday.</p>}
            </div>
          </Section>

          <Section className="c5" label="Tap to move: next, done, later" title="Home board">
            <div className="card">
              <div className="chips">
                {board?.map((b) => (
                  <button key={b.id} onClick={() => cycle(b.id!, b.status)} className="chip" style={{ fontFamily: 'var(--display)', fontSize: 15, letterSpacing: 0, height: 44, border: b.status === 'done' ? 0 : '1px solid #34363B', background: b.status === 'done' ? 'var(--bone)' : 'transparent', color: b.status === 'done' ? '#0B0B0C' : b.status === 'later' ? 'var(--faint)' : 'var(--bone)', textDecoration: b.status === 'done' ? 'line-through' : 'none' }}>
                    {b.name}{b.status === 'later' && ' · later'}
                  </button>
                ))}
              </div>
            </div>
          </Section>
        </div>
      </div>
    </>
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
    <form onSubmit={submit} className="card cut stack" style={{ gap: 14 }}>
      <div className="between"><h2 className="h-section" style={{ textTransform: 'capitalize' }}>Log {kind}</h2><button type="button" onClick={onDone} aria-label="Cancel" className="iconbtn"><Icon name="x" size={18} /></button></div>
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
    <div style={{ padding: '14px 0' }}>
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}><div style={{ fontSize: 16 }}>{name}</div><div className="small" style={{ marginTop: 2 }}>{note}</div></div>
        {edit ? (
          <form onSubmit={(e) => { e.preventDefault(); db.goals.update(id, { target: Number(v.replace(/[, ]/g, '')) || null }); setEdit(false) }} className="row" style={{ gap: 6 }}>
            <input className="input" aria-label={`Target for ${name}`} inputMode="numeric" autoFocus value={v} onChange={(e) => setV(e.target.value)} style={{ width: 110, padding: '8px 10px' }} />
            <button className="btn sm light">Set</button>
          </form>
        ) : (
          <button onClick={() => setEdit(true)} className="mono" style={{ fontSize: 13, border: 0, background: 'transparent', color: target ? 'var(--muted)' : 'var(--fluoro)', textAlign: 'right', minHeight: 40, flexShrink: 0 }}>
            {kes(saved)}{target ? ` / ${kes(target)}` : ' · SET TARGET'}
          </button>
        )}
      </div>
      {!!target && <div style={{ marginTop: 10 }}><Seg pct={saved / target * 100} h={6} /></div>}
    </div>
  )
}
