import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Save, type SaveField } from '../db'
import { vibrate } from '../lib'
import { findLinks, LABEL, parseEmbed } from '../embed'
import { markTried, practiseToday, saveFile, saveLink, SKILL_LABEL, SKILLS, suggest, type Context, type Suggestion } from '../skills'
import { canShareTabAudio, MAX_AUDIO_SEC, MAX_FILE_MB, startRecording, type Recording } from '../listen'
import { readSave, readsVersion, readState, subscribeReads } from '../read'
import { stepsOf } from '../routine'
import { Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { Section } from '../ui/layout'
import { toast } from '../ui/toast'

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
        <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>All {saves?.length ?? 0}</button>
        {counts.map(([s, n]) => <button key={s.id} className={`chip${filter === s.id ? ' on' : ''}`} onClick={() => setFilter(s.id)}>{s.label} {n}</button>)}
        {(saves ?? []).some((s) => !s.skills.length) && <button className={`chip${filter === 'untagged' ? ' on' : ''}`} onClick={() => setFilter('untagged')}>No skill yet</button>}
      </div>
      {list.length ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,300px),1fr))', gap: 'var(--gap)' }}>
          {list.map((s) => <SaveCard key={s.id} s={s} />)}
        </div>
      ) : <p className="empty">Nothing saved yet. When a reel teaches you something (a Resolve trick, a lighting setup, a crossover drill, a Photoshop move), copy its link and paste it above, or share it straight to RANGE on your phone.</p>}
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
    setMsg(`Saved. RANGE is reading ${links.length > 1 ? `the ${links.length} links` : 'it'} and fills in the ${links.length > 1 ? 'cards' : 'card'} below.`)
  }
  return (
    <form onSubmit={add} className="card stack" style={{ gap: 12 }}>
      <label className="field"><span className="label">Link and a few words on why</span>
        <textarea className="input" rows={3} style={{ resize: 'vertical', lineHeight: 1.45 }} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={'https://www.instagram.com/reel/…\nSkin tones in Resolve with the HSL qualifier'} />
      </label>
      <div className="field"><span className="label">Skill, if you want to pick it yourself</span>
        <div className="chips">{SKILLS.map((s) => <button type="button" key={s.id} className={`chip${skills.includes(s.id) ? ' on' : ''}`} onClick={() => setSkills(skills.includes(s.id) ? skills.filter((x) => x !== s.id) : [...skills, s.id])}>{s.label}</button>)}</div>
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
            setText(''); setSkills([]); setMsg('Uploaded. RANGE is reading the sound and the picture, and fills in the card below.')
            void readSave(id, { file: f })
          }} />
        </label>
      </div>
      {msg && <div className="small" style={{ color: 'var(--ochre)' }}>{msg}</div>}
      <p className="small" style={{ margin: 0 }}>RANGE reads YouTube videos and web pages from the link. It can’t open Instagram or TikTok: on the phone, screen-record the post and share the recording to RANGE. On the laptop, tap <b>Listen while it plays</b> on its card. Uploaded files stay on this device.</p>
    </form>
  )
}

function SaveCard({ s }: { s: Save }) {
  const e = parseEmbed(s.url)
  const [play, setPlay] = useState(false)
  const [edit, setEdit] = useState(false)
  const [showText, setShowText] = useState(false)
  const player = useRef<HTMLDivElement>(null)
  const board = useLiveQuery(async () => s.idea === undefined ? undefined : await db.ideas.get(s.idea), [s.idea])
  const tried = s.tried.length
  const media = useObjectUrl(s.media)
  const l = useLearn(s, () => player.current)
  const closed = e?.platform === 'instagram' ? 'Instagram' : e?.platform === 'tiktok' ? 'TikTok' : ''
  const steps = stepsOf(s)
  // Read from its link: no need to listen to it or upload it as well.
  const opened = !!s.lesson && !s.media && (e?.platform === 'youtube' || e?.platform === 'link')
  const remove = async () => { l.cancel(); await db.saves.delete(s.id!); toast('Removed from the library', () => db.saves.put(s)) }
  return (
    <Tilt className="card cut" max={2} style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {l.listening && (
        <div className="row" style={{ gap: 10, padding: '10px var(--card-pad)', background: 'rgba(232,80,60,.14)', borderBottom: '1px solid rgba(232,80,60,.4)', position: 'sticky', top: 0, zIndex: 2 }}>
          <span className="rec" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', display: 'block', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 14, lineHeight: 1.35 }}>{l.source === 'tab' ? 'Listening and watching' : l.watching ? 'Watching, and listening through the mic' : 'Listening through the mic'}, {l.clock}. {l.source === 'tab' ? 'Play the video.' : 'Play the video out loud.'}</span>
          <button className="btn sm" style={{ borderColor: 'var(--red)', color: 'var(--bone)' }} onClick={l.stop}><Icon name="stop" size={14} />Stop</button>
        </div>
      )}
      <div ref={player}>
        {media && (play || !e)
          ? <video src={media} controls playsInline poster={s.poster ?? s.thumb} style={{ width: '100%', maxHeight: 520, display: 'block', background: '#000' }} />
          : (play || l.listening) && e?.src && navigator.onLine
          ? <iframe src={e.src} title={e.label} height={e.height} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ width: '100%', border: 0, display: 'block', background: '#101012' }} />
          : <button onClick={() => e?.src || media ? setPlay(true) : s.url && window.open(s.url, '_blank', 'noopener')} className={`refthumb ${e ? TILE[e.platform] ?? '' : ''}`} style={{ width: '100%', height: 150, border: 0, cursor: 'pointer' }} aria-label={e?.src || media ? 'Play here' : 'Open'}>
              {(s.thumb || s.poster) && <img src={s.thumb || s.poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(ev) => { (ev.target as HTMLImageElement).style.display = 'none' }} />}
              <b style={{ fontSize: 12 }}>{e ? LABEL[e.platform] : 'VIDEO'}{s.author ? ` · ${s.author}` : ''} · {e?.src || media ? 'play here' : 'open'}</b>
            </button>}
      </div>
      {edit ? <EditSave s={s} onDone={() => setEdit(false)} /> : (
        <div style={{ padding: 'var(--card-pad)', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
          {!!s.skills.length && <div className="chips" style={{ gap: 6 }}>{s.skills.map((k) => <span key={k} className="sizechip">{SKILL_LABEL[k] ?? k}</span>)}</div>}
          <div style={{ fontSize: 16, lineHeight: 1.35, fontWeight: 600, color: 'var(--sand2)', overflowWrap: 'anywhere' }}>{s.title || s.note || e?.label || 'Saved video'}</div>
          {s.tip && <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Icon name="spark" size={14} color="var(--ochre)" /><span className="small" style={{ color: 'var(--ochre)' }}>{s.tip}</span></div>}
          {steps.length ? <ol className="steps">{steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
            : s.lesson && <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.5, color: 'var(--muted)' }}>{s.lesson}</p>}
          {s.note && s.title && <p className="small" style={{ margin: 0 }}>Your note: {s.note}</p>}
          {board && <a className="textbtn quiet" style={{ alignSelf: 'flex-start' }} href={`#/ideas/${board.id}`}>On the board: {board.title}</a>}
          {!!s.transcript && (showText
            ? <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5, color: 'var(--dim)', maxHeight: 260, overflow: 'auto', background: 'rgba(0,0,0,.25)', padding: 12 }}>{s.transcript}</div>
            : <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setShowText(true)}>Show transcript</button>)}
          {l.status ? <p role="status" className="small" style={{ margin: 0, color: l.error ? 'var(--orange)' : 'var(--ochre)' }}>{l.busy && <span className="rec" aria-hidden="true">● </span>}{l.status}</p>
            : closed && !s.lesson && !l.listening && <p className="small" style={{ margin: 0 }}>{canShareTabAudio() ? `RANGE can’t open ${closed} from a link. Listen while it plays, and it writes the steps.` : `RANGE can’t open ${closed} from a link. Screen-record the post and share the recording to RANGE, and it writes the steps.`}</p>}
          {!l.listening && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => setEdit(true)} disabled={l.busy}>Edit</button>
              {(e?.platform === 'youtube' && e.src || e?.platform === 'link') && !s.media && <button className="btn sm" onClick={() => readSave(s.id!)} disabled={l.busy}>{s.lesson ? 'Read again' : 'Read it'}</button>}
              {s.media && <button className="btn sm" onClick={() => readSave(s.id!, { file: s.media })} disabled={l.busy}>{s.lesson ? 'Read again' : 'Read it'}</button>}
              {e?.src && !opened && <button className="btn sm" onClick={() => { setPlay(true); l.listen() }} disabled={l.busy}><Icon name="mic" size={15} />{s.transcript !== undefined ? 'Listen again' : 'Listen while it plays'}</button>}
              {!opened && <label className="btn sm" style={{ cursor: l.busy ? 'default' : 'pointer', opacity: l.busy ? .55 : 1 }}>
                <Icon name="plus" size={15} />{s.media ? 'Replace the file' : 'Upload the video'}
                <input type="file" accept="video/*,audio/*" hidden disabled={l.busy} onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) l.upload(f) }} />
              </label>}
            </div>
          )}
          <div className="row" style={{ gap: 8, marginTop: 'auto', paddingTop: 8 }}>
            <button className="btn sm ochre" onClick={() => { vibrate([20, 30, 20]); markTried(s.id!) }}><Icon name="check" size={15} />{tried ? `Tried ×${tried}` : 'I tried it'}</button>
            {s.url && <a className="btn sm" href={s.url} target="_blank" rel="noopener noreferrer">Open<Icon name="arrow" size={14} /></a>}
            {s.media && <button className="textbtn quiet" title={`${(s.media.size / 1048576).toFixed(0)} MB on this device`} onClick={() => db.saves.update(s.id!, { media: undefined, mediaName: undefined })}>Free {(s.media.size / 1048576).toFixed(s.media.size < 10485760 ? 1 : 0)} MB</button>}
            <button className="iconbtn" style={{ marginLeft: 'auto' }} aria-label="Remove from library" onClick={remove}><Icon name="x" size={16} /></button>
          </div>
        </div>
      )}
    </Tilt>
  )
}

/** Everything RANGE fills in, to put right. What you change stays yours: reading it again leaves that alone. Emptying a box hands it back. */
function EditSave({ s, onDone }: { s: Save; onDone: () => void }) {
  // What was there when you opened it, so something RANGE fills in meanwhile isn't taken for your change.
  const [was] = useState(s)
  const [title, setTitle] = useState(s.title)
  const [note, setNote] = useState(s.note)
  const [lesson, setLesson] = useState(s.lesson ?? '')
  const [skills, setSkills] = useState(s.skills)
  const [idea, setIdea] = useState(s.idea)
  const boards = useLiveQuery(() => db.ideas.filter((i) => i.status !== 'done' || i.id === was.idea).toArray(), []) ?? []
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const now = await db.saves.get(s.id!)
    if (!now) return onDone()
    const mine = new Set<SaveField>(now.mine), patch: Partial<Save> = {}
    const words = (k: 'title' | 'lesson', v: string) => { if (v.trim() !== (was[k] ?? '')) { patch[k] = v.trim() || (k === 'title' ? '' : undefined); if (v.trim()) mine.add(k); else mine.delete(k) } }
    words('title', title); words('lesson', lesson)
    if (skills.join() !== was.skills.join()) { patch.skills = skills; patch.autoSkills = undefined; if (skills.length) mine.add('skills'); else mine.delete('skills') }
    if (idea !== was.idea) { patch.idea = idea; mine.add('idea') }
    const said = note.trim() !== was.note
    if (said) patch.note = note.trim()
    if (patch.lesson && !stepsOf(was).length && stepsOf({ lesson: patch.lesson }).length) patch.readAt = Date.now()
    await db.saves.update(s.id!, { ...patch, mine: mine.size ? [...mine] : undefined })
    onDone()
    // Your note is what there is to go on for a post RANGE can't open, so a new one is worth another look.
    if (said && note.trim() && !lesson.trim() && !now.media) void readSave(s.id!)
  }
  return (
    <form onSubmit={save} className="stack" style={{ padding: 'var(--card-pad)', gap: 14 }}>
      <label className="field"><span className="label">Title</span><input className="input" autoFocus value={title} onChange={(ev) => setTitle(ev.target.value)} /></label>
      <label className="field"><span className="label">Why you saved it</span><input className="input" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Skin tones in Resolve" /></label>
      <label className="field"><span className="label">Steps, one per line and numbered</span><textarea className="input" rows={Math.min(10, Math.max(3, lesson.split('\n').length + 1))} style={{ resize: 'vertical', lineHeight: 1.45 }} value={lesson} onChange={(ev) => setLesson(ev.target.value)} placeholder={'1. Pound dribble low, ten each hand\n2. Cross over at the knee'} /></label>
      <div className="field"><span className="label">Skills</span>
        <div className="chips" style={{ gap: 6 }}>{SKILLS.map((k) => <button type="button" key={k.id} aria-pressed={skills.includes(k.id)} className={`chip${skills.includes(k.id) ? ' on' : ''}`} onClick={() => setSkills(skills.includes(k.id) ? skills.filter((x) => x !== k.id) : [...skills, k.id])}>{k.label}</button>)}</div>
      </div>
      {!!boards.length && <label className="field"><span className="label">Idea board</span>
        <select className="input" value={idea ?? ''} onChange={(ev) => setIdea(ev.target.value ? Number(ev.target.value) : undefined)}>
          <option value="">None</option>{boards.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
      </label>}
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save</button></div>
    </form>
  )
}

function useObjectUrl(b?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => { if (!b) { setUrl(undefined); return } const u = URL.createObjectURL(b); setUrl(u); return () => URL.revokeObjectURL(u) }, [b])
  return url
}

/** Upload, listen and read for one save, with a status line. `el` = the player, so stills hold the video and nothing else. */
function useLearn(s: Save, el: () => Element | null) {
  useSyncExternalStore(subscribeReads, readsVersion)
  const reading = readState(s.id!)
  const [fault, setFault] = useState('')
  const [starting, setStarting] = useState(false)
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
  const free = () => !working.current && !recRef.current && !readState(s.id!)?.busy
  const upload = async (f: File) => {
    if (!free()) return
    setFault('')
    if (f.size > MAX_FILE_MB * 1048576) return setFault(`That file is over ${MAX_FILE_MB} MB. Trim it or upload a shorter clip.`)
    try { await db.saves.update(s.id!, { media: f, mediaName: f.name, poster: undefined, todo: 2 }) }
    catch { return setFault('There isn’t room on this device for that file. Free some space or upload a shorter clip.') }
    void readSave(s.id!, { file: f })
  }
  const listen = async () => {
    if (!free()) return
    working.current = true; setStarting(true); setFault('')
    try {
      const r = await startRecording(true, el, () => void stop())
      if (!alive.current) { r.cancel(); return }
      recRef.current = r; setSecs(0); setRec(r)
    } catch { setFault('Couldn’t use the microphone. Allow it in the browser’s site settings.') }
    finally { working.current = false; setStarting(false) }
  }
  const stop = async () => {
    const r = recRef.current
    if (!r) return
    recRef.current = null; setRec(null)
    const { sound, stills } = await r.stop()
    const heard = sound.size >= 2000
    if (!heard && !stills.length) return setFault('Nothing was recorded. Play the video while RANGE listens.')
    void readSave(s.id!, { sound: heard ? sound : undefined, stills })
  }
  const cancel = () => { recRef.current?.cancel(); recRef.current = null; setRec(null) }
  const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
  return { busy: starting || !!reading?.busy, status: fault || reading?.text || '', error: !!fault || !!reading?.error, listening: !!rec, source: rec?.source, watching: !!rec?.watching, clock, listen, stop, upload, cancel }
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
