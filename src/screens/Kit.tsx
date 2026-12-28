import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, PHASES } from '../db'
import { kes, vibrate } from '../lib'
import { Check, Icon, Seg } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, PageTabs, Section } from '../ui/layout'
import { LineHead } from '../ui/day'

type T = 'steps' | 'plan' | 'bookings'
const TABS = [['steps', 'Next steps'], ['plan', 'The plan'], ['bookings', 'Bookings']] as const
const SUB: Record<T, string> = {
  steps: 'The next 90 days, in order.',
  plan: 'Build demand, then buy gear. Five phases, and what has to be true before each one.',
  bookings: 'Who has what, and when it comes back.',
}

export default function Kit({ sub }: { sub?: string }) {
  const [tab, setTab] = useState<T>(TABS.some(([k]) => k === sub) ? sub as T : 'steps')
  const on = useLiveQuery(() => getKitOn(), [])
  if (on === undefined) return null
  if (!on) return <PageHero art="ventures" title="RANGE Kit is on hold" sub="Everything in it is kept. Bring it back from Settings whenever you’re ready."><a className="btn" href="#/settings">Open Settings</a></PageHero>
  return (
    <>
      <PageHero art="ventures" title="RANGE Kit" sub={SUB[tab]} />
      <PageTabs tabs={TABS} value={tab} onChange={setTab} label="RANGE Kit" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        {tab === 'steps' && <Steps />}
        {tab === 'plan' && <Plan />}
        {tab === 'bookings' && <Bookings />}
      </div>
    </>
  )
}

function Steps() {
  const tasks = useLiveQuery(() => db.ventureTasks.orderBy('order').toArray(), [])
  const [nt, setNt] = useState('')
  const done = tasks?.filter((t) => t.done).length ?? 0
  const sorted = [...(tasks ?? [])].sort((a, b) => Number(a.done) - Number(b.done) || a.order - b.order)
  return (
    <div style={{ maxWidth: 760 }}>
      <LineHead title="Next 90 days" note={`${done} of ${tasks?.length ?? 0} done`} />
      <div className="items">
        {sorted.map((t) => (
          <button key={t.id} className={`item${t.done ? ' is-done' : ''}`} aria-pressed={t.done} onClick={() => { vibrate(15); db.ventureTasks.update(t.id!, { done: !t.done, doneAt: t.done ? undefined : Date.now() }) }}>
            <Check on={t.done} /><span className="t">{t.title}</span>
          </button>
        ))}
      </div>
      <form className="row" style={{ gap: 8, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); if (nt.trim()) { db.ventureTasks.add({ title: nt.trim(), done: false, order: Math.max(0, ...(tasks ?? []).map((t) => t.order)) + 1 }); setNt('') } }}>
        <input className="input" aria-label="New RANGE Kit step" placeholder="Add a step" value={nt} onChange={(e) => setNt(e.target.value)} />
        <button className="btn light" disabled={!nt.trim()}>Add</button>
      </form>
    </div>
  )
}

/** A placeholder: it shows where bookings will live and keeps nothing yet. */
function Bookings() {
  return (
    <div style={{ maxWidth: 640 }}>
      <div className="panel" style={{ padding: 20 }}>
        <h2 className="h-section">Bookings are coming later</h2>
        <p className="body" style={{ marginTop: 8 }}>This is where each rental will sit: the renter, the gear, the dates, the money, and a reminder on the day it’s due back. Nothing is saved here yet.</p>
        <p className="body" style={{ marginTop: 12 }}>Until then, count brokered days under The plan and put a return on your list with +, like “collect the lights from the renter on Friday”.</p>
      </div>
    </div>
  )
}

function Plan() {
  const [phase, setPhase] = useState(0)
  const gates = useLiveQuery(() => db.gates.orderBy('order').toArray(), [])
  const kit = useLiveQuery(() => db.money.where('goalId').equals('kit').filter((m) => m.kind === 'saved').toArray().then((r) => r.reduce((a, b) => a + b.amount, 0)), [])
  const p = PHASES[phase]
  const bump = (id: string, d: number, v: number) => { vibrate(10); db.gates.update(id, { value: Math.max(0, v + d) }) }

  return (
    <div className="grid-12">
      <Section className="c12" label={`Phase ${p.n} of 5`} title={`${p.name}, ${p.year}`}>
        <div className="card">
          <div className="row" style={{ gap: 6 }} role="tablist" aria-label="Phases">
            {PHASES.map((ph, i) => (
              <button key={ph.n} role="tab" aria-selected={phase === i} onClick={() => setPhase(i)} className="stack" style={{ flex: 1, gap: 8, border: 0, background: 'transparent', padding: '6px 0', minHeight: 44, textAlign: 'left', minWidth: 0 }}>
                <span style={{ height: 8, display: 'block', background: phase === i ? 'var(--bone)' : i === 0 ? '#6B7079' : '#2A2C30' }} />
                <span className="num" style={{ fontSize: 15, fontWeight: phase === i ? 700 : 500, color: phase === i ? 'var(--bone)' : 'var(--dim)' }}>{ph.year}</span>
              </button>
            ))}
          </div>
          <p className="body" style={{ marginTop: 16, color: 'var(--bone)' }}>{p.goal}</p>
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--line2)' }}>
            <div className="label">Before the next phase</div>
            <p className="body" style={{ marginTop: 8 }}>{p.gate}</p>
          </div>
        </div>
      </Section>

      {phase === 0 && <>
        <Section className="c12" label="Phase 1" title="Where the gates stand">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 'var(--gap)' }}>
            {gates?.map((g) => (
              <Tilt key={g.id} className="card cut" max={5}>
                <div className="label">{g.label}</div>
                <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 10 }}><span className="dot" style={{ fontSize: 44, lineHeight: .9 }}>{g.value}</span><span style={{ fontSize: 16, color: 'var(--dim)' }}>of {g.target}</span></div>
                <div style={{ marginTop: 12 }}><Seg pct={g.target ? g.value / g.target * 100 : 0} h={6} /></div>
                <div className="small" style={{ marginTop: 10 }}>{g.note}</div>
                <div className="row" style={{ gap: 8, marginTop: 14 }}>
                  <button className="btn sm" style={{ flex: 1 }} aria-label={`Remove one from ${g.label}`} onClick={() => bump(g.id, -1, g.value)}><Icon name="minus" size={16} /></button>
                  <button className="btn sm light" style={{ flex: 1 }} aria-label={`Add one to ${g.label}`} onClick={() => bump(g.id, 1, g.value)}><Icon name="plus" size={16} color="#0B0B0C" /></button>
                </div>
              </Tilt>
            ))}
            <Tilt className="card cut" max={5}>
              <div className="label">Kit fund</div>
              <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 10 }}><span className="dot" style={{ fontSize: 44, lineHeight: .9 }}>{kes((kit ?? 0) / 1000)}K</span><span style={{ fontSize: 16, color: 'var(--dim)' }}>of 215K</span></div>
              <div style={{ marginTop: 12 }}><Seg pct={(kit ?? 0) / 215000 * 100} h={6} /></div>
              <div className="small" style={{ marginTop: 10 }}>Buy in December 2027</div>
              <a href="#/money/pots" className="btn sm" style={{ marginTop: 14, width: '100%' }}>Log savings</a>
            </Tilt>
          </div>
        </Section>

        <Section className="c12" title="Review rhythm">
          <div className="card rows">
            {[['Weekly', 'Bookings and cash'], ['Monthly', 'KPIs, savings, stock-outs'], ['Quarterly', 'Gates, pricing, buying list']].map(([a, b]) => (
              <a key={a} href="#/review" className="row-item" style={{ color: 'inherit' }}><div style={{ flex: 1 }}><div className="t">{a}</div><div className="s">{b}</div></div><Icon name="arrow" size={16} color="var(--dim)" /></a>
            ))}
          </div>
        </Section>
      </>}
    </div>
  )
}
