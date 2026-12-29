import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { transcribe, aiErrorText } from '../ai'
import { openAssistant } from '../assistant'
import { clashes } from '../clash'
import { tickItem } from '../day'
import { dueText } from '../life'
import { refreshCalendar } from '../online'
import { db, getKitOn, type Capture, type Job } from '../db'
import { kes, vibrate, ymd } from '../lib'
import { getIncomeTo, routeIncome } from '../money'
import { Check, Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, PageTabs } from '../ui/layout'
import { toast } from '../ui/toast'
import { SkillLibrary, SuggestList, useSuggest } from './Skills'

const STAGES = ['Brief', 'Refs', 'Draft', 'Revisions', 'Delivered']
type T = 'jobs' | 'skills' | 'inbox' | 'notes'
const sentence = (t: string) => t.startsWith('RANGE') ? t.replace('KIT', 'Kit') : (t[0] + t.slice(1).toLowerCase()).replace(/\b(cst|lut)\b/, (x) => x.toUpperCase()).replace(' · ', ', ')
const L = ({ children, color }: { children: React.ReactNode; color?: string }) => <div className="label" style={{ color }}>{children}</div>
const TABS: readonly (readonly [T, string])[] = [['jobs', 'Jobs'], ['skills', 'Skills'], ['inbox', 'Inbox'], ['notes', 'Kit notes']]
const SUB: Record<T, string> = {
  jobs: 'Client edits, posters and RANGE work, from brief to delivered.',
  skills: 'Tutorials and references you saved, matched back to your shoots, edits, posters and court.',
  inbox: 'Things you captured that RANGE couldn’t place. Sort them when you have a minute. Older notebook pages are under All.',
  notes: 'Resolve colour transforms, camera notes and the prompts you reuse, ready to copy.',
}

export default function Studio({ sub }: { sub?: string }) {
  const [tab, setTab] = useState<T>(sub === 'presets' || sub === 'prompts' ? 'notes' : sub === 'notebook' ? 'inbox' : TABS.some(([k]) => k === sub) ? sub as T : 'jobs')
  const active = useLiveQuery(() => db.jobs.filter((j) => j.stage < 4).count(), [])
  return (
    <div className="cinema" style={{ minHeight: '100dvh', background: 'var(--umber)', color: 'var(--sand)' }}>
      <PageHero art="studio" title="Studio" sub={tab === 'jobs' && active ? `${active} active job${active === 1 ? '' : 's'}, from brief to delivered.` : SUB[tab]} />
      <PageTabs tabs={TABS} value={tab} onChange={setTab} label="Studio" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        {tab === 'jobs' && <Jobs />}
        {tab === 'skills' && <SkillLibrary />}
        {tab === 'inbox' && <Inbox />}
        {tab === 'notes' && <Presets kinds={['CST', 'CHEAT', 'PROMPT']} />}
      </div>
    </div>
  )
}

/** Delivered jobs remember when, so they show as done on Today and can go back a stage. */
const setStage = (j: Job, stage: number) => db.jobs.update(j.id!, stage >= 4 ? { stage, prevStage: j.stage < 4 ? j.stage : j.prevStage, doneAt: Date.now() } : { stage, prevStage: undefined, doneAt: undefined })

function Jobs() {
  const jobs = useLiveQuery(() => db.jobs.orderBy('createdAt').reverse().toArray(), [])
  const clash = useLiveQuery(() => clashes(), [])
  useEffect(() => { void refreshCalendar() }, [])
  const [adding, setAdding] = useState(false)
  const active = (jobs ?? []).filter((j) => j.stage < 4)
  const delivered = (jobs ?? []).filter((j) => j.stage >= 4)
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,340px),1fr))', gap: 'var(--gap)' }}>
      {active.map((j) => (
        <Tilt key={j.id} className="card cut" max={4}>
          <div className="between"><L>{sentence(j.client)} {j.kind.toLowerCase()}, {j.code}</L><L color={j.due ? 'var(--orange)' : undefined}>{j.due ? `Due ${new Date(j.due + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'No date'}</L></div>
          <div className="serif" style={{ fontSize: 30, lineHeight: 1.1, color: 'var(--sand2)', marginTop: 10 }}>{j.title}</div>
          {clash?.filter((c) => c.kind === 'job' && c.id === j.id).map((c) => <p key={c.id} className="clash"><Icon name="warn" size={18} color="var(--orange)" /><span>{c.text}</span></p>)}
          <div className="row" style={{ gap: 4, marginTop: 4 }}>
            {STAGES.map((s, i) => (
              <button key={s} aria-label={`Set stage ${s}`} onClick={() => { vibrate(15); setStage(j, i) }} style={{ flex: 1, height: 44, border: 0, padding: 0, background: 'transparent', display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '100%', height: 5, background: i <= j.stage ? (j.client.includes('CLIENT') ? 'var(--orange)' : 'var(--ochre)') : 'var(--umberLine)' }} />
              </button>
            ))}
          </div>
          <div className="between" style={{ marginTop: -4 }}><span style={{ fontSize: 15, color: 'var(--muted)' }}>{STAGES[j.stage]}</span>
            <button onClick={() => { vibrate(20); setStage(j, Math.min(4, j.stage + 1)) }} className="textbtn">{j.stage === 3 ? 'Delivered' : `To ${STAGES[j.stage + 1].toLowerCase()}`} <Icon name="arrow" size={14} /></button></div>
          <JobSteps j={j} twin={active.some((o) => o.id !== j.id && o.title.trim().toLowerCase() === j.title.trim().toLowerCase())} />
          {j.stage >= 1 && <JobTips title={j.title} kind={j.kind} stage={j.stage} />}
          <JobFee j={j} />
        </Tilt>
      ))}
      </div>
      {!active.length && <p className="empty">No active jobs. Add a client edit or a poster gig.</p>}
      {adding ? <JobForm onDone={() => setAdding(false)} count={jobs?.length ?? 0} /> :
        <button className="btn ochre" style={{ marginTop: 16 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />New job</button>}
      {!!delivered.length && <div style={{ marginTop: 32, maxWidth: 760 }}><h2 className="h-section" style={{ marginBottom: 8 }}>Delivered</h2><div className="rows">{delivered.slice(0, 8).map((j) => <div key={j.id} className="row-item"><span className="t" style={{ flex: 1, color: 'var(--muted)' }}>{j.title}</span><JobFee j={j} inline /><button onClick={() => db.jobs.delete(j.id!)} aria-label="Remove" className="iconbtn"><Icon name="x" size={16} /></button></div>)}</div></div>}
    </div>
  )
}

/**
 * The fee on a job, and Paid: logs it as design-gig income and, by your rule, moves all of it to your current goal (or the kit fund, while RANGE Kit is on).
 * RANGE's own jobs aren't gigs, so they log as Other and stay put.
 */
function JobFee({ j, inline }: { j: Job; inline?: boolean }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(String(j.fee ?? ''))
  const paid = async () => {
    if (!j.fee) return setEdit(true)
    const fee = j.fee
    const gig = !j.client.startsWith('RANGE')
    const createdAt = Date.now(); const date = ymd()
    const moves = gig ? routeIncome('gig', fee, await getIncomeTo()) : []
    // One transaction that checks paidAt first, so a double tap can't log the fee twice.
    const logged = await db.transaction('rw', db.jobs, db.money, async () => {
      if ((await db.jobs.get(j.id!))?.paidAt) return false
      await db.jobs.update(j.id!, { paidAt: createdAt })
      await db.money.add({ kind: 'earned', amount: fee, note: `${j.code} ${j.title}`, source: gig ? 'gig' : 'other', date, createdAt })
      for (const m of moves) await db.money.add({ kind: 'saved', amount: m.amount, goalId: m.goalId, note: `${j.title}: ${m.why}`, date, createdAt })
      return true
    })
    if (logged) vibrate([30, 40, 30])
  }
  if (edit) return (
    <form className="row" style={{ gap: 6, marginTop: inline ? 0 : 12 }} onSubmit={async (e) => { e.preventDefault(); await db.jobs.update(j.id!, { fee: Number(v.replace(/[, ]/g, '')) || undefined }); setEdit(false) }}>
      <input className="input" aria-label={`Fee for ${j.title}`} inputMode="numeric" autoFocus placeholder="KES" value={v} onChange={(e) => setV(e.target.value)} style={{ width: 110, padding: '8px 10px' }} /><button className="btn sm ochre">Set</button>
    </form>
  )
  if (j.paidAt) return <span className="small" style={{ marginTop: inline ? 0 : 12, display: 'block', color: 'var(--ochre)' }}>Paid, KES {kes(j.fee ?? 0)}</span>
  return (
    <div className="row" style={{ gap: 12, marginTop: inline ? 0 : 12 }}>
      <button className="textbtn quiet" onClick={() => setEdit(true)}>{j.fee ? `KES ${kes(j.fee)}` : 'Add fee'}</button>
      {(j.stage >= 4 || inline) && <button className="textbtn" onClick={paid}>Paid</button>}
    </div>
  )
}

/** The steps a job was broken into, next one first, or a way to break it up. They're ordinary tasks, so they also show on Today. */
/** `twin` = another open job has the same title, so the question says which one is meant. */
function JobSteps({ j, twin }: { j: Job; twin: boolean }) {
  const steps = useLiveQuery(() => db.tasks.filter((t) => t.jobId === j.id).toArray(), [j.id])
  if (!steps) return null
  if (!steps.length) return <button className="textbtn" style={{ marginTop: 4 }} onClick={() => openAssistant(`Break “${j.title}”${twin ? ` (${j.due ? `the one due ${j.due}` : 'the one with no date'})` : ''} into steps`)}>Break it into steps</button>
  const open = steps.filter((t) => !t.done).sort((a, b) => a.date.localeCompare(b.date) || a.id! - b.id!)
  return (
    <div style={{ marginTop: 8 }}>
      <div className="between"><span className="label">{open.length ? 'Next steps' : 'Every step is done'}</span><span className="small">{steps.length - open.length} of {steps.length} done</span></div>
      <div className="items">
        {open.slice(0, 3).map((t) => (
          <button key={t.id} className="item" aria-pressed="false" onClick={async () => { vibrate(15); await tickItem({ kind: 'task', id: t.id! }, true); toast('Done', () => tickItem({ kind: 'task', id: t.id! }, false)) }}>
            <Check on={false} /><span className="t">{t.title}</span><span className={`n${t.date < ymd() ? ' hot' : ''}`}>{dueText(t.date)}</span>
          </button>
        ))}
      </div>
      {open.length > 3 && <a href="#/tasks" className="textbtn quiet">{open.length - 3} more in Tasks</a>}
    </div>
  )
}

/** From the skill library: what might help on this job right now. */
function JobTips({ title, kind, stage }: { title: string; kind: string; stage: number }) {
  const design = kind === 'POSTER' || kind === 'DESIGN'
  const skills = design ? ['design'] : stage === 1 ? ['cine', 'video', 'film'] : ['edit', 'resolve']
  const items = useSuggest({ skills, text: `${title} ${kind}`, why: `for ${title}` }, 2)
  if (!items?.length) return null
  return <div style={{ marginTop: 12 }}><div className="label">From your saves</div><SuggestList items={items} light /></div>
}

function JobForm({ onDone, count }: { onDone: () => void; count: number }) {
  const [title, setTitle] = useState(''); const [client, setClient] = useState('CLIENT'); const [kind, setKind] = useState('POSTER'); const [due, setDue] = useState(''); const [fee, setFee] = useState('')
  const inp = {}
  const kitOn = useLiveQuery(() => getKitOn(), [])
  return (
    <form className="card cut stack" style={{ gap: 14, marginTop: 16, maxWidth: 620 }}
      onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; db.jobs.add({ code: `J-${String(count + 1).padStart(3, '0')}`, title: title.trim(), client, kind, stage: 0, due, notes: '', fee: Number(fee.replace(/[, ]/g, '')) || undefined, createdAt: Date.now() }); onDone() }}>
      <label className="stack" style={{ gap: 6 }}><L>Title</L><input className="input" style={inp} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Match poster, client draft" /></label>
      <div className="row" style={{ gap: 8 }}>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>For</L><select className="input" style={inp} value={client} onChange={(e) => setClient(e.target.value)}><option value="CLIENT">Client</option><option value="PERSONAL">Personal</option>{kitOn && <option value="RANGE KIT">RANGE Kit</option>}<option>RANGE</option></select></label>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>Kind</L><select className="input" style={inp} value={kind} onChange={(e) => setKind(e.target.value)}><option value="POSTER">Poster</option><option value="EDIT">Edit</option><option value="FILM">Film</option><option value="DESIGN">Design</option><option value="CONTENT">Content</option></select></label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>Due</L><input className="input" style={inp} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>Fee, KES</L><input className="input" style={inp} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={kitOn ? 'Paid to the kit fund' : 'Goes to your goal'} /></label>
      </div>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn ochre" style={{ flex: 2 }}>Add job</button></div>
    </form>
  )
}

function Inbox() {
  const caps = useLiveQuery(() => db.captures.orderBy('createdAt').reverse().toArray(), [])
  const [show, setShow] = useState<'sort' | 'all'>('sort')
  // Ideas wait in Ideas, so the inbox only holds what has no home yet.
  const list = (caps ?? []).filter((c) => show === 'all' || (!c.filed && c.type !== 'IDEA'))
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="chips">
        {([['sort', 'To sort'], ['all', 'All']] as const).map(([k, l]) => <button key={k} aria-pressed={show === k} className={`chip${show === k ? ' on' : ''}`} onClick={() => setShow(k)}>{l}</button>)}
      </div>
      <div className="rows" style={{ marginTop: 8 }}>{list.map((c) => <CaptureRow key={c.id} c={c} />)}</div>
      {!list.length && <p className="empty" style={{ marginTop: 12 }}>{show === 'sort' ? 'All sorted. Anything RANGE can’t place lands here.' : 'Nothing captured yet.'}</p>}
    </div>
  )
}

function CaptureRow({ c }: { c: Capture }) {
  const [url, setUrl] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const toText = async () => {
    if (!c.audio) return
    setBusy(true); setErr('')
    try { const t = await transcribe(c.audio); if (t) await db.captures.update(c.id!, { text: c.text ? `${c.text}\n${t}` : t }); else setErr('Nothing clear was heard in this note.') }
    catch (e) { setErr(aiErrorText(e)) }
    finally { setBusy(false) }
  }
  useEffect(() => { if (!c.audio) return; const u = URL.createObjectURL(c.audio); setUrl(u); return () => URL.revokeObjectURL(u) }, [c.audio])
  const file = async (filed: boolean, filedTo?: string) => { await db.captures.update(c.id!, { filed, filedTo }) }
  const toTask = async () => {
    const id = await db.tasks.add({ title: c.text || 'Voice note', tag: 'TASK', date: ymd(), done: false, createdAt: Date.now() })
    await file(true, 'Tasks'); toast('Added to today', async () => { await db.tasks.delete(id); await file(false) })
  }
  const sort = () => dispatchEvent(new CustomEvent('range:sort', { detail: { id: c.id, text: c.text } }))
  const remove = async () => { await db.captures.delete(c.id!); toast('Deleted', () => db.captures.put(c)) }
  return (
    <div style={{ padding: '16px 0' }}>
      <div className="small">{new Date(c.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{c.filed && c.filedTo ? `, went to ${c.filedTo === 'Slate' ? 'Tasks' : c.filedTo}` : ''}</div>
      {c.text && <div style={{ fontSize: 17, lineHeight: 1.5, color: 'var(--sand2)', marginTop: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.text}</div>}
      {url && <audio controls src={url} style={{ width: '100%', marginTop: 10, height: 44 }} />}
      <div className="row" style={{ gap: 20, marginTop: 4, flexWrap: 'wrap', rowGap: 0 }}>
        {!c.filed && c.text && <button onClick={sort} className="textbtn">Sort</button>}
        {!c.filed && <button onClick={toTask} className="textbtn">Do today</button>}
        {!c.filed && <button onClick={async () => { await file(true, 'Notes'); toast('Kept as a note', () => file(false)) }} className="textbtn">Keep as a note</button>}
        {c.audio && !c.text && <button onClick={toText} disabled={busy} className="textbtn">{busy ? 'Writing it down…' : 'To text'}</button>}
        <button onClick={remove} className="textbtn quiet">Delete</button>
      </div>
      {err && <div style={{ fontSize: 14, color: 'var(--orange)', marginTop: 4 }}>{err}</div>}
    </div>
  )
}

function Presets({ kinds }: { kinds: string[] }) {
  const items = useLiveQuery(() => db.presets.filter((p) => kinds.includes(p.kind)).toArray(), [kinds.join()])
  const [copied, setCopied] = useState<number>()
  const [adding, setAdding] = useState(false)
  const [t, setT] = useState(''); const [b, setB] = useState('')
  const [k, setK] = useState<'CST' | 'PROMPT'>('CST')
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,320px),1fr))', gap: 'var(--gap)' }}>
      {items?.map((p) => (
        <Tilt key={p.id} className="card cut" max={3} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <L>{p.source.length > 3 ? sentence(p.source) : p.source}</L>
          <div style={{ fontSize: 19, fontWeight: 650, color: 'var(--sand2)', lineHeight: 1.3 }}>{p.title}</div>
          <pre className="mono" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, color: 'var(--muted)', whiteSpace: 'pre-wrap' }}>{p.body}</pre>
          <div className="row" style={{ gap: 18, marginTop: 'auto' }}>
            <button onClick={async () => { await navigator.clipboard?.writeText(p.body); setCopied(p.id); vibrate(15); setTimeout(() => setCopied(undefined), 1500) }} className="textbtn"><Icon name="copy" size={14} sw={2} />{copied === p.id ? 'Copied' : 'Copy'}</button>
            <button onClick={() => db.presets.delete(p.id!)} className="textbtn quiet">Delete</button>
          </div>
        </Tilt>
      ))}
      {adding ? (
        <form className="card cut stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); if (!t.trim()) return; db.presets.add({ kind: k, title: t.trim(), body: b, source: k === 'PROMPT' ? 'PROMPT' : 'PRESET' }); setT(''); setB(''); setAdding(false) }}>
          <div className="chips">{(['CST', 'PROMPT'] as const).map((x) => <button type="button" key={x} className={`chip${k === x ? ' on' : ''}`} onClick={() => setK(x)}>{x === 'CST' ? 'Preset' : 'Prompt'}</button>)}</div>
          <input className="input" aria-label="Title" placeholder="Title" value={t} onChange={(e) => setT(e.target.value)} />
          <textarea className="input" aria-label="Body" rows={5} placeholder={k === 'PROMPT' ? 'Prompt text' : 'Settings, node notes'} value={b} onChange={(e) => setB(e.target.value)} style={{ fontFamily: 'var(--mono)', fontSize: 14 }} />
          <button className="btn ochre">Save</button>
        </form>
      ) : <button className="btn" style={{ minHeight: 120, borderStyle: 'dashed' }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add a preset or prompt</button>}
    </div>
  )
}
