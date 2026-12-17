import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { transcribe, aiErrorText } from '../ai'
import { db, type Capture } from '../db'
import { vibrate } from '../lib'
import { Icon } from '../ui/bits'

const STAGES = ['Brief', 'Refs', 'Draft', 'Revisions', 'Delivered']
type T = 'jobs' | 'notebook' | 'presets' | 'prompts'
const L = ({ children, color = '#8C806C' }: { children: React.ReactNode; color?: string }) => <div className="label" style={{ color }}>{children}</div>

export default function Studio() {
  const [tab, setTab] = useState<T>('jobs')
  return (
    <div className="cinema" style={{ minHeight: 'calc(100dvh - 70px)', background: 'radial-gradient(120% 40% at 80% 0%,rgba(184,135,90,.14),rgba(14,12,10,0) 60%), var(--umber)', color: 'var(--sand)' }}>
      <div style={{ padding: '20px 22px', maxWidth: 980 }}>
        <div className="row" style={{ gap: 8 }}><span className="rec" style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--red)', display: 'block' }} /><L color="var(--umberDim)">Studio</L></div>
        <h1 className="serif" style={{ margin: '10px 0 0', fontSize: 44, lineHeight: 1, color: 'var(--sand2)' }}>The <em style={{ color: 'var(--ochre)' }}>{tab === 'jobs' ? 'jobs.' : tab === 'notebook' ? 'notebook.' : tab === 'presets' ? 'presets.' : 'prompts.'}</em></h1>
        <div className="tabs" role="tablist" style={{ marginTop: 14, borderColor: 'var(--umberLine)' }}>
          {(['jobs', 'notebook', 'presets', 'prompts'] as T[]).map((k) => <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? ' on' : ''}`} style={{ color: tab === k ? undefined : '#8C806C', textTransform: 'capitalize' }} onClick={() => setTab(k)}>{k}</button>)}
        </div>
        {tab === 'jobs' && <Jobs />}
        {tab === 'notebook' && <Notebook />}
        {tab === 'presets' && <Presets kinds={['CST', 'CHEAT']} />}
        {tab === 'prompts' && <Presets kinds={['PROMPT']} />}
      </div>
    </div>
  )
}

function Jobs() {
  const jobs = useLiveQuery(() => db.jobs.orderBy('createdAt').reverse().toArray(), [])
  const [adding, setAdding] = useState(false)
  const active = (jobs ?? []).filter((j) => j.stage < 4)
  const delivered = (jobs ?? []).filter((j) => j.stage >= 4)
  return (
    <div style={{ marginTop: 6 }}>
      {active.map((j) => (
        <div key={j.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--umberLine)' }}>
          <div className="between"><L>{j.code} · {j.client} · {j.kind}</L><L color={j.due ? 'var(--orange)' : '#8C806C'}>{j.due ? `DUE ${j.due}` : 'NO DATE'}</L></div>
          <div className="serif" style={{ fontSize: 23, color: 'var(--sand2)', marginTop: 4 }}>{j.title}</div>
          <div className="row" style={{ gap: 3, marginTop: 10 }}>
            {STAGES.map((s, i) => (
              <button key={s} aria-label={`Set stage ${s}`} onClick={() => { vibrate(15); db.jobs.update(j.id!, { stage: i }) }} style={{ flex: 1, height: 22, border: 0, padding: 0, background: 'transparent', display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '100%', height: 3, background: i <= j.stage ? (j.client.includes('CLIENT') ? 'var(--orange)' : 'var(--ochre)') : 'var(--umberLine)' }} />
              </button>
            ))}
          </div>
          <div className="between"><L color="var(--umberDim)">{STAGES[j.stage]}</L>
            <button onClick={() => { vibrate(20); db.jobs.update(j.id!, { stage: Math.min(4, j.stage + 1) }) }} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: 'var(--ochre)', padding: '8px 0' }}>NEXT STAGE →</button></div>
        </div>
      ))}
      {!active.length && <p style={{ color: '#8C806C', fontSize: 14, marginTop: 16 }}>No active jobs. Add a client edit or poster gig.</p>}
      {adding ? <JobForm onDone={() => setAdding(false)} count={jobs?.length ?? 0} /> :
        <button className="btn" style={{ marginTop: 14, borderColor: 'var(--umberLine)', color: 'var(--sand)' }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />New job</button>}
      {!!delivered.length && <div style={{ marginTop: 22 }}><L>Delivered</L>{delivered.slice(0, 8).map((j) => <div key={j.id} className="between" style={{ padding: '10px 0', borderBottom: '1px solid var(--umberLine)', fontSize: 14, color: 'var(--umberDim)' }}><span>{j.title}</span><button onClick={() => db.jobs.delete(j.id!)} aria-label="Remove" style={{ border: 0, background: 'transparent' }}><Icon name="x" size={14} color="#8C806C" /></button></div>)}</div>}
    </div>
  )
}

function JobForm({ onDone, count }: { onDone: () => void; count: number }) {
  const [title, setTitle] = useState(''); const [client, setClient] = useState('CLIENT'); const [kind, setKind] = useState('POSTER'); const [due, setDue] = useState('')
  const inp = { background: 'var(--umber)', borderColor: 'var(--umberLine)' }
  return (
    <form className="stack" style={{ gap: 10, marginTop: 14, padding: 14, background: 'var(--umberPanel)', border: '1px solid var(--umberLine)' }}
      onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; db.jobs.add({ code: `J-${String(count + 1).padStart(3, '0')}`, title: title.trim(), client, kind, stage: 0, due, notes: '', createdAt: Date.now() }); onDone() }}>
      <label className="stack" style={{ gap: 6 }}><L>Title</L><input className="input" style={inp} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="76ers playoff poster" /></label>
      <div className="row" style={{ gap: 8 }}>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>For</L><select className="input" style={inp} value={client} onChange={(e) => setClient(e.target.value)}><option>CLIENT</option><option>PERSONAL</option><option>RANGE KIT</option><option>RANGE</option></select></label>
        <label className="stack" style={{ gap: 6, flex: 1 }}><L>Kind</L><select className="input" style={inp} value={kind} onChange={(e) => setKind(e.target.value)}><option>POSTER</option><option>EDIT</option><option>FILM</option><option>DESIGN</option><option>CONTENT</option></select></label>
      </div>
      <label className="stack" style={{ gap: 6 }}><L>Due</L><input className="input" style={inp} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1, borderColor: 'var(--umberLine)' }} onClick={onDone}>Cancel</button><button className="btn" style={{ flex: 1, background: 'var(--ochre)', color: '#0E0C0A', border: 0, fontWeight: 700 }}>Add job</button></div>
    </form>
  )
}

function Notebook() {
  const caps = useLiveQuery(() => db.captures.orderBy('createdAt').reverse().toArray(), [])
  const [show, setShow] = useState<'unsorted' | 'all'>('unsorted')
  const list = (caps ?? []).filter((c) => show === 'all' || !c.filed)
  return (
    <div style={{ marginTop: 10 }}>
      <div className="row" style={{ gap: 8 }}>
        {(['unsorted', 'all'] as const).map((s) => <button key={s} className={`chip${show === s ? ' on' : ''}`} style={show === s ? { background: 'var(--ochre)', borderColor: 'var(--ochre)' } : { borderColor: 'var(--umberLine)' }} onClick={() => setShow(s)}>{s.toUpperCase()}</button>)}
      </div>
      {list.map((c) => <CaptureRow key={c.id} c={c} />)}
      {!list.length && <p style={{ color: '#8C806C', fontSize: 14, marginTop: 16 }}>{show === 'unsorted' ? 'All sorted.' : 'Nothing captured yet.'}</p>}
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
  const toTask = () => { db.tasks.add({ title: c.text || 'Voice note', tag: 'TASK', date: new Date().toISOString().slice(0, 10), done: false, createdAt: Date.now() }); db.captures.update(c.id!, { filed: true, filedTo: 'Slate' }) }
  return (
    <div style={{ padding: '14px 0', borderBottom: '1px solid var(--umberLine)' }}>
      <div className="between"><L color="var(--ochre)">{c.type}{c.filed && c.filedTo ? ` · ${c.filedTo}` : ''}</L><L>{new Date(c.createdAt).toLocaleString('en-KE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</L></div>
      {c.text && <div style={{ fontSize: 15, lineHeight: 1.45, color: 'var(--sand2)', marginTop: 6, whiteSpace: 'pre-wrap' }}>{c.text}</div>}
      {url && <audio controls src={url} style={{ width: '100%', marginTop: 8, height: 36 }} />}
      <div className="row" style={{ gap: 14, marginTop: 8 }}>
        {!c.filed && <button onClick={() => db.captures.update(c.id!, { filed: true, filedTo: 'Notebook' })} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: 'var(--ochre)', padding: '6px 0' }}>KEEP</button>}
        {!c.filed && <button onClick={toTask} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: 'var(--ochre)', padding: '6px 0' }}>TO SLATE</button>}
        {c.audio && !c.text && <button onClick={toText} disabled={busy} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: 'var(--ochre)', padding: '6px 0' }}>{busy ? 'TRANSCRIBING…' : 'TO TEXT'}</button>}
        <button onClick={() => db.captures.delete(c.id!)} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: '#8C806C', padding: '6px 0' }}>DELETE</button>
      </div>
      {err && <div style={{ fontSize: 12, color: 'var(--orange)', marginTop: 4 }}>{err}</div>}
    </div>
  )
}

function Presets({ kinds }: { kinds: string[] }) {
  const items = useLiveQuery(() => db.presets.filter((p) => kinds.includes(p.kind)).toArray(), [kinds.join()])
  const [copied, setCopied] = useState<number>()
  const [adding, setAdding] = useState(false)
  const [t, setT] = useState(''); const [b, setB] = useState('')
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 10, marginTop: 14 }}>
      {items?.map((p) => (
        <div key={p.id} style={{ background: 'var(--umberPanel)', border: '1px solid var(--umberLine)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <L>{p.source}</L>
          <div style={{ fontSize: 15, color: 'var(--sand2)' }}>{p.title}</div>
          <pre className="mono" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.6, color: 'var(--umberDim)', whiteSpace: 'pre-wrap' }}>{p.body}</pre>
          <div className="row" style={{ gap: 14 }}>
            <button onClick={async () => { await navigator.clipboard?.writeText(p.body); setCopied(p.id); vibrate(15); setTimeout(() => setCopied(undefined), 1500) }} className="row mono" style={{ gap: 6, fontSize: 11, border: 0, background: 'transparent', color: 'var(--ochre)', padding: '6px 0' }}><Icon name="copy" size={12} color="var(--ochre)" sw={2} />{copied === p.id ? 'COPIED' : 'COPY'}</button>
            <button onClick={() => db.presets.delete(p.id!)} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', color: '#8C806C', padding: '6px 0' }}>DELETE</button>
          </div>
        </div>
      ))}
      {adding ? (
        <form className="stack" style={{ gap: 8, background: 'var(--umberPanel)', border: '1px solid var(--umberLine)', padding: 14 }} onSubmit={(e) => { e.preventDefault(); if (!t.trim()) return; db.presets.add({ kind: kinds[0] as 'CST', title: t.trim(), body: b, source: kinds[0] === 'PROMPT' ? 'PROMPT' : 'PRESET' }); setT(''); setB(''); setAdding(false) }}>
          <input className="input" aria-label="Title" placeholder="Title" value={t} onChange={(e) => setT(e.target.value)} style={{ background: 'var(--umber)', borderColor: 'var(--umberLine)' }} />
          <textarea className="input" aria-label="Body" rows={5} placeholder={kinds[0] === 'PROMPT' ? 'Prompt text' : 'Settings, node notes'} value={b} onChange={(e) => setB(e.target.value)} style={{ background: 'var(--umber)', borderColor: 'var(--umberLine)', fontFamily: 'var(--mono)', fontSize: 12 }} />
          <button className="btn" style={{ background: 'var(--ochre)', color: '#0E0C0A', border: 0, fontWeight: 700 }}>Save</button>
        </form>
      ) : <button className="btn" style={{ borderColor: 'var(--umberLine)', color: 'var(--sand)', minHeight: 60 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add {kinds[0] === 'PROMPT' ? 'prompt' : 'preset'}</button>}
    </div>
  )
}
