import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { vibrate } from '../lib'
import { findLinks, parseEmbed } from '../embed'
import { addRefs, createIdea, ideaFromText } from '../ideas'
import { saveLink, SKILLS, tagSkills } from '../skills'
import { Check } from '../ui/bits'
import { Sheet } from '../ui/sheet'
import { toast } from '../ui/toast'

/** What another app shared to RANGE (Android share sheet), read once from the start-up address. */
export function readShare() {
  const q = new URLSearchParams(location.search)
  const parts = ['share_title', 'share_text', 'share_url'].map((k) => q.get(k) ?? '').filter(Boolean)
  if (!parts.length) return null
  history.replaceState(null, '', `/${location.hash || '#/today'}`)
  return parts.join('\n')
}

type Dest = { kind: 'library' } | { kind: 'board'; id: number } | { kind: 'new' }

/**
 * Where a shared reel, TikTok or pin should go: the skill library (to learn from), the
 * moodboard of a board you're working on, or a new board spotlit on Today.
 */
export default function ShareSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const links = findLinks(text)
  const words = links.reduce((t, l) => t.replace(l, ''), text).replace(/\s+/g, ' ').trim()
  const boards = useLiveQuery(() => db.ideas.filter((i) => i.status !== 'done').toArray().then((l) => l.sort((a, b) => Number(b.spotlight) - Number(a.spotlight)).slice(0, 4)), [])
  const learnish = /tutorial|tips?\b|how to|drill|resolve|photoshop|lightroom|premiere|settings|guide|lesson|trick/i.test(text)
  const [dest, setDest] = useState<Dest>({ kind: 'library' })
  const [note, setNote] = useState('')
  const [skills, setSkills] = useState<string[]>(() => tagSkills(text))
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
    vibrate([30, 40, 30]); toast(dest.kind === 'library' ? 'Saved to the skill library' : 'Added to the board'); onClose()
  }
  const opt = (d: Dest, label: string, sub: string) => {
    const on = JSON.stringify(d) === JSON.stringify(dest)
    return (
      <button type="button" onClick={() => { setDest(d); setTouched(true) }} aria-pressed={on} className="row" style={{ gap: 12, padding: '12px 14px', border: `1px solid ${on ? '#6B7079' : 'var(--edge)'}`, background: on ? 'var(--panel2)' : 'transparent', textAlign: 'left' }}>
        <Check on={on} />
        <span className="stack" style={{ gap: 2, minWidth: 0 }}><span style={{ fontSize: 16, fontWeight: 650 }}>{label}</span><span className="small">{sub}</span></span>
      </button>
    )
  }
  const e = links[0] ? parseEmbed(links[0]) : null
  return (
    <Sheet title="Keep this" onClose={onClose}>
        {links.length ? (
          <>
            <div className="small" style={{ wordBreak: 'break-all' }}>{e?.label ?? 'Link'} · {links[0]}{links.length > 1 ? ` + ${links.length - 1} more` : ''}</div>
            <label className="field"><span className="label">What’s it for? RANGE uses this to suggest it later</span>
              <input className="input" autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} placeholder={learnish ? 'Skin tones in Resolve' : 'Postcard freeze-frame look'} />
            </label>
            <div className="stack" style={{ gap: 8 }}>
              {opt({ kind: 'library' }, 'Skill library', 'A tutorial or tip to learn from. Suggested before shoots, edits and court.')}
              {boards?.map((b) => opt({ kind: 'board', id: b.id! }, `Moodboard: ${b.title}`, b.spotlight ? 'Spotlit on Today' : 'Idea board'))}
              {opt({ kind: 'new' }, 'New idea board', 'Starts a board with this on its moodboard, spotlit on Today.')}
            </div>
            {dest.kind === 'library' && <div className="chips">{SKILLS.map((s) => <button type="button" key={s.id} className={`chip${skills.includes(s.id) ? ' on' : ''}`} onClick={() => setSkills(skills.includes(s.id) ? skills.filter((x) => x !== s.id) : [...skills, s.id])}>{s.label}</button>)}</div>}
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
