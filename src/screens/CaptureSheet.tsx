import { useEffect, useRef, useState } from 'react'
import { db, type CaptureType } from '../db'
import { vibrate, ymd } from '../lib'
import { Icon } from '../ui/bits'
import { transcribe, aiErrorText } from '../ai'
import { createIdea, ideaFromText } from '../ideas'
import { findLinks } from '../embed'
import { saveLink } from '../skills'
import { getPayeeCats, guessCategory, importMpesa, isMpesa, parseMpesa, parseQuick, rememberPayee } from '../money'

const TYPES: CaptureType[] = ['IDEA', 'TASK', 'SHOT', 'POSTER', 'MONEY', 'NOTE']
const RULES: [RegExp, CaptureType, string][] = [
  [/instagram\.com|pinterest\.|pin\.it\/|moodboard|mood board/i, 'IDEA', 'Ideas › a new board'],
  [/poster|76ers|sixers|nba|grunge|cutout|bosslogic/i, 'POSTER', 'Studio › Notebook › Posters'],
  [/shot|frame|lens|light|grade|footage|b-?roll|dolly|shoot/i, 'SHOT', 'Studio › Notebook › Shots'],
  [/\b(kes|ksh|bob|spent|paid|bought|m-?pesa|payout|fuliza|lunch|fare|uber|boda|matatu|airtime|snacks?)\b|\b[A-Z0-9]{10}\s+confirmed/i, 'MONEY', 'Money'],
  [/call|email|send|buy|book|register|finish|fix|todo|remind/i, 'TASK', "Today's slate"],
  [/idea|what if|maybe|business|brand|range kit|clancy|concept|postcard|reel/i, 'IDEA', 'Ideas › inbox'],
]
// Money needs an amount too: "lunch with Sam" is not a spend.
const guess = (t: string) => RULES.find(([r, type]) => r.test(t) && (type !== 'MONEY' || /\d/.test(t)))

export default function CaptureSheet({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('')
  const [type, setType] = useState<CaptureType>('IDEA')
  const [touched, setTouched] = useState(false)
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [audio, setAudio] = useState<Blob>()
  const [secs, setSecs] = useState(0)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [heard, setHeard] = useState(false)
  const [spot, setSpot] = useState(false)
  const links = findLinks(text)
  const learnish = /tutorial|tips?\b|how to|drill|resolve|photoshop|lightroom|premiere|settings|lesson|trick/i.test(text)
  const [lib, setLib] = useState<boolean | null>(null)
  const toLibrary = links.length > 0 && !(type === 'IDEA' && spot) && (lib ?? learnish)
  const chunks = useRef<Blob[]>([])
  const started = useRef(0)
  const pending = useRef<Promise<string> | null>(null)
  const g = guess(text)
  useEffect(() => { if (!touched && g) setType(g[1]) }, [g, touched])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => { if (!rec) return; const t = setInterval(() => setSecs(Math.round((Date.now() - started.current) / 1000)), 250); return () => clearInterval(t) }, [rec])

  const toggleRec = async () => {
    setErr('')
    if (rec) { rec.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      chunks.current = []
      mr.ondataavailable = (e) => chunks.current.push(e.data)
      mr.onstop = () => { const b = new Blob(chunks.current, { type: mr.mimeType }); setAudio(b); stream.getTracks().forEach((t) => t.stop()); setRec(null); vibrate(20); autoTranscribe(b) }
      started.current = Date.now(); setSecs(0); mr.start(); setRec(mr); vibrate(30)
    } catch { setErr("Couldn't use the microphone. Allow it in your browser's site settings.") }
  }

  // Fills the text box from the voice note when a Gemini key is set and the phone is online.
  const autoTranscribe = async (b: Blob) => {
    if (!navigator.onLine) return
    setBusy(true)
    try {
      pending.current = transcribe(b)
      const t = await pending.current
      if (t) { setText((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t)); setHeard(true) }
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      if (m !== 'NO_KEY' && m !== 'OFFLINE') setErr(aiErrorText(e))
    } finally { setBusy(false) }
  }

  const save = async () => {
    if (rec) rec.stop()
    if (!text.trim() && !audio) return onClose()
    const isTask = type === 'TASK'
    // Money with an amount becomes a real spend (or several, from M-Pesa texts); without one it waits in the Notebook.
    const spend = type === 'MONEY' && !isMpesa(text) ? parseQuick(text) : null
    const isMoney = type === 'MONEY' && (isMpesa(text) || !!spend)
    const id = await db.captures.add({ text: text.trim(), type, audio, durationSec: audio ? secs : undefined, createdAt: Date.now(), filed: isTask || isMoney, filedTo: isTask ? 'Slate' : isMoney ? 'Money' : undefined })
    if (type === 'MONEY' && isMpesa(text)) {
      const memory = await getPayeeCats()
      await importMpesa(parseMpesa(text).map((tx) => ({ tx, as: tx.kind === 'unknown' || tx.kind === 'fuliza' || tx.kind === 'fuliza-repay' ? 'skip' : tx.kind, category: guessCategory(tx.payee, memory), source: 'other', goalId: 'kit', big: false })))
    } else if (spend) {
      const category = guessCategory(spend.note, await getPayeeCats())
      await db.money.add({ kind: 'spent', amount: spend.amount, note: spend.note, payee: spend.note || undefined, category, date: ymd(), createdAt: Date.now() })
      await rememberPayee(spend.note, category)
    }
    // Saved before the transcript came back: let it land on the capture when it arrives.
    if (audio && busy && pending.current) pending.current.then(async (t) => {
      if (!t) return
      const full = text.trim() ? `${text.trim()}\n${t}` : t
      await db.captures.update(id, { text: full })
      // A board made from the voice note gets the spoken words too, unless you've renamed it since.
      const board = boardId ? await db.ideas.get(boardId) : undefined
      if (board && board.title === 'Voice idea') { const { title, brief } = ideaFromText(full); await db.ideas.update(boardId!, { title, brief: board.brief || brief }) }
    }).catch(() => {})
    if (toLibrary) { const note = links.reduce((t, l) => t.replace(l, ''), text).trim(); for (const l of links) await saveLink(l, note) }
    const boardId = type === 'IDEA' && spot ? await createIdea({ ...ideaFromText(text.trim() || 'Voice idea'), spotlight: true, captureId: id }) : undefined
    if (isTask && text.trim()) await db.tasks.add({ title: text.trim(), tag: 'TASK', date: ymd(), done: false, createdAt: Date.now() })
    vibrate([30, 40, 30]); onClose()
  }

  const quick = type === 'MONEY' && !isMpesa(text) ? parseQuick(text) : null
  const moneyDest = type !== 'MONEY' ? null : isMpesa(text) ? `Money, from ${parseMpesa(text).length} M-Pesa text${parseMpesa(text).length === 1 ? '' : 's'}` : quick ? `Money as a KES ${quick.amount.toLocaleString('en-KE')} spend` : 'the Notebook until it has an amount'
  const bars = [8, 14, 22, 12, 28, 18, 34, 16, 26, 10, 20, 30, 14, 24, 8, 18, 12, 26, 16, 10, 22, 14]
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet rise" role="dialog" aria-modal="true" aria-label="Capture" onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 40, height: 4, background: '#3A3D42', margin: '0 auto' }} />
        <div className="between"><div className="shout" style={{ fontSize: 26 }}>Dump it.</div><button onClick={onClose} className="textbtn quiet">Close</button></div>
        <label className="stack" style={{ gap: 8 }}><span className="label">What's on your mind</span>
          <textarea autoFocus rows={4} className="input" style={{ resize: 'none', lineHeight: 1.45, fontSize: 16 }} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save() }} placeholder="Poster idea, a shot, a task, money in or out…" />
        </label>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }} role="radiogroup" aria-label="Type">
          {TYPES.map((t) => <button key={t} role="radio" aria-checked={type === t} className={`chip${type === t ? ' on' : ''}`} onClick={() => { setType(t); setTouched(true) }}>{t}</button>)}
        </div>
        {g && <div className="row" style={{ border: '1px solid var(--line)', padding: '12px 14px', alignItems: 'flex-start' }}>
          <Icon name="spark" size={16} color="var(--ochre)" sw={2} />
          <div style={{ flex: 1, fontSize: 15, lineHeight: 1.5, color: 'var(--muted)' }}>Looks like {g[1] === 'IDEA' ? 'an' : 'a'} <span style={{ color: 'var(--sand)' }}>{g[1].toLowerCase()}</span>. It'll go to <span style={{ color: 'var(--sand)' }}>{moneyDest ?? (type === g[1] ? g[2] : RULES.find((r) => r[1] === type)?.[2] ?? 'Notebook')}</span>.
            <div className="meta" style={{ marginTop: 6, fontSize: 11.5 }}>Based on your words · tap a type to change</div></div>
        </div>}
        <div className="row" style={{ height: 64, border: '1px solid var(--line)', padding: '0 10px 0 14px' }}>
          {rec && <span className="rec" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', display: 'block' }} />}
          <div className="row" style={{ flex: 1, gap: 3 }} aria-hidden="true">{bars.map((h, i) => <span key={i} style={{ width: 3, height: rec ? h : audio ? h * .6 : h * .4, background: rec ? 'var(--red)' : audio ? 'var(--ochre)' : '#3A3D42', display: 'block', transition: 'height .2s' }} />)}</div>
          <span className="mono" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{rec ? `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}` : busy ? 'TRANSCRIBING…' : audio ? `VOICE · ${secs}s${heard ? ' · TEXT ADDED' : ''}` : 'VOICE'}</span>
          <button onClick={toggleRec} aria-label={rec ? 'Stop recording' : 'Record a voice note'} style={{ width: 44, height: 44, border: 0, borderRadius: '50%', background: rec ? 'var(--red)' : '#2A2C30', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={rec ? 'stop' : 'mic'} size={18} sw={2.2} /></button>
        </div>
        {type === 'IDEA' && (
          <button type="button" onClick={() => setSpot(!spot)} aria-pressed={spot} className="row" style={{ gap: 14, padding: '12px 14px', border: `1.5px solid ${spot ? 'var(--fluoro)' : 'var(--line)'}`, background: spot ? 'rgba(228,255,26,.08)' : 'transparent', textAlign: 'left' }}>
            <span className={`check${spot ? ' on' : ''}`}>{spot && <Icon name="check" size={14} color="#0B0B0C" sw={3} />}</span>
            <span className="stack" style={{ gap: 2 }}>
              <span style={{ fontSize: 16, fontWeight: 650, color: spot ? 'var(--fluoro)' : 'var(--bone)' }}>Spotlight on Today</span>
              <span className="small">Opens an idea board for it, pinned to the top of Today. Links you paste go on its moodboard.</span>
            </span>
          </button>
        )}
        {links.length > 0 && !(type === 'IDEA' && spot) && (
          <button type="button" onClick={() => setLib(!toLibrary)} aria-pressed={toLibrary} className="row" style={{ gap: 14, padding: '12px 14px', border: `1.5px solid ${toLibrary ? 'var(--ochre)' : 'var(--line)'}`, background: toLibrary ? 'rgba(221,190,148,.08)' : 'transparent', textAlign: 'left' }}>
            <span className={`check${toLibrary ? ' on' : ''}`} style={toLibrary ? { background: 'var(--ochre)', borderColor: 'var(--ochre)' } : undefined}>{toLibrary && <Icon name="check" size={14} color="#0B0B0C" sw={3} />}</span>
            <span className="stack" style={{ gap: 2 }}>
              <span style={{ fontSize: 16, fontWeight: 650, color: toLibrary ? 'var(--ochre)' : 'var(--bone)' }}>Save the link to the skill library</span>
              <span className="small">A tutorial or tip? RANGE tags the skill and suggests it before shoots, edits and court.</span>
            </span>
          </button>
        )}
        {err && <div style={{ color: 'var(--orange)', fontSize: 15 }}>{err}</div>}
        <button onClick={save} className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }}>File it</button>
      </div>
    </div>
  )
}
