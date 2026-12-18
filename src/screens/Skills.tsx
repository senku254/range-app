import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Save } from '../db'
import { vibrate } from '../lib'
import { findLinks, LABEL, parseEmbed } from '../embed'
import { markTried, practiseToday, saveLink, SKILL_LABEL, SKILLS, suggest, type Context, type Suggestion } from '../skills'
import { Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { Section } from '../ui/layout'

const TILE: Record<string, string> = { instagram: 'ig', pinterest: 'pin', youtube: 'yt', tiktok: 'tt' }

/** The Studio tab: everything you saved to learn from, filterable by skill. */
export function SkillLibrary() {
  const saves = useLiveQuery(() => db.saves.orderBy('createdAt').reverse().toArray(), [])
  const [filter, setFilter] = useState('all')
  const counts = SKILLS.map((s) => [s, (saves ?? []).filter((x) => x.skills.includes(s.id)).length] as const).filter(([, n]) => n > 0)
  const list = (saves ?? []).filter((s) => filter === 'all' || (filter === 'untagged' ? !s.skills.length : s.skills.includes(filter)))
  return (
    <div className="stack" style={{ gap: 'var(--s5)' }}>
      <div className="grid-12">
        <Section className="c7" label="Reels, TikToks, pins, videos" title="Save a tutorial"><AddSave /></Section>
        <Section className="c5" label="Picked for what you're doing" title="Practise today"><PractiseList /></Section>
      </div>
      <div className="chips">
        <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>ALL · {saves?.length ?? 0}</button>
        {counts.map(([s, n]) => <button key={s.id} className={`chip${filter === s.id ? ' on' : ''}`} onClick={() => setFilter(s.id)}>{s.label.toUpperCase()} · {n}</button>)}
        {(saves ?? []).some((s) => !s.skills.length) && <button className={`chip${filter === 'untagged' ? ' on' : ''}`} onClick={() => setFilter('untagged')}>NO SKILL YET</button>}
      </div>
      {list.length ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,300px),1fr))', gap: 'var(--gap)' }}>
          {list.map((s) => <SaveCard key={s.id} s={s} />)}
        </div>
      ) : <p className="empty">Nothing saved yet. When a reel teaches you something (a Resolve trick, a lighting setup, a crossover drill, a Photoshop move), copy its link and paste it above, or share it straight to RANGE from Instagram or TikTok on your phone.</p>}
    </div>
  )
}

function AddSave() {
  const [text, setText] = useState('')
  const [skills, setSkills] = useState<string[]>([])
  const [msg, setMsg] = useState('')
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    const links = findLinks(text)
    if (!links.length) { setMsg('Paste a link from Instagram, TikTok, Pinterest or YouTube.'); return }
    const note = links.reduce((t, l) => t.replace(l, ''), text).trim()
    for (const l of links) await saveLink(l, note, skills.length ? skills : undefined)
    vibrate([20, 30, 20]); setText(''); setSkills([])
    setMsg(`Saved ${links.length > 1 ? `${links.length} links` : 'it'}. RANGE reads the title and tags the skill in a moment.`)
  }
  return (
    <form onSubmit={add} className="card stack" style={{ gap: 12 }}>
      <label className="field"><span className="label">Link and a few words on why</span>
        <textarea className="input" rows={3} style={{ resize: 'vertical', lineHeight: 1.45 }} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={'https://www.instagram.com/reel/…\nSkin tones in Resolve with the HSL qualifier'} />
      </label>
      <div className="field"><span className="label">Skill · optional, RANGE guesses if you skip it</span>
        <div className="chips">{SKILLS.map((s) => <button type="button" key={s.id} className={`chip${skills.includes(s.id) ? ' on' : ''}`} onClick={() => setSkills(skills.includes(s.id) ? skills.filter((x) => x !== s.id) : [...skills, s.id])}>{s.label.toUpperCase()}</button>)}</div>
      </div>
      <button className="btn ochre stamp"><Icon name="plus" size={16} />Save to the library</button>
      {msg && <div className="small" style={{ color: 'var(--ochre)' }}>{msg}</div>}
      <p className="small" style={{ margin: 0 }}>Your note matters most for Instagram: it's the only way RANGE knows what a reel is about. TikTok, YouTube and Pinterest titles are read for you.</p>
    </form>
  )
}

function SaveCard({ s }: { s: Save }) {
  const e = parseEmbed(s.url)
  const [play, setPlay] = useState(false)
  const [note, setNote] = useState(s.note)
  const [edit, setEdit] = useState(false)
  useEffect(() => setNote(s.note), [s.note])
  const tried = s.tried.length
  return (
    <Tilt className="card cut" max={3} style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {play && e?.src && navigator.onLine
        ? <iframe src={e.src} title={e.label} height={e.height} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ width: '100%', border: 0, display: 'block', background: '#101012' }} />
        : <button onClick={() => e?.src ? setPlay(true) : window.open(s.url, '_blank', 'noopener')} className={`refthumb ${e ? TILE[e.platform] ?? '' : ''}`} style={{ width: '100%', height: 150, border: 0, cursor: 'pointer' }} aria-label={e?.src ? 'Play here' : 'Open'}>
            {s.thumb && <img src={s.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(ev) => { (ev.target as HTMLImageElement).style.display = 'none' }} />}
            <b style={{ fontSize: 12 }}>{e ? LABEL[e.platform] : 'LINK'}{s.author ? ` · ${s.author}` : ''} · {e?.src ? 'play here' : 'open'}</b>
          </button>}
      <div style={{ padding: 'var(--card-pad)', display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
        <div className="chips" style={{ gap: 6 }}>{s.skills.map((k) => <span key={k} className="sizechip">{(SKILL_LABEL[k] ?? k).toUpperCase()}</span>)}{!s.skills.length && <button className="sizechip" style={{ background: 'transparent', cursor: 'pointer' }} onClick={() => setEdit(true)}>PICK A SKILL</button>}</div>
        <div style={{ fontSize: 16, lineHeight: 1.35, fontWeight: 600, color: 'var(--sand2)' }}>{s.title || s.note || e?.label}</div>
        {s.tip && <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Icon name="spark" size={14} color="var(--ochre)" /><span className="small" style={{ color: 'var(--ochre)' }}>{s.tip}</span></div>}
        {edit ? (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} aria-label="Your note" placeholder="Why you saved it" />
            <div className="chips" style={{ gap: 6 }}>{SKILLS.map((k) => <button type="button" key={k.id} className={`chip${s.skills.includes(k.id) ? ' on' : ''}`} style={{ height: 32, padding: '0 10px', fontSize: 11 }} onClick={() => db.saves.update(s.id!, { skills: s.skills.includes(k.id) ? s.skills.filter((x) => x !== k.id) : [...s.skills, k.id] })}>{k.label.toUpperCase()}</button>)}</div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { setEdit(false); if (note !== s.note) db.saves.update(s.id!, { note: note.trim() }) }}>Done</button>
          </div>
        ) : <button className="textbtn quiet" style={{ alignSelf: 'flex-start', textAlign: 'left' }} onClick={() => setEdit(true)}>{s.note && s.title ? `Note: ${s.note}` : s.note ? 'Edit note or skills' : 'Add a note on why you saved it'}</button>}
        <div className="row" style={{ gap: 8, marginTop: 'auto', paddingTop: 8 }}>
          <button className="btn sm ochre" onClick={() => { vibrate([20, 30, 20]); markTried(s.id!) }}><Icon name="check" size={15} />{tried ? `Tried ×${tried}` : 'I tried it'}</button>
          <a className="btn sm" href={s.url} target="_blank" rel="noopener noreferrer">Open<Icon name="arrow" size={14} /></a>
          <button className="iconbtn" style={{ marginLeft: 'auto' }} aria-label="Remove from library" onClick={() => db.saves.delete(s.id!)}><Icon name="x" size={16} /></button>
        </div>
      </div>
    </Tilt>
  )
}

/** A compact list of suggestions, used on Today, boards, Body and Studio. */
export function SuggestList({ items, empty, light }: { items: Suggestion[] | undefined; empty?: string; light?: boolean }) {
  if (!items) return null
  if (!items.length) return empty ? <p className="small" style={{ margin: 0 }}>{empty}</p> : null
  return (
    <div className="stack">
      {items.map((s) => {
        const e = parseEmbed(s.url)
        return (
          <div key={`${s.kind}${s.id}`} className="row" style={{ gap: 12, padding: '10px 0', borderTop: '1px solid var(--line2)', alignItems: 'flex-start' }}>
            <a href={s.url} target="_blank" rel="noopener noreferrer" className={`refthumb ${e ? TILE[e.platform] ?? '' : ''}`} style={{ width: 48, height: 64, padding: 5 }} aria-label={`Open ${s.title}`}><b style={{ fontSize: 10 }}>{e ? LABEL[e.platform] : 'LINK'}</b></a>
            <span className="stack" style={{ gap: 3, flex: 1, minWidth: 0 }}>
              <span className="label" style={{ color: light ? 'var(--dim)' : undefined }}>{s.skills.map((k) => SKILL_LABEL[k]).filter(Boolean).slice(0, 2).join(' · ') || 'Saved'}{s.ideaTitle ? ` · from ${s.ideaTitle}` : ''}</span>
              <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 15, lineHeight: 1.35, color: 'var(--bone)', fontWeight: 550 }}>{s.title.length > 110 ? `${s.title.slice(0, 107)}…` : s.title}</a>
              {s.tip && <span className="small" style={{ color: 'var(--ochre)' }}>{s.tip}</span>}
            </span>
            {s.kind === 'save' && <button className="btn sm" style={{ flexShrink: 0, padding: '0 10px' }} aria-label={`I tried ${s.title}`} onClick={() => { vibrate([20, 30, 20]); markTried(s.id) }}><Icon name="check" size={15} />{s.tried ? `×${s.tried}` : 'Tried'}</button>}
          </div>
        )
      })}
    </div>
  )
}

export function useSuggest(ctx: Context | null, limit = 4, exclude?: number) {
  const key = ctx ? `${ctx.skills.join()}|${ctx.text}` : ''
  return useLiveQuery(() => ctx ? suggest(ctx, limit, exclude) : Promise.resolve([] as Suggestion[]), [key, limit, exclude])
}

function PractiseList() {
  const items = useLiveQuery(() => practiseToday(3), [])
  return <div className="card"><SuggestList items={items} empty="Save a few tutorials and RANGE picks what fits your spotlit idea, today's calendar, your Studio jobs and court." /></div>
}

/** Today's card: one or two saved skills that fit what's on today. */
export function PractiseCard() {
  const items = useLiveQuery(() => practiseToday(2), [])
  if (!items?.length) return null
  return (
    <Tilt className="card cut" max={4}>
      <div className="between"><span className="label">Practise today · from your saves</span><a href="#/studio/skills" className="label" style={{ color: 'var(--ochre)' }}>Library</a></div>
      <div style={{ marginTop: 6 }}><SuggestList items={items} /></div>
      <div className="small" style={{ marginTop: 8 }}>+15 XP each time you try one.</div>
    </Tilt>
  )
}
