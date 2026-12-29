import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { vibrate, ymd } from '../lib'
import { findLinks, parseEmbed } from '../embed'
import { addRefs, createIdea, ideaFromText } from '../ideas'
import { MAX_FILE_MB } from '../listen'
import { shortDay } from '../life'
import { readSave } from '../read'
import type { Shared } from '../shared'
import { saveFile, saveLink, SKILLS, withFile } from '../skills'
import { Check } from '../ui/bits'
import { Sheet } from '../ui/sheet'
import { toast } from '../ui/toast'

type Dest = { kind: 'library' } | { kind: 'board'; id: number } | { kind: 'new' } | { kind: 'save'; id: number }

export default function ShareSheet({ shared, onClose }: { shared: Shared; onClose: () => void }) {
  if (shared.lost) return <Sheet title="Keep this" onClose={onClose}><p className="body">The video didn’t reach RANGE. The phone may be low on space, or the file too big. Trim it and share it again, or upload it in Studio, under Skills.</p><button onClick={onClose} className="btn">OK</button></Sheet>
  return shared.files.length ? <ShareFiles files={shared.files} text={shared.text} onClose={onClose} /> : <ShareLinks text={shared.text} onClose={onClose} />
}

const openBoards = () => db.ideas.filter((i) => i.status !== 'done').toArray().then((l) => l.sort((a, b) => Number(b.spotlight) - Number(a.spotlight)).slice(0, 4))

function Options({ list, value, onPick }: { list: { d: Dest; label: string; sub: string }[]; value: Dest; onPick: (d: Dest) => void }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      {list.map(({ d, label, sub }) => {
        const key = JSON.stringify(d), on = key === JSON.stringify(value)
        return (
          <button key={key} type="button" onClick={() => onPick(d)} aria-pressed={on} className="row" style={{ gap: 12, padding: '12px 14px', border: `1px solid ${on ? '#6B7079' : 'var(--edge)'}`, background: on ? 'var(--panel2)' : 'transparent', textAlign: 'left' }}>
            <Check on={on} />
            <span className="stack" style={{ gap: 2, minWidth: 0 }}><span style={{ fontSize: 16, fontWeight: 650, overflowWrap: 'anywhere' }}>{label}</span><span className="small">{sub}</span></span>
          </button>
        )
      })}
    </div>
  )
}

const SkillChips = ({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) => (
  <div className="field"><span className="label">Skill, if you want to pick it yourself</span>
    <div className="chips">{SKILLS.map((s) => <button type="button" key={s.id} aria-pressed={value.includes(s.id)} className={`chip${value.includes(s.id) ? ' on' : ''}`} onClick={() => onChange(value.includes(s.id) ? value.filter((x) => x !== s.id) : [...value, s.id])}>{s.label}</button>)}</div>
  </div>
)

/** A video shared from the gallery, usually a screen recording of a reel: kept in the library and read, or added to the link it's of. */
function ShareFiles({ files, text, onClose }: { files: File[]; text: string; onClose: () => void }) {
  const boards = useLiveQuery(openBoards, [])
  // Instagram and TikTok posts RANGE couldn't open: this may be the recording of one.
  const posts = useLiveQuery(() => db.saves.orderBy('createdAt').reverse().filter((s) => !s.lesson && !s.media && ['instagram', 'tiktok'].includes(parseEmbed(s.url)?.platform ?? '')).limit(3).toArray(), [])
  const [dest, setDest] = useState<Dest>({ kind: 'library' })
  const [note, setNote] = useState(() => findLinks(text).reduce((t, l) => t.replace(l, ''), text).replace(/\s+/g, ' ').trim().slice(0, 300))
  const [skills, setSkills] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [src, setSrc] = useState('')
  const kept = useRef<[number, File][]>([])
  const [some, setSome] = useState(false)
  useEffect(() => { const u = URL.createObjectURL(files[0]); setSrc(u); return () => URL.revokeObjectURL(u) }, [files])
  const big = files.find((f) => f.size > MAX_FILE_MB * 1048576)
  const save = async () => {
    setBusy(true); setErr('')
    // Trying again after running out of room carries on from the files already kept.
    const ids = kept.current
    try {
      for (const f of files.slice(ids.length)) {
        if (dest.kind === 'save') {
          const s = await db.saves.get(dest.id)
          await db.saves.update(dest.id, { ...withFile(s, f), ...(note.trim() && s && !s.note.includes(note.trim()) && { note: [s.note, note.trim()].filter(Boolean).join(' · ') }) })
          ids.push([dest.id, f])
        } else ids.push([await saveFile(f, note.trim(), skills, dest.kind === 'board' ? dest.id : undefined), f])
      }
    } catch {
      setBusy(false); setSome(!!ids.length)
      setErr(ids.length ? `${ids.length} of ${files.length} are saved. There isn’t room on this device for the rest. Free some space, then tap Save again.` : 'There isn’t room on this device for that file. Free some space, or trim it and share it again.')
      return
    }
    vibrate([30, 40, 30]); toast('Saved. RANGE is reading it now.'); onClose()
    for (const [id, f] of ids) void readSave(id, { file: f }).then(async (r) => { const s = await db.saves.get(id); toast(r.error ?? `Read “${s?.title || 'your video'}”. It’s in Studio, under Skills.`) })
  }
  const list = [
    { d: { kind: 'library' } as Dest, label: 'Skill library', sub: files.length > 1 ? `${files.length} new cards` : 'A new card, with the steps written out.' },
    ...(files.length === 1 ? posts ?? [] : []).map((s) => ({ d: { kind: 'save', id: s.id! } as Dest, label: s.title || s.note || parseEmbed(s.url)!.label, sub: `${parseEmbed(s.url)!.label} you saved ${ymd(new Date(s.createdAt)) === ymd() ? 'today' : `on ${shortDay(ymd(new Date(s.createdAt)))}`}. This fills in its steps.` })),
    ...(boards ?? []).slice(0, 2).map((b) => ({ d: { kind: 'board', id: b.id! } as Dest, label: `Board: ${b.title}`, sub: 'In the library, and on this board.' })),
  ]
  return (
    <Sheet title={files.length > 1 ? `Keep these ${files.length}` : 'Keep this video'} onClose={onClose}>
      {files[0].type.startsWith('audio') ? <audio src={src || undefined} controls style={{ width: '100%' }} /> : <video src={src || undefined} controls muted playsInline preload="metadata" style={{ width: '100%', maxHeight: 220, background: '#000', display: 'block' }} />}
      {big ? <><p role="alert" className="body">That file is over {MAX_FILE_MB} MB. Trim it to the part you want in your gallery, then share it again.</p><button onClick={onClose} className="btn">OK</button></> : <>
        <label className="field"><span className="label">What’s in it?</span>
          <input className="input" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Between-the-legs into a pull-up" />
          <span className="small">RANGE listens, and looks at a picture every couple of seconds. Quick moves can fall in between, so a few words help.</span>
        </label>
        {/* Once some are kept, the rest go to the same place. */}
        <Options list={some ? list.filter(({ d }) => JSON.stringify(d) === JSON.stringify(dest)) : list} value={dest} onPick={setDest} />
        {dest.kind !== 'save' && <SkillChips value={skills} onChange={setSkills} />}
        {err && <p role="alert" className="small" style={{ color: 'var(--orange)', margin: 0 }}>{err}</p>}
        <button onClick={save} disabled={busy} className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }}>Save</button>
      </>}
    </Sheet>
  )
}

/**
 * Where a shared reel, TikTok or pin should go: the skill library (to learn from), the
 * moodboard of a board you're working on, or a new board spotlit on Today.
 */
function ShareLinks({ text, onClose }: { text: string; onClose: () => void }) {
  const links = findLinks(text)
  const words = links.reduce((t, l) => t.replace(l, ''), text).replace(/\s+/g, ' ').trim()
  const boards = useLiveQuery(openBoards, [])
  const learnish = /tutorial|tips?\b|how to|drill|resolve|photoshop|lightroom|premiere|settings|guide|lesson|trick/i.test(text)
  const [dest, setDest] = useState<Dest>({ kind: 'library' })
  const [note, setNote] = useState('')
  // Picked here means yours: RANGE's own guess comes later, once it has read the link.
  const [skills, setSkills] = useState<string[]>([])
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    if (touched || !boards) return
    const spot = boards.find((b) => b.spotlight)
    if (!learnish && spot) setDest({ kind: 'board', id: spot.id! })
  }, [boards, learnish, touched])
  const save = async () => {
    const why = [note.trim(), words].filter(Boolean).join(' · ').slice(0, 300)
    if (dest.kind === 'library') for (const l of links) await saveLink(l, why, skills.length ? skills : undefined)
    if (dest.kind === 'board') await addRefs(dest.id, links, note.trim())
    if (dest.kind === 'new') {
      const { title } = ideaFromText(note.trim() || words || 'Shared idea')
      const id = await createIdea({ title, brief: words, links, spotlight: true })
      location.hash = `#/ideas/${id}`
    }
    vibrate([30, 40, 30]); toast(dest.kind === 'library' ? 'Saved to the skill library. RANGE is reading it.' : 'Added to the board'); onClose()
  }
  const list = [
    { d: { kind: 'library' } as Dest, label: 'Skill library', sub: 'A tutorial or tip to learn from. Suggested before shoots, edits and court.' },
    ...(boards ?? []).map((b) => ({ d: { kind: 'board', id: b.id! } as Dest, label: `Moodboard: ${b.title}`, sub: b.spotlight ? 'Spotlit on Today' : 'Idea board' })),
    { d: { kind: 'new' } as Dest, label: 'New idea board', sub: 'Starts a board with this on its moodboard, spotlit on Today.' },
  ]
  const e = links[0] ? parseEmbed(links[0]) : null
  const closed = e?.platform === 'instagram' ? 'Instagram' : e?.platform === 'tiktok' ? 'TikTok' : ''
  return (
    <Sheet title="Keep this" onClose={onClose}>
        {links.length ? (
          <>
            <div className="small" style={{ wordBreak: 'break-all' }}>{e?.label ?? 'Link'} · {links[0]}{links.length > 1 ? ` + ${links.length - 1} more` : ''}</div>
            <label className="field"><span className="label">What’s it for? RANGE uses this to suggest it later</span>
              <input className="input" autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} placeholder={learnish ? 'Skin tones in Resolve' : 'Postcard freeze-frame look'} />
            </label>
            <Options list={list} value={dest} onPick={(d) => { setDest(d); setTouched(true) }} />
            {dest.kind === 'library' && closed && <p className="small" style={{ margin: 0 }}>RANGE can’t open {closed} from a link, so it goes by your words. For the steps, screen-record the post and share the recording to RANGE.</p>}
            {dest.kind === 'library' && <SkillChips value={skills} onChange={setSkills} />}
            <button onClick={save} className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }}>Save</button>
          </>
        ) : (
          <>
            <p className="body">That share had no link in it. Copy the post's link instead and paste it in Capture or on a board.</p>
            <button onClick={onClose} className="btn">OK</button>
          </>
        )}
    </Sheet>
  )
}
