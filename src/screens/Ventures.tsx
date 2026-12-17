import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, PHASES } from '../db'
import { kes, vibrate } from '../lib'
import { Check, Icon, Label } from '../ui/bits'

export default function Ventures() {
  const [tab, setTab] = useState<'kit' | 'clancy' | 'ideas'>('kit')
  return (
    <div style={{ padding: '20px 22px', maxWidth: 980 }}>
      <div className="tabs" role="tablist">
        {([['kit', 'RANGE Kit'], ['clancy', 'Clancy · later'], ['ideas', 'Ideas']] as const).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'kit' && <Kit />}
      {tab === 'clancy' && <Parked />}
      {tab === 'ideas' && <Ideas />}
    </div>
  )
}

function Kit() {
  const gates = useLiveQuery(() => db.gates.orderBy('order').toArray(), [])
  const tasks = useLiveQuery(() => db.ventureTasks.orderBy('order').toArray(), [])
  const kit = useLiveQuery(() => db.money.where('goalId').equals('kit').filter((m) => m.kind === 'saved').toArray().then((r) => r.reduce((a, b) => a + b.amount, 0)), [])
  const [phase, setPhase] = useState(0)
  const [nt, setNt] = useState('')
  const p = PHASES[phase]
  const done = tasks?.filter((t) => t.done).length ?? 0
  const bump = (id: string, d: number, v: number) => { vibrate(10); db.gates.update(id, { value: Math.max(0, v + d) }) }

  return (
    <div className="stack" style={{ gap: 22, marginTop: 18 }}>
      <div>
        <Label>Phase {p.n} of 5 · {p.name} · {p.year}</Label>
        <h1 className="serif" style={{ margin: '10px 0 0', fontSize: 34, lineHeight: 1.05, color: 'var(--sand)' }}>
          {phase === 0 ? <>Build demand. <em style={{ color: 'var(--ochre)' }}>Then buy gear.</em></> : <>{p.name}.</>}
        </h1>
        <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 14, lineHeight: 1.5 }}>{p.goal}</p>
        <div className="row" style={{ gap: 4, marginTop: 14 }} role="tablist" aria-label="Phases">
          {PHASES.map((ph, i) => (
            <button key={ph.n} role="tab" aria-selected={phase === i} onClick={() => setPhase(i)} className="stack" style={{ flex: 1, gap: 6, border: 0, background: 'transparent', padding: '4px 0', textAlign: 'left' }}>
              <span style={{ height: 6, display: 'block', background: i === 0 ? 'var(--fluoro)' : phase === i ? '#5A5D63' : '#2A2C30' }} />
              <span className="mono" style={{ fontSize: 9, letterSpacing: '.08em', color: phase === i ? 'var(--fluoro)' : 'var(--dim)' }}>{ph.short}</span>
            </button>
          ))}
        </div>
        <div className="card" style={{ marginTop: 12, fontSize: 13, color: '#C9CCD1', lineHeight: 1.45, border: '1px solid var(--line)', background: 'transparent' }}>
          <span className="label" style={{ display: 'block', marginBottom: 6 }}>Gate to move on</span>{p.gate}
        </div>
      </div>

      {phase === 0 && <>
        <section>
          <Label>Gate meters</Label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginTop: 8 }}>
            {gates?.map((g) => (
              <div key={g.id} className="card cut">
                <Label>{g.label}</Label>
                <div className="row" style={{ alignItems: 'baseline', gap: 6, marginTop: 6 }}><span className="dot" style={{ fontSize: 30, lineHeight: 1 }}>{g.value}</span><span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>/ {g.target}</span></div>
                <div className="mono" style={{ fontSize: 9, letterSpacing: '.08em', color: 'var(--muted)', marginTop: 6, textTransform: 'uppercase' }}>{g.note}</div>
                <div className="row" style={{ gap: 6, marginTop: 10 }}>
                  <button className="btn sm" style={{ flex: 1 }} aria-label={`Remove one from ${g.label}`} onClick={() => bump(g.id, -1, g.value)}><Icon name="minus" size={14} /></button>
                  <button className="btn sm light" style={{ flex: 1 }} aria-label={`Add one to ${g.label}`} onClick={() => bump(g.id, 1, g.value)}><Icon name="plus" size={14} color="#0B0B0C" /></button>
                </div>
              </div>
            ))}
            <div className="card cut">
              <Label>Kit fund</Label>
              <div className="row" style={{ alignItems: 'baseline', gap: 6, marginTop: 6 }}><span className="dot" style={{ fontSize: 30, lineHeight: 1 }}>{kes((kit ?? 0) / 1000)}K</span><span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>/ 215K</span></div>
              <div className="mono" style={{ fontSize: 9, letterSpacing: '.08em', color: 'var(--muted)', marginTop: 6 }}>BUY IN DEC 2027</div>
              <a href="#/money" className="btn sm" style={{ marginTop: 10, width: '100%', color: 'var(--bone)' }}>Log savings</a>
            </div>
          </div>
        </section>

        <section>
          <div className="between"><Label>Next 90 days</Label><Label>{done} / {tasks?.length ?? 0}</Label></div>
          <div className="stack">
            {tasks?.map((t) => (
              <button key={t.id} className="listrow" onClick={() => { vibrate(15); db.ventureTasks.update(t.id!, { done: !t.done }) }} aria-pressed={t.done}>
                <Check on={t.done} /><span style={{ fontSize: 14, opacity: t.done ? .45 : 1, textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span>
              </button>
            ))}
          </div>
          <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (nt.trim()) { db.ventureTasks.add({ title: nt.trim(), done: false, order: (tasks?.length ?? 0) + 1 }); setNt('') } }}>
            <input className="input" aria-label="New RANGE Kit task" placeholder="Add a RANGE Kit task" value={nt} onChange={(e) => setNt(e.target.value)} />
            <button className="btn light" aria-label="Add" style={{ width: 46, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
          </form>
          <p className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 12, letterSpacing: '.06em', lineHeight: 1.6 }}>REVIEW WEEKLY: BOOKINGS, CASH · MONTHLY: KPIS, SAVINGS, STOCK-OUTS · QUARTERLY: GATES, PRICING, BUYING LIST</p>
        </section>
      </>}
    </div>
  )
}

function Parked() {
  return (
    <div style={{ marginTop: 24, maxWidth: 560 }}>
      <Label>Clancy Productions · parked</Label>
      <h1 className="serif" style={{ margin: '10px 0 0', fontSize: 34, lineHeight: 1.05, color: 'var(--sand)' }}>Not yet. <em style={{ color: 'var(--ochre)' }}>On purpose.</em></h1>
      <p style={{ color: 'var(--muted)', fontSize: 14, lineHeight: 1.55 }}>Clancy stays parked until RANGE Kit passes its first gate, so your energy goes one way. Drop Clancy ideas in Capture as IDEA and they'll wait in the Notebook.</p>
    </div>
  )
}

function Ideas() {
  const ideas = useLiveQuery(() => db.captures.where('type').equals('IDEA').reverse().sortBy('createdAt'), [])
  return (
    <div style={{ marginTop: 18 }}>
      <Label>Ideas from Capture</Label>
      <div className="stack" style={{ marginTop: 6 }}>
        {ideas?.map((c) => <div key={c.id} className="listrow" style={{ display: 'block' }}><div style={{ fontSize: 14 }}>{c.text || 'Voice note'}</div><div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 4 }}>{new Date(c.createdAt).toLocaleDateString('en-KE')}</div></div>)}
        {!ideas?.length && <p style={{ color: 'var(--dim)', fontSize: 14 }}>No ideas yet. Hit + and pick IDEA.</p>}
      </div>
    </div>
  )
}
