import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Save } from '../db'
import { vibrate } from '../lib'
import { findLinks, LABEL, parseEmbed } from '../embed'
import { learn, markTried, practiseToday, saveFile, saveLink, SKILL_LABEL, SKILLS, suggest, type Context, type Suggestion } from '../skills'
import { MAX_AUDIO_SEC, MAX_FILE_MB, startRecording, type Recording } from '../listen'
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
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn ochre stamp" style={{ flex: '2 1 200px' }}><Icon name="plus" size={16} />Save the link</button>
        <label className="btn" style={{ flex: '1 1 160px', cursor: 'pointer' }}>
          <Icon name="studio" size={16} />Upload a video
          <input type="file" accept="video/*,audio/*" hidden onChange={async (ev) => {
            const f = ev.target.files?.[0]; ev.target.value = ''
            if (!f) return
            if (f.size > MAX_FILE_MB * 1048576) { setMsg(`That file is over ${MAX_FILE_MB} MB.`); return }
            const note = text.replace(/https?:\/\/\S+/g, '').trim()
            let id: number
            try { id = await saveFile(f, note, skills.length ? skills : undefined) } catch { setMsg("There isn't room on this device for that file. Free some space or upload a shorter clip."); return }
            setText(''); setSkills([]); setMsg('Uploaded. Reading the sound and the picture for a transcript and the lesson…')
            const r = await learn(id, { file: f })
            setMsg(r.error ?? `Done. The transcript and the lesson are on the card below.${r.note ? ` ${r.note}` : ''}`)
          }} />
        </label>
      </div>
      {msg && <div className="small" style={{ color: 'var(--ochre)' }}>{msg}</div>}
      <p className="small" style={{ margin: 0 }}>For the full picture, tap <b>Listen while it plays</b> on a saved card, or upload the video file: RANGE writes a transcript and the steps it teaches. Uploaded files stay on this device.</p>
    </form>
  )
}

function SaveCard({ s }: { s: Save }) {
  const e = parseEmbed(s.url)
  const [play, setPlay] = useState(false)
  const [note, setNote] = useState(s.note)
  const [edit, setEdit] = useState(false)
  const [showText, setShowText] = useState(false)
  useEffect(() => setNote(s.note), [s.note])
  const tried = s.tried.length
  const media = useObjectUrl(s.media)
  const l = useLearn(s)
  return (
    <Tilt className="card cut" max={2} style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {l.listening && (
        <div className="row" style={{ gap: 10, padding: '10px var(--card-pad)', background: 'rgba(232,80,60,.14)', borderBottom: '1px solid rgba(232,80,60,.4)', position: 'sticky', top: 0, zIndex: 2 }}>
          <span className="rec" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', display: 'block', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 14, lineHeight: 1.35 }}>Listening {l.source === 'tab' ? 'to this tab' : 'through the mic'} · {l.clock}. {l.source === 'tab' ? 'Play the video.' : 'Play the video out loud.'}</span>
          <button className="btn sm" style={{ borderColor: 'var(--red)', color: 'var(--bone)' }} onClick={l.stop}><Icon name="stop" size={14} />Stop</button>
        </div>
      )}
      {media && (play || !e)
        ? <video src={media} controls playsInline poster={s.poster ?? s.thumb} style={{ width: '100%', maxHeight: 520, display: 'block', background: '#000' }} />
        : (play || l.listening) && e?.src && navigator.onLine
        ? <iframe src={e.src} title={e.label} height={e.height} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ width: '100%', border: 0, display: 'block', background: '#101012' }} />
        : <button onClick={() => e?.src || media ? setPlay(true) : s.url && window.open(s.url, '_blank', 'noopener')} className={`refthumb ${e ? TILE[e.platform] ?? '' : ''}`} style={{ width: '100%', height: 150, border: 0, cursor: 'pointer' }} aria-label={e?.src || media ? 'Play here' : 'Open'}>
            {(s.thumb || s.poster) && <img src={s.thumb || s.poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(ev) => { (ev.target as HTMLImageElement).style.display = 'none' }} />}
            <b style={{ fontSize: 12 }}>{e ? LABEL[e.platform] : 'VIDEO'}{s.author ? ` · ${s.author}` : ''} · {e?.src || media ? 'play here' : 'open'}</b>
          </button>}
      <div style={{ padding: 'var(--card-pad)', display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
        <div className="chips" style={{ gap: 6 }}>{s.skills.map((k) => <span key={k} className="sizechip">{(SKILL_LABEL[k] ?? k).toUpperCase()}</span>)}{!s.skills.length && <button className="sizechip" style={{ background: 'transparent', cursor: 'pointer' }} onClick={() => setEdit(true)}>PICK A SKILL</button>}{s.transcript !== undefined && <span className="sizechip" style={{ borderColor: 'var(--ochre)', color: 'var(--ochre)' }}>TRANSCRIBED</span>}</div>
        <div style={{ fontSize: 16, lineHeight: 1.35, fontWeight: 600, color: 'var(--sand2)' }}>{s.title || s.note || e?.label}</div>
        {s.tip && <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Icon name="spark" size={14} color="var(--ochre)" /><span className="small" style={{ color: 'var(--ochre)' }}>{s.tip}</span></div>}
        {s.lesson && <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5, color: 'var(--muted)', borderLeft: '2px solid var(--ochre)', paddingLeft: 12 }}>{s.lesson}</div>}
        {!!s.transcript && (showText
          ? <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5, color: 'var(--dim)', maxHeight: 260, overflow: 'auto', background: 'rgba(0,0,0,.25)', padding: 12 }}>{s.transcript}</div>
          : <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setShowText(true)}>Show transcript</button>)}
        {edit ? (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input" autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} aria-label="Your note" placeholder="Why you saved it" />
            <div className="chips" style={{ gap: 6 }}>{SKILLS.map((k) => <button type="button" key={k.id} className={`chip${s.skills.includes(k.id) ? ' on' : ''}`} style={{ height: 32, padding: '0 10px', fontSize: 11 }} onClick={() => db.saves.update(s.id!, { skills: s.skills.includes(k.id) ? s.skills.filter((x) => x !== k.id) : [...s.skills, k.id], autoSkills: s.autoSkills?.filter((x) => x !== k.id) })}>{k.label.toUpperCase()}</button>)}</div>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { setEdit(false); if (note !== s.note) db.saves.update(s.id!, { note: note.trim() }) }}>Done</button>
          </div>
        ) : <button className="textbtn quiet" style={{ alignSelf: 'flex-start', textAlign: 'left' }} onClick={() => setEdit(true)}>{s.note && s.title ? `Note: ${s.note}` : s.note ? 'Edit note or skills' : 'Add a note on why you saved it'}</button>}
        {!l.listening && (
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {e?.src && <button className="btn sm" onClick={() => { setPlay(true); l.listen() }} disabled={l.busy}><Icon name="mic" size={15} />{s.transcript !== undefined ? 'Listen again' : 'Listen while it plays'}</button>}
            <label className="btn sm" style={{ cursor: l.busy ? 'default' : 'pointer', opacity: l.busy ? .55 : 1 }}>
              <Icon name="plus" size={15} />{s.media ? 'Replace the file' : 'Upload the video'}
              <input type="file" accept="video/*,audio/*" hidden disabled={l.busy} onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) l.upload(f) }} />
            </label>
            {s.media && !l.busy && <button className="btn sm" onClick={() => l.transcribe({ file: s.media })}>{s.transcript !== undefined ? 'Read it again' : 'Transcribe'}</button>}
          </div>
        )}
        {l.status && <div className="small" style={{ color: l.error ? 'var(--orange)' : 'var(--ochre)' }}>{l.status}</div>}
        <div className="row" style={{ gap: 8, marginTop: 'auto', paddingTop: 8 }}>
          <button className="btn sm ochre" onClick={() => { vibrate([20, 30, 20]); markTried(s.id!) }}><Icon name="check" size={15} />{tried ? `Tried ×${tried}` : 'I tried it'}</button>
          {s.url && <a className="btn sm" href={s.url} target="_blank" rel="noopener noreferrer">Open<Icon name="arrow" size={14} /></a>}
          {s.media && <button className="textbtn quiet" title={`${(s.media.size / 1048576).toFixed(0)} MB on this device`} onClick={() => db.saves.update(s.id!, { media: undefined, mediaName: undefined })}>Free {(s.media.size / 1048576).toFixed(s.media.size < 10485760 ? 1 : 0)} MB</button>}
          <button className="iconbtn" style={{ marginLeft: 'auto' }} aria-label="Remove from library" onClick={() => { l.cancel(); db.saves.delete(s.id!) }}><Icon name="x" size={16} /></button>
        </div>
      </div>
    </Tilt>
  )
}

function useObjectUrl(b?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => { if (!b) { setUrl(undefined); return } const u = URL.createObjectURL(b); setUrl(u); return () => URL.revokeObjectURL(u) }, [b])
  return url
}

/** Upload, listen and transcribe for one save, with a status line. */
function useLearn(s: Save) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState(false)
  const [rec, setRec] = useState<Recording | null>(null)
  const [secs, setSecs] = useState(0)
  // Refs, not state, guard against double taps: they change before React re-renders.
  const recRef = useRef<Recording | null>(null)
  const working = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; recRef.current?.cancel(); recRef.current = null }
  }, [])
  useEffect(() => {
    if (!rec) return
    const t0 = Date.now()
    const t = setInterval(() => { const n = Math.round((Date.now() - t0) / 1000); setSecs(n); if (n >= MAX_AUDIO_SEC) stop() }, 500)
    return () => clearInterval(t)
  }, [rec]) // eslint-disable-line
  const say = (text: string, err = false) => { setError(err); setStatus(text) }
  const run = async (from: { file?: Blob; recording?: Blob }) => {
    working.current = true; setBusy(true)
    say(from.file ? 'Reading the sound and the picture, then writing the transcript and the lesson…' : 'Writing the transcript and the lesson…')
    const r = await learn(s.id!, from)
    working.current = false; setBusy(false)
    if (r.error) return say(r.error, true)
    say(`Done. The transcript and the lesson now shape your suggestions and prep sheets.${r.note ? ` ${r.note}` : ''}`)
    vibrate([20, 30, 20])
  }
  const transcribe = (from: { file?: Blob }) => { if (!working.current && !recRef.current) run(from) }
  const upload = async (f: File) => {
    if (working.current || recRef.current) return
    if (f.size > MAX_FILE_MB * 1048576) return say(`That file is over ${MAX_FILE_MB} MB. Trim it or upload a shorter clip.`, true)
    working.current = true
    try { await db.saves.update(s.id!, { media: f, mediaName: f.name }) } catch {
      working.current = false
      return say("There isn't room on this device for that file. Free some space or upload a shorter clip.", true)
    }
    run({ file: f })
  }
  const listen = async () => {
    if (working.current || recRef.current) return
    working.current = true; setBusy(true); say('')
    try {
      const r = await startRecording(true)
      if (!alive.current) { r.cancel(); return }
      recRef.current = r; setSecs(0); setRec(r)
    } catch { say("Couldn't use the microphone. Allow it in the browser's site settings.", true) }
    finally { working.current = false; setBusy(false) }
  }
  const stop = async () => {
    const r = recRef.current
    if (!r) return
    recRef.current = null; setRec(null)
    working.current = true; setBusy(true)
    const blob = await r.stop()
    if (blob.size < 2000) { working.current = false; setBusy(false); return say('Nothing was recorded. Play the video while RANGE listens.', true) }
    run({ recording: blob })
  }
  const cancel = () => { recRef.current?.cancel(); recRef.current = null; setRec(null) }
  const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
  return { busy, status, error, listening: !!rec, source: rec?.source, clock, listen, stop, upload, transcribe, cancel }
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
            <a href={s.url || '#/studio/skills'} {...(s.url ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`refthumb ${e ? TILE[e.platform] ?? '' : ''}`} style={{ width: 48, height: 64, padding: 5 }} aria-label={`Open ${s.title}`}><b style={{ fontSize: 10 }}>{e ? LABEL[e.platform] : 'VIDEO'}</b></a>
            <span className="stack" style={{ gap: 3, flex: 1, minWidth: 0 }}>
              <span className="label" style={{ color: light ? 'var(--dim)' : undefined }}>{s.skills.map((k) => SKILL_LABEL[k]).filter(Boolean).slice(0, 2).join(' · ') || 'Saved'}{s.ideaTitle ? ` · from ${s.ideaTitle}` : ''}</span>
              <a href={s.url || '#/studio/skills'} {...(s.url ? { target: '_blank', rel: 'noopener noreferrer' } : {})} style={{ fontSize: 15, lineHeight: 1.35, color: 'var(--bone)', fontWeight: 550 }}>{s.title.length > 110 ? `${s.title.slice(0, 107)}…` : s.title}</a>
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
