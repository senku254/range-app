import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, PHASES } from '../db'
import { kes, vibrate } from '../lib'
import { Seg } from '../ui/bits'
import { Check, Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, PageTabs, Section } from '../ui/layout'

type T = 'kit' | 'clancy' | 'ideas'
const TABS = [['kit', 'RANGE Kit'], ['clancy', 'Clancy · later'], ['ideas', 'Ideas']] as const

export default function Ventures() {
  const [tab, setTab] = useState<T>('kit')
  const [phase, setPhase] = useState(0)
  const p = PHASES[phase]
  return (
    <>
      <PageHero art="ventures" outline="RANGE KIT" kicker={<>Ventures · phase {p.n} of 5 · {p.name} · {p.year}</>}
        title={phase === 0 ? <>Build demand. <em style={{ color: 'var(--ochre)' }}>Then buy gear.</em></> : <>{p.name}.</>} sub={p.goal} />
      <PageTabs tabs={TABS} value={tab} onChange={setTab} label="Ventures" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        {tab === 'kit' && <Kit phase={phase} setPhase={setPhase} />}
        {tab === 'clancy' && <Parked />}
        {tab === 'ideas' && <Ideas />}
      </div>
    </>
  )
}

function Kit({ phase, setPhase }: { phase: number; setPhase: (n: number) => void }) {
  const gates = useLiveQuery(() => db.gates.orderBy('order').toArray(), [])
  const tasks = useLiveQuery(() => db.ventureTasks.orderBy('order').toArray(), [])
  const kit = useLiveQuery(() => db.money.where('goalId').equals('kit').filter((m) => m.kind === 'saved').toArray().then((r) => r.reduce((a, b) => a + b.amount, 0)), [])
  const [nt, setNt] = useState('')
  const p = PHASES[phase]
  const done = tasks?.filter((t) => t.done).length ?? 0
  const next = tasks?.find((t) => !t.done)
  const bump = (id: string, d: number, v: number) => { vibrate(10); db.gates.update(id, { value: Math.max(0, v + d) }) }

  return (
    <div className="grid-12">
      <Section className="c12" label="Five phases, 2027 to 2031" title="The road">
        <div className="card">
          <div className="row" style={{ gap: 6 }} role="tablist" aria-label="Phases">
            {PHASES.map((ph, i) => (
              <button key={ph.n} role="tab" aria-selected={phase === i} onClick={() => setPhase(i)} className="stack" style={{ flex: 1, gap: 8, border: 0, background: 'transparent', padding: '6px 0', textAlign: 'left', minWidth: 0 }}>
                <span style={{ height: 8, display: 'block', background: i === 0 ? 'var(--fluoro)' : phase === i ? '#6A6D73' : '#2A2C30' }} />
                <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: phase === i ? 'var(--fluoro)' : 'var(--muted)' }}>’{ph.short.split(' ')[0]}</span>
                <span className="mono" style={{ fontSize: 11, letterSpacing: '.06em', color: 'var(--dim)', marginTop: -4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ph.short.split(' ')[1]}</span>
              </button>
            ))}
          </div>
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--line2)' }}>
            <div className="label" style={{ color: 'var(--ochre)' }}>Gate to move on</div>
            <p className="body" style={{ marginTop: 8 }}>{p.gate}</p>
          </div>
        </div>
      </Section>

      {phase === 0 && <>
        <Section className="c12" label="Phase 1 gate" title="Gate meters">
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
            <Tilt className="card cut" max={5} style={{ background: 'linear-gradient(180deg,#1D1F12,#141509)' }}>
              <div className="label" style={{ color: 'var(--fluoro)' }}>Kit fund</div>
              <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 10 }}><span className="dot" style={{ fontSize: 44, lineHeight: .9 }}>{kes((kit ?? 0) / 1000)}K</span><span style={{ fontSize: 16, color: 'var(--dim)' }}>of 215K</span></div>
              <div style={{ marginTop: 12 }}><Seg pct={(kit ?? 0) / 215000 * 100} h={6} /></div>
              <div className="small" style={{ marginTop: 10 }}>Buy in December 2027</div>
              <a href="#/money" className="btn sm" style={{ marginTop: 14, width: '100%', color: 'var(--bone)' }}>Log savings</a>
            </Tilt>
          </div>
        </Section>

        <Section className="c8" label={`${done} of ${tasks?.length ?? 0} done`} title="Next 90 days">
          <div className="card">
            {next && <div className="row" style={{ gap: 10, padding: '4px 0 14px', borderBottom: '1px solid var(--line2)' }}><span className="pill next">Next up</span><span style={{ fontSize: 16, fontWeight: 600 }}>{next.title}</span></div>}
            <div className="rows">
              {tasks?.map((t) => (
                <button key={t.id} className="listrow" style={{ borderBottom: 0 }} onClick={() => { vibrate(15); db.ventureTasks.update(t.id!, { done: !t.done, doneAt: t.done ? undefined : Date.now() }) }} aria-pressed={t.done}>
                  <Check on={t.done} /><span style={{ opacity: t.done ? .45 : 1, textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span>
                </button>
              ))}
            </div>
            <form className="row" style={{ gap: 8, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); if (nt.trim()) { db.ventureTasks.add({ title: nt.trim(), done: false, order: (tasks?.length ?? 0) + 1 }); setNt('') } }}>
              <input className="input" aria-label="New RANGE Kit task" placeholder="Add a RANGE Kit task" value={nt} onChange={(e) => setNt(e.target.value)} />
              <button className="btn light" aria-label="Add" style={{ width: 52, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
            </form>
          </div>
        </Section>
        <Section className="c4" label="From the plan" title="Review rhythm">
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

function Parked() {
  return (
    <div className="card cut" style={{ maxWidth: 640 }}>
      <div className="label">Clancy Productions · parked</div>
      <h2 className="serif" style={{ margin: '12px 0 0', fontSize: 40, lineHeight: 1.05, color: 'var(--sand)' }}>Not yet. <em style={{ color: 'var(--ochre)' }}>On purpose.</em></h2>
      <p className="body" style={{ marginTop: 12 }}>Clancy stays parked until RANGE Kit passes its first gate, so your energy goes one way. Drop Clancy ideas in Capture as IDEA and they'll wait in the Notebook.</p>
    </div>
  )
}

function Ideas() {
  const ideas = useLiveQuery(() => db.captures.where('type').equals('IDEA').reverse().sortBy('createdAt'), [])
  return (
    <Section label="From Capture" title="Ideas" action={<a href="#/ideas" className="btn sm light">Idea boards<Icon name="arrow" size={16} color="#0B0B0C" /></a>}>
      <div className="card rows" style={{ maxWidth: 760 }}>
        {ideas?.map((c) => <div key={c.id} className="row-item"><div><div className="t">{c.text || 'Voice note'}</div><div className="s">{new Date(c.createdAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}</div></div></div>)}
        {!ideas?.length && <p className="empty">No ideas yet. Tap + and pick IDEA, and they land here.</p>}
      </div>
    </Section>
  )
}
