import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Idea, type IdeaItem, type IdeaKind, type Save, type ShotSize } from '../db'
import { vibrate, ymd } from '../lib'
import { dueText } from '../life'
import { aiErrorText, draftShots, shootPrep } from '../ai'
import { openAssistant } from '../assistant'
import { ideaContext, SKILL_LABEL } from '../skills'
import { SuggestList, useSuggest } from './Skills'
import { findLinks, LABEL, parseEmbed, resolveShort, type Embed } from '../embed'
import { addRefs, createIdea, deleteIdea, ideaFromText, KINDS, nextOrder, parseShotLines, savesOn, SIZES, STATUS_LABEL, STATUSES } from '../ideas'
import { Check, Icon, Seg } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, PageTabs, Section, useToast } from '../ui/layout'
import { toast as note } from '../ui/toast'

export default function Ideas({ sub }: { sub?: string }) {
  const id = Number(sub)
  return id ? <Board id={id} /> : <IdeasHome />
}

/* ───────────── all boards ───────────── */

function IdeasHome() {
  const ideas = useLiveQuery(() => db.ideas.orderBy('createdAt').reverse().toArray(), [])
  const items = useLiveQuery(() => db.ideaItems.toArray(), [])
  const saves = useLiveQuery(() => db.saves.filter((s) => s.idea !== undefined).toArray(), [])
  const open = (ideas ?? []).filter((i) => i.status !== 'done').sort((a, b) => Number(b.spotlight) - Number(a.spotlight))
  const done = (ideas ?? []).filter((i) => i.status === 'done')
  return (
    <>
      <PageHero art="notebook" title="Ideas" sub={open.length ? `${open.length} on the go. Spotlight one and its next shot sits on Today.` : 'Every idea gets a board: a moodboard, a shot list and a brief.'} />
      <div className="page">
        <div className="grid-12">
                    <Section className="c12" label={open.length ? 'Spotlit first' : 'Nothing yet'} title="Boards">
            {open.length ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,300px),1fr))', gap: 'var(--gap)' }}>
                {open.map((i) => <BoardCard key={i.id} idea={i} items={(items ?? []).filter((x) => x.ideaId === i.id)} saves={savesOn(i.id!, saves ?? [], items ?? [])} />)}
              </div>
            ) : <div className="card"><p className="empty">Start a board below, or turn a captured idea into one.</p></div>}
          </Section>
          <Section className="c5" title="New board"><NewBoard /></Section>
          <Section className="c7" label="From Capture" title="Waiting for a board"><Inbox /></Section>
          {!!done.length && (
            <Section className="c12" label="Done and delivered" title="Wrapped">
              <div className="card rows">
                {done.map((i) => <a key={i.id} href={`#/ideas/${i.id}`} className="row-item" style={{ color: 'inherit' }}><div style={{ flex: 1 }}><div className="t">{i.title}</div><div className="s">{i.kind.toLowerCase()} · wrapped {i.doneAt ? new Date(i.doneAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</div></div><Icon name="arrow" size={16} /></a>)}
              </div>
            </Section>
          )}
        </div>
      </div>
    </>
  )
}

function NewBoard() {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<IdeaKind | null>(null)
  const [spot, setSpot] = useState(true)
  const [due, setDue] = useState('')
  const make = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const { title, brief, links } = ideaFromText(text)
    const id = await createIdea({ title, brief, links, kind: kind ?? undefined, spotlight: spot, due })
    vibrate([30, 40, 30])
    location.hash = `#/ideas/${id}`
  }
  return (
    <form onSubmit={make} className="card stack" style={{ gap: 16 }}>
      <label className="field"><span className="label">The idea</span>
        <textarea className="input" rows={3} style={{ resize: 'vertical', lineHeight: 1.45 }} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={'Moving postcards from team building\nPaste Instagram or Pinterest links on new lines'} />
      </label>
      <div className="field"><span className="label">Kind</span>
        <div className="chips">{KINDS.map((k) => <button type="button" key={k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(kind === k ? null : k)}>{k[0] + k.slice(1).toLowerCase()}</button>)}</div>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: '1 1 150px' }}><span className="label">For when</span><input className="input" type="date" value={due} min={ymd()} onChange={(e) => setDue(e.target.value)} /></label>
        <button type="button" className={`btn${spot ? ' light' : ''}`} style={{ flex: '1 1 150px' }} aria-pressed={spot} onClick={() => setSpot(!spot)}><Icon name="spark" size={16} color={spot ? '#0B0B0C' : undefined} />{spot ? 'On Today' : 'Spotlight on Today'}</button>
      </div>
      <button className="btn primary cut stamp" disabled={!text.trim()}>Start the board</button>
    </form>
  )
}

function Inbox() {
  const caps = useLiveQuery(() => db.captures.where('type').equals('IDEA').reverse().sortBy('createdAt'), [])
  const list = (caps ?? []).filter((c) => c.filedTo !== 'Idea board')
  const promote = async (c: NonNullable<typeof caps>[number], spotlight: boolean) => {
    const { title, brief, links } = ideaFromText(c.text || 'Voice idea')
    const id = await createIdea({ title, brief, links, spotlight, captureId: c.id })
    vibrate([30, 40, 30])
    if (!spotlight) location.hash = `#/ideas/${id}`
  }
  return (
    <div className="card rows">
      {list.slice(0, 8).map((c) => (
        <div key={c.id} className="row-item" style={{ flexWrap: 'wrap', rowGap: 10 }}>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <div className="t" style={{ whiteSpace: 'pre-wrap' }}>{c.text || 'Voice note'}</div>
            <div className="s">{new Date(c.createdAt).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}{findLinks(c.text).length ? ` · ${findLinks(c.text).length} link${findLinks(c.text).length > 1 ? 's' : ''}` : ''}</div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm light" onClick={() => promote(c, true)}><Icon name="spark" size={15} color="#0B0B0C" />Spotlight</button>
            <button className="btn sm" onClick={() => promote(c, false)}>Board</button>
          </div>
        </div>
      ))}
      {!list.length && <p className="empty">Ideas you capture with + land here. Turn one into a board, or spotlight it straight onto Today.</p>}
    </div>
  )
}

function BoardCard({ idea, items, saves }: { idea: Idea; items: IdeaItem[]; saves: Save[] }) {
  const refs = [...items.filter((i) => i.kind === 'REF'), ...saves]
  const shots = items.filter((i) => i.kind === 'SHOT')
  const got = shots.filter((s) => s.done).length
  return (
    <Tilt className="cut card" max={4} style={{ height: '100%' }}>
      <a href={`#/ideas/${idea.id}`} style={{ color: 'inherit', display: 'flex', flexDirection: 'column', gap: 12, height: '100%', position: 'relative' }}>
        <div className="between">
          <span className="label" style={{ color: idea.spotlight ? 'var(--bone)' : undefined }}>{idea.spotlight ? 'Spotlight, ' : ''}{idea.spotlight ? idea.kind.toLowerCase() : idea.kind[0] + idea.kind.slice(1).toLowerCase()}, {STATUS_LABEL[idea.status].toLowerCase()}</span>
          {idea.due && <span className="label" style={{ color: idea.due <= ymd() ? 'var(--orange)' : 'var(--muted)' }}>{dueText(idea.due)}</span>}
        </div>
        <div className="serif" style={{ fontSize: 30, lineHeight: 1.05 }}>{idea.title}</div>
        {!!refs.length && <RefStrip refs={refs} max={5} />}
        <div style={{ marginTop: 'auto' }}>
          {shots.length ? <><Seg pct={got / shots.length * 100} h={6} /><div className="small" style={{ marginTop: 6 }}>{got} of {shots.length} shots · {refs.length} refs</div></>
            : <div className="small">{refs.length} refs · no shot list yet</div>}
        </div>
      </a>
    </Tilt>
  )
}

/** Small tiles for the first few references: real stills where there are any, platform tiles otherwise. */
function RefStrip({ refs, max = 6 }: { refs: (IdeaItem | Save)[]; max?: number }) {
  return (
    <div className="refstrip">
      {refs.slice(0, max).map((r) => {
        const e = parseEmbed(r.url ?? '')
        const thumb = e?.thumb ?? ('skills' in r ? r.thumb ?? r.poster : undefined)
        return <span key={`${'skills' in r ? 's' : 'r'}${r.id}`} className={`refthumb ${e ? ({ instagram: 'ig', pinterest: 'pin', youtube: 'yt', tiktok: 'tt' } as Record<string, string>)[e.platform] ?? '' : ''}`}>
          {thumb && <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(ev) => { (ev.target as HTMLImageElement).style.display = 'none' }} />}
          <b>{e ? LABEL[e.platform] : 'skills' in r ? 'VIDEO' : 'Link'}</b>
        </span>
      })}
      {refs.length > max && <span className="refthumb" style={{ justifyContent: 'center', alignItems: 'center' }}><b>+{refs.length - max}</b></span>}
    </div>
  )
}

/* ───────────── one board ───────────── */

type Tab = 'mood' | 'shots' | 'prep' | 'brief'

function Board({ id }: { id: number }) {
  // null = not found (undefined only while loading)
  const idea = useLiveQuery(async () => (await db.ideas.get(id)) ?? null, [id])
  const items = useLiveQuery(() => db.ideaItems.where('ideaId').equals(id).sortBy('order'), [id])
  const kept = useLiveQuery(() => db.saves.filter((s) => s.idea === id).toArray(), [id])
  const [tab, setTab] = useState<Tab>('mood')
  const [toast, show] = useToast()
  if (idea === undefined) return <div className="page" />
  if (idea === null) return <div className="page"><p className="empty">That board isn't here any more. <a href="#/ideas">All ideas</a></p></div>
  const refs = (items ?? []).filter((i) => i.kind === 'REF')
  const saves = savesOn(id, kept ?? [], items ?? [])
  const shots = (items ?? []).filter((i) => i.kind === 'SHOT')
  const got = shots.filter((s) => s.done).length
  const setStatus = (s: Idea['status']) => { vibrate(15); db.ideas.update(id, { status: s, doneAt: s === 'done' ? Date.now() : undefined, ...(s === 'done' ? { spotlight: false } : {}) }) }
  const spot = () => { vibrate(20); db.ideas.update(id, { spotlight: !idea.spotlight }); show(idea.spotlight ? 'Off Today' : 'Spotlit on Today') }
  const tabs = [['mood', `Moodboard ${refs.length + saves.length}`], ['shots', `Shots ${got}/${shots.length}`], ['prep', idea.status === 'edit' ? 'Edit prep' : 'Shoot prep'], ['brief', 'Brief']] as const
  return (
    <>
      <PageHero art="notebook" back={{ href: '#/ideas', label: 'All ideas' }} title={idea.title}
        sub={[idea.brief.split('\n')[0], idea.due && `Due ${dueText(idea.due).toLowerCase()}`].filter(Boolean).join('. ') || undefined}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button className={`btn${idea.spotlight ? ' light' : ''} stamp`} onClick={spot} aria-pressed={idea.spotlight}><Icon name="spark" size={16} color={idea.spotlight ? '#0B0B0C' : undefined} />{idea.spotlight ? 'Spotlit on Today' : 'Spotlight on Today'}</button>
          {idea.status !== 'done' && <button className="btn" onClick={() => openAssistant('Help me develop this idea')}>Develop it with RANGE</button>}
        </div>
      </PageHero>
      <PageTabs tabs={tabs} value={tab} onChange={setTab} label="Board" />
      <div className="page" style={{ paddingTop: 'var(--s4)' }}>
        <div className="stages" role="group" aria-label="Stage" style={{ marginBottom: 'var(--s5)', maxWidth: 720 }}>
          {STATUSES.map(([s, l], i) => {
            const at = STATUSES.findIndex(([k]) => k === idea.status)
            return <button key={s} className={i === at ? 'on' : i < at ? 'past' : ''} aria-pressed={i === at} onClick={() => setStatus(s)}>{l}</button>
          })}
        </div>
        {tab === 'mood' && <Moodboard id={id} refs={refs} saves={saves} />}
        {tab === 'shots' && <ShotList idea={idea} shots={shots} refs={refs} />}
        {tab === 'prep' && <Prep idea={idea} refs={refs} shots={shots} />}
        {tab === 'brief' && <Brief idea={idea} />}
      </div>
      {toast}
    </>
  )
}

function Moodboard({ id, refs, saves }: { id: number; refs: IdeaItem[]; saves: Save[] }) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const add = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const links = findLinks(text)
    if (!links.length) { setErr('Paste a link: an Instagram post or reel, a Pinterest pin, YouTube, TikTok, or an image.'); return }
    const note = links.reduce((t, l) => t.replace(l, ''), text).trim()
    await addRefs(id, links, note)
    vibrate([20, 30, 20]); setText(''); setErr('')
  }
  const pasteFromClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) setText((cur) => cur ? `${cur}\n${t}` : t) } catch { setErr('Your browser kept the clipboard to itself. Long-press the box and paste.') }
  }
  return (
    <div className="stack" style={{ gap: 'var(--s5)' }}>
      <form onSubmit={add} className="card stack" style={{ gap: 12, maxWidth: 720 }}>
        <label className="field"><span className="label">Paste links, one or many</span>
          <textarea className="input" rows={2} style={{ resize: 'vertical' }} value={text} onChange={(e) => setText(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (findLinks(t).length && !text.trim()) { e.preventDefault(); setText(t) } }}
            placeholder="instagram.com/reel/…  pinterest.com/pin/…  pin.it/…  youtu.be/…" />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary stamp" style={{ flex: 1, minWidth: 0 }}>Add links</button>
          {'clipboard' in navigator && <button type="button" className="btn" onClick={pasteFromClipboard}><Icon name="copy" size={16} />Paste</button>}
        </div>
        {err && <div style={{ color: 'var(--orange)', fontSize: 14 }}>{err}</div>}
      </form>
      {refs.length + saves.length ? <div className="mood">{refs.map((r) => <RefCard key={r.id} r={r} />)}{saves.map((s) => <KeptCard key={`s${s.id}`} s={s} />)}</div>
        : <p className="empty">Your moodboard is empty. On Instagram or Pinterest tap Share, then Copy link, and paste it here. Each link becomes a card you can play right here.</p>}
    </div>
  )
}

function RefCard({ r }: { r: IdeaItem }) {
  const e = parseEmbed(r.url ?? '')
  const [online, setOnline] = useState(navigator.onLine)
  const [note, setNote] = useState(r.text)
  const [stuck, setStuck] = useState(false)
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  // A pin.it link that wasn't followed when it was added (offline, or Pinterest was slow): try again.
  const short = !!e?.short
  useEffect(() => {
    if (!short || !online || !r.url) return
    let live = true
    resolveShort(r.url).then((full) => { if (!live) return; if (full) db.ideaItems.update(r.id!, { url: full }); else setStuck(true) })
    return () => { live = false }
  }, [short, online, r.url, r.id])
  if (!e) return null
  return (
    <div className="embed cut">
      <EmbedBody e={e} online={online} stuck={stuck} />
      <div className="cap">
        <input aria-label="Note on this reference" value={note} onChange={(ev) => setNote(ev.target.value)} onBlur={() => note !== r.text && db.ideaItems.update(r.id!, { text: note.trim() })}
          placeholder={`${e.label} · add a note`} style={{ flex: 1, minWidth: 0, background: 'transparent', border: 0, fontSize: 14, color: 'var(--bone)', outline: 'none' }} />
        <a href={e.url} target="_blank" rel="noopener noreferrer" className="iconbtn" aria-label={`Open on ${e.label}`}><Icon name="arrow" size={16} /></a>
        <button className="iconbtn" aria-label="Remove reference" onClick={() => db.ideaItems.delete(r.id!)}><Icon name="x" size={16} /></button>
      </div>
    </div>
  )
}

/** A save from the library that fits this board. Taking it off the board leaves it in the library. */
function KeptCard({ s }: { s: Save }) {
  const e = parseEmbed(s.url), still = s.thumb ?? s.poster
  const off = async () => {
    await db.saves.update(s.id!, { idea: undefined, mine: [...new Set([...(s.mine ?? []), 'idea' as const])] })
    note('Off this board. It’s still in your library.', () => db.saves.update(s.id!, { idea: s.idea, mine: s.mine }))
  }
  return (
    <div className="embed cut">
      {e ? <EmbedBody e={e} online={navigator.onLine} /> : still && <img src={still} alt="" style={{ width: '100%', maxHeight: 320, objectFit: 'cover', display: 'block' }} />}
      <div className="cap">
        <span className="stack" style={{ flex: 1, minWidth: 0, gap: 2 }}><span style={{ fontSize: 15, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{s.title || s.note || 'Saved video'}</span><a href="#/studio/skills" className="small">From your skill library</a></span>
        <button className="iconbtn" aria-label={`Take ${s.title || 'this'} off the board`} onClick={off}><Icon name="x" size={16} /></button>
      </div>
    </div>
  )
}

function EmbedBody({ e, online, stuck }: { e: Embed; online: boolean; stuck?: boolean }) {
  if (e.platform === 'image') return <img src={e.url} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', display: 'block' }} />
  if (e.src && online) return <Frame e={e} />
  const cls = ({ instagram: 'ig', pinterest: 'pin', youtube: 'yt', tiktok: 'tt' } as Record<string, string>)[e.platform] ?? ''
  return (
    <a href={e.url} target="_blank" rel="noopener noreferrer" className={`refthumb ${cls}`} style={{ width: '100%', height: 180, border: 0 }}>
      {e.thumb && <img src={e.thumb} alt="" referrerPolicy="no-referrer" />}
      <b style={{ fontSize: 13 }}>{e.label}{!online && e.src ? ' · plays when online' : e.short && online && !stuck ? ' · opening…' : ' · tap to open'}</b>
    </a>
  )
}

/** An embedded post. Instagram tells the page how tall its post really is, so the frame follows it. */
function Frame({ e }: { e: Embed }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [h, setH] = useState(e.height)
  useEffect(() => {
    if (e.platform !== 'instagram') return
    const on = (m: MessageEvent) => {
      if (m.origin !== 'https://www.instagram.com' || m.source !== ref.current?.contentWindow) return
      try {
        const d = typeof m.data === 'string' ? JSON.parse(m.data) : m.data
        const next = Number(d?.details?.height)
        if (d?.type === 'MEASURE' && next > 100 && next < 2000) setH(Math.ceil(next))
      } catch { /* not a size message */ }
    }
    addEventListener('message', on)
    return () => removeEventListener('message', on)
  }, [e.platform])
  return <iframe ref={ref} src={e.src} title={e.label} loading="lazy" height={h} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
    referrerPolicy="strict-origin-when-cross-origin" style={{ background: e.platform === 'youtube' || e.platform === 'vimeo' ? '#000' : '#101012' }} />
}

function ShotList({ idea, shots, refs }: { idea: Idea; shots: IdeaItem[]; refs: IdeaItem[] }) {
  const [text, setText] = useState('')
  const [size, setSize] = useState<ShotSize>('WIDE')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const got = shots.filter((s) => s.done).length
  const add = async (lines: { size: ShotSize; text: string }[]) => {
    const base = await nextOrder(idea.id!)
    await db.ideaItems.bulkAdd(lines.map((l, i) => ({ ideaId: idea.id!, kind: 'SHOT' as const, text: l.text, size: l.size, done: false, order: base + i, createdAt: Date.now() })))
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const many = text.includes('\n') ? parseShotLines(text) : [{ size, text: text.trim() }]
    add(many); setText('')
  }
  const ai = async () => {
    setBusy(true); setErr('')
    try {
      const out = await draftShots(idea.title, idea.brief, refs.map((r) => [parseEmbed(r.url ?? '')?.label, r.text].filter(Boolean).join(': ')), shots.map((s) => s.text))
      const lines = parseShotLines(out)
      if (lines.length) await add(lines); else setErr('Nothing usable came back. Try again, or add a line to the brief first.')
    } catch (e) { setErr(aiErrorText(e)) } finally { setBusy(false) }
  }
  const toggle = (s: IdeaItem) => { vibrate(15); db.ideaItems.update(s.id!, { done: !s.done, doneAt: s.done ? undefined : Date.now() }) }
  const move = async (s: IdeaItem, d: -1 | 1) => {
    const i = shots.indexOf(s), j = i + d
    if (j < 0 || j >= shots.length) return
    await db.ideaItems.update(s.id!, { order: shots[j].order }); await db.ideaItems.update(shots[j].id!, { order: s.order })
  }
  return (
    <div className="grid-12">
      <section className="c7 stack" style={{ gap: 'var(--gap)' }}>
        <div className="card">
          <div className="between" style={{ alignItems: 'flex-end' }}>
            <span className="row" style={{ gap: 10, alignItems: 'baseline' }}><span className="dot" style={{ fontSize: 52, lineHeight: .85, color: 'var(--bone)' }}>{got}</span><span style={{ color: 'var(--muted)' }}>of {shots.length} shots got</span></span>
          </div>
          <div style={{ marginTop: 14 }}><Seg pct={shots.length ? got / shots.length * 100 : 0} h={8} /></div>
        </div>
        <div className="card rows">
          {shots.map((s, i) => (
            <div key={s.id} className="row-item" style={{ gap: 10 }}>
              <button onClick={() => toggle(s)} aria-pressed={s.done} aria-label={`Got shot ${i + 1}`} style={{ border: 0, background: 'transparent', padding: 8, margin: -8 }}><Check on={s.done} /></button>
              <span className="shotnum" style={{ color: s.done ? 'var(--faint)' : undefined }}>{String(i + 1).padStart(2, '0')}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="t" style={{ color: s.done ? 'var(--faint)' : undefined, textDecoration: s.done ? 'line-through' : undefined }}>{s.text}</div>
                <div className="s"><span className="sizechip">{s.size ?? 'MED'}</span></div>
              </div>
              <button className="iconbtn" aria-label="Move up" onClick={() => move(s, -1)} disabled={i === 0} style={{ transform: 'rotate(-90deg)' }}><Icon name="arrow" size={15} /></button>
              <button className="iconbtn" aria-label="Delete shot" onClick={() => db.ideaItems.delete(s.id!)}><Icon name="x" size={15} /></button>
            </div>
          ))}
          {!shots.length && <p className="empty">No shots yet. Add them one by one, paste a list (one per line), or let AI draft a first pass from your brief and refs.</p>}
        </div>
      </section>
      <section className="c5 stack" style={{ gap: 'var(--gap)' }}>
        <form onSubmit={submit} className="card stack" style={{ gap: 12 }}>
          <span className="label">Add a shot</span>
          <div className="chips">{SIZES.map(([k, l]) => <button type="button" key={k} className={`chip${size === k ? ' on' : ''}`} onClick={() => setSize(k)}>{l}</button>)}</div>
          <textarea className="input" rows={2} style={{ resize: 'vertical' }} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !text.includes('\n')) { e.preventDefault(); submit(e) } }}
            placeholder="Slow push-in on the group laughing, 35mm" aria-label="Shot" />
          <button className="btn light"><Icon name="plus" size={16} color="#0B0B0C" />Add</button>
        </form>
        <div className="card stack" style={{ gap: 10 }}>
          <span className="label">First pass</span>
          <p className="body" style={{ fontSize: 15 }}>AI reads the title, brief and your notes on the refs, and drafts 8 to 14 shots in shooting order. Edit what you don't like.</p>
          <button className="btn" onClick={ai} disabled={busy}><Icon name="spark" size={16} color="var(--ochre)" />{busy ? 'Drafting shots…' : 'Draft shots with AI'}</button>
          {err && <div style={{ color: 'var(--orange)', fontSize: 14 }}>{err}</div>}
        </div>
      </section>
    </div>
  )
}

/** Before the shoot (or the edit): what to practise from your saves, and an AI prep sheet. */
function Prep({ idea, refs, shots }: { idea: Idea; refs: IdeaItem[]; shots: IdeaItem[] }) {
  const ctx = ideaContext(idea)
  const related = useSuggest(ctx, 6, idea.id)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const proposed = parseShotLines(idea.prep?.split(/^SHOTS\s*$/m)[1] ?? '')
  const [added, setAdded] = useState(false)
  const make = async () => {
    setBusy(true); setErr(''); setAdded(false)
    try {
      const list = related ?? []
      const text = await shootPrep(idea,
        refs.map((r) => [parseEmbed(r.url ?? '')?.label, r.title, r.text].filter(Boolean).join(': ')),
        list.map((s) => [s.title, s.tip, s.note && s.note !== s.title ? s.note : '', s.lesson ? `lesson: ${s.lesson.replace(/\s+/g, ' ').slice(0, 500)}` : ''].filter(Boolean).join(' · ')),
        shots.map((s) => s.text))
      // Swap [n] for the saved item's name so the sheet still reads right after the library changes.
      const named = text.replace(/\[(\d+)\]/g, (m, n) => { const s = list[Number(n) - 1]; return s ? `“${s.title.length > 60 ? `${s.title.slice(0, 57)}…` : s.title}”` : m })
      await db.ideas.update(idea.id!, { prep: named.trim() })
    } catch (e) { setErr(aiErrorText(e)) } finally { setBusy(false) }
  }
  const addShots = async () => {
    const base = await nextOrder(idea.id!)
    await db.ideaItems.bulkAdd(proposed.map((l, i) => ({ ideaId: idea.id!, kind: 'SHOT' as const, text: l.text, size: l.size, done: false, order: base + i, createdAt: Date.now() })))
    vibrate([20, 30, 20]); setAdded(true)
  }
  const body = idea.prep?.split(/^SHOTS\s*$/m)[0] ?? ''
  return (
    <div className="grid-12">
      <section className="c7 stack" style={{ gap: 'var(--gap)' }}>
        <div className="card stack" style={{ gap: 12 }}>
          <div className="between"><span className="label">{idea.status === 'edit' ? 'Edit prep sheet' : 'Shoot prep sheet'}</span>{idea.prep && <button className="textbtn quiet" onClick={make} disabled={busy}>{busy ? 'Writing…' : 'Redo'}</button>}</div>
          {idea.prep ? (
            <>
              <div style={{ whiteSpace: 'pre-wrap', fontSize: 16, lineHeight: 1.55, color: 'var(--muted)' }}>{body.split('\n').map((l, i) => /^(BRIEF|PRACTISE FIRST)\s*$/.test(l) ? <div key={i} className="label" style={{ color: 'var(--bone)', marginTop: i ? 14 : 0 }}>{l}</div> : <div key={i}>{l}</div>)}</div>
              {!!proposed.length && (
                <div className="stack" style={{ gap: 6 }}>
                  <div className="label" style={{ color: 'var(--bone)', marginTop: 8 }}>Suggested shots</div>
                  {proposed.map((p, i) => <div key={i} className="row" style={{ gap: 10, fontSize: 15 }}><span className="sizechip">{p.size}</span><span>{p.text}</span></div>)}
                  <button className="btn light" style={{ marginTop: 8 }} onClick={addShots} disabled={added}><Icon name="plus" size={16} color="#0B0B0C" />{added ? 'Added to the shot list' : `Add ${proposed.length} to the shot list`}</button>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="body">RANGE reads this idea, its moodboard and the saves in your skill library that match it, then writes the brief, what to practise first (pointing at your own saves) and shots to add.</p>
              <button className="btn primary stamp" onClick={make} disabled={busy}><Icon name="spark" size={16} color="#0B0B0C" />{busy ? 'Writing your prep sheet…' : `Brief me for the ${idea.status === 'edit' ? 'edit' : 'shoot'}`}</button>
            </>
          )}
          {err && <div style={{ color: 'var(--orange)', fontSize: 14 }}>{err}</div>}
        </div>
      </section>
      <section className="c5 card" style={{ alignSelf: 'start' }}>
        <div className="label">From your saves and other boards · {ctx.skills.map((k) => SKILL_LABEL[k]).filter(Boolean).slice(0, 3).join(', ') || 'by words'}</div>
        <div style={{ marginTop: 6 }}><SuggestList items={related} empty="Nothing in your library matches this yet. Save tutorials in Studio › Skills, or share them to RANGE from Instagram or TikTok." /></div>
        <a href="#/studio/skills" className="btn sm" style={{ marginTop: 14 }}>Skill library<Icon name="arrow" size={16} /></a>
      </section>
    </div>
  )
}

function Brief({ idea }: { idea: Idea }) {
  const [title, setTitle] = useState(idea.title)
  const [brief, setBrief] = useState(idea.brief)
  const [sure, setSure] = useState(false)
  // Also when a draft lands on the board from the assistant while this is open. What you're in the middle of typing stays.
  const was = useRef(idea)
  useEffect(() => {
    const old = was.current
    was.current = idea
    setTitle((t) => old.id !== idea.id || t === old.title ? idea.title : t)
    setBrief((b) => old.id !== idea.id || b === old.brief ? idea.brief : b)
  }, [idea.id, idea.title, idea.brief]) // eslint-disable-line
  const save = (patch: Partial<Idea>) => db.ideas.update(idea.id!, patch)
  return (
    <div className="grid-12">
      <section className="c7 card stack" style={{ gap: 16 }}>
        <label className="field"><span className="label">Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() && save({ title: title.trim() })} /></label>
        <label className="field"><span className="label">Brief · the concept, the look, the sound, what you deliver</span>
          <textarea className="input" rows={9} style={{ resize: 'vertical', lineHeight: 1.5 }} value={brief} onChange={(e) => setBrief(e.target.value)} onBlur={() => save({ brief })}
            placeholder={'Concept: still postcards that come alive, one movement each\nLook: warm, film grain, 4:5\nSound: one track, room tone between\nDeliver: 3 reels + 6 stills'} />
        </label>
      </section>
      <section className="c5 card stack" style={{ gap: 16, alignSelf: 'start' }}>
        <div className="field"><span className="label">Kind</span>
          <div className="chips">{KINDS.map((k) => <button type="button" key={k} className={`chip${idea.kind === k ? ' on' : ''}`} onClick={() => save({ kind: k })}>{k}</button>)}</div>
        </div>
        <label className="field"><span className="label">For when</span><input className="input" type="date" value={idea.due} onChange={(e) => save({ due: e.target.value })} /></label>
        {sure ? (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" style={{ flex: 1, color: 'var(--red)', borderColor: 'var(--red)' }} onClick={async () => { await deleteIdea(idea.id!); location.hash = '#/ideas' }}>Delete for good</button>
            <button className="btn" onClick={() => setSure(false)}>Keep</button>
          </div>
        ) : <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setSure(true)}>Delete this board</button>}
      </section>
    </div>
  )
}
