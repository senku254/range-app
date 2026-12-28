import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { aiErrorText, transcribe } from '../ai'
import { ENTRY_LABEL, entryNote, entryTitle, readCapture, readEntry, retype, saveEntries, TRAIN_LABEL, type Entry, type EntryType, type Saved } from '../capture'
import { db, type TrainKind } from '../db'
import { findLinks } from '../embed'
import { vibrate, ymd } from '../lib'
import { getPayeeCats, isMpesa, weekWarningLine, weekWarningNow } from '../money'
import { Check, Icon } from '../ui/bits'
import { Sheet } from '../ui/sheet'
import { toast } from '../ui/toast'
import { openMoneyLog } from './MoneyLog'

/** A note from the inbox to sort: saving it replaces the note. */
export interface SortInit { id: number; text: string }

const ICON: Record<EntryType, string> = { TASK: 'today', MONEY: 'money', INCOME: 'money', TRAINING: 'you', IDEA: 'idea', SAVE: 'book', NOTE: 'book' }
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const word = (n: number) => COUNT[n] ?? String(n)
/** What still has to be filled in before an entry can be saved. */
const gap = (e: Entry) => (e.type === 'MONEY' || e.type === 'INCOME') && !(e.amount > 0) ? 'Add an amount' : e.type === 'TRAINING' && !(e.minutes > 0) ? 'Add the minutes' : e.type !== 'MONEY' && e.type !== 'INCOME' && e.type !== 'TRAINING' && !e.text.trim() ? 'Add a few words' : ''

/**
 * Capture: type or say it. One clear thing saves straight away with an Undo; several things,
 * or one RANGE isn't sure about, get a quick check first.
 */
export default function CaptureSheet({ onClose, sort }: { onClose: () => void; sort?: SortInit }) {
  const [text, setText] = useState(sort?.text ?? '')
  const [entries, setEntries] = useState<Entry[] | null>(() => sort ? readCapture(sort.text) : null)
  const [open, setOpen] = useState<number | null>(entries?.length === 1 ? entries[0].id : null)
  const [spot, setSpot] = useState(false)
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [audio, setAudio] = useState<Blob>()
  const [secs, setSecs] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const cats = useLiveQuery(() => getPayeeCats(), [])
  const chunks = useRef<Blob[]>([])
  const started = useRef(0)
  const pending = useRef<Promise<string> | null>(null)
  const saving = useRef(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => { if (!rec) return; const t = setInterval(() => setSecs(Math.round((Date.now() - started.current) / 1000)), 250); return () => { clearInterval(t); if (rec.state !== 'inactive') rec.stop() } }, [rec])

  const mpesa = isMpesa(text)
  const read = useMemo(() => mpesa ? [] : readCapture(text), [text, mpesa])
  const lone = read.length === 1 ? read[0] : undefined

  const toggleRec = async () => {
    setErr('')
    if (rec) { rec.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      chunks.current = []
      mr.ondataavailable = (e) => chunks.current.push(e.data)
      mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); if (!live.current) return; const b = new Blob(chunks.current, { type: mr.mimeType }); setAudio(b); setRec(null); vibrate(20); autoTranscribe(b) }
      started.current = Date.now(); setSecs(0); mr.start(); setRec(mr); vibrate(30)
    } catch { setErr('RANGE can’t use the microphone. Allow it in your browser’s site settings.') }
  }
  // Fills the text box from the voice note when a Gemini key is set and the phone is online.
  const autoTranscribe = async (b: Blob) => {
    if (!navigator.onLine) return
    setBusy(true)
    try {
      pending.current = transcribe(b)
      const t = await pending.current
      if (t) setText((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t))
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      if (m !== 'NO_KEY' && m !== 'OFFLINE') setErr(aiErrorText(e))
    } finally { setBusy(false) }
  }

  const commit = async (list: Entry[]) => {
    if (saving.current) return
    saving.current = true
    // Money in needs to know where it came from, so the money sheet opens for it. A second one waits in the inbox.
    const income = list.find((e) => e.type === 'INCOME')
    const rest = list.filter((e) => e !== income).map((e): Entry => e.type === 'INCOME' ? { ...e, type: 'NOTE', text: e.raw } : e)
    const old = sort ? await db.captures.get(sort.id) : undefined
    const blob = audio ?? old?.audio
    let saved: Saved
    try { saved = await saveEntries(rest, blob ? { audio: blob, secs: audio ? secs : old?.durationSec ?? 0 } : undefined) }
    catch { saving.current = false; setErr('That didn’t save, and nothing was kept. Your words are still here, so try again.'); return }
    if (sort && rest.length) await db.captures.delete(sort.id)
    // Saved before the words came back: they land on the note when they arrive.
    if (audio && busy && pending.current && saved.captureIds.length) pending.current.then(async (t) => {
      const c = t ? await db.captures.get(saved.captureIds[0]) : undefined
      if (c) await db.captures.update(c.id!, { text: c.text ? `${c.text}\n${t}` : t })
    }).catch(() => {})
    vibrate([30, 40, 30])
    onClose()
    if (rest.length) {
      const e = rest[0]
      const undo = async () => { await saved.undo(); if (old) await db.captures.put(old) }
      const warn = rest.some((x) => x.type === 'MONEY') ? await weekWarningNow().catch(() => null) : null
      toast((rest.length > 1 ? `${word(rest.length)} things saved` : e.type === 'NOTE' ? 'Saved to the inbox' : e.type === 'IDEA' ? (e.spotlight ? 'Idea saved, and spotlit on Today' : 'Idea saved') : e.type === 'SAVE' ? 'Saved to the skill library' : e.type === 'TASK' ? `Task saved for ${entryNote(e).replace('Task for ', '')}` : `${entryTitle(e)}. Saved`) + (warn ? `. ${weekWarningLine(warn)}` : ''), undo)
    }
    if (income) openMoneyLog({ mode: 'income', amount: income.amount, note: income.text, captureId: rest.length ? undefined : sort?.id })
  }

  const save = async () => {
    if (rec) { rec.stop(); return }
    if (!text.trim()) {
      if (!audio) return
      return commit([{ ...readEntry(''), type: 'NOTE', text: '' }])
    }
    // M-Pesa texts get the same check as a shared text: pick the pot for savings, skip ones already logged.
    if (mpesa) { onClose(); openMoneyLog({ mode: 'mpesa', text }); return }
    if (lone?.sure && !gap(lone)) return commit([{ ...lone, spotlight: lone.type === 'IDEA' && spot }])
    setEntries(read.map((e) => ({ ...e, spotlight: e.type === 'IDEA' && spot })))
    if (read.length === 1) setOpen(read[0].id)
  }

  if (entries) {
    const n = entries.length
    const missing = entries.map(gap).find(Boolean)
    const set = (id: number, e: Entry) => setEntries(entries.map((x) => x.id === id ? e : x))
    return (
      <Sheet title={n === 1 ? 'What is this?' : `${word(n)} things. Right?`} onClose={onClose} tall>
        <p style={{ margin: 0, fontSize: 17, lineHeight: 1.45, color: 'var(--muted)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} className="panel cap-words">{text.trim()}</p>
        <div className="items">
          {entries.map((e) => (
            <div key={e.id}>
              <div className="row" style={{ minHeight: 72, gap: 4 }}>
                <button className="row" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)} style={{ flex: 1, minWidth: 0, minHeight: 72, gap: 14, padding: 0, border: 0, background: 'transparent', textAlign: 'left' }}>
                  <Icon name={ICON[e.type]} size={22} color="var(--ochre)" />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 17, fontWeight: 600, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{entryTitle(e) || 'Untitled'}</span>
                    <span className="small" style={gap(e) ? { color: '#FF9A52' } : undefined}>{gap(e) || entryNote(e, ymd(), cats)}</span>
                  </span>
                </button>
                {n > 1 && <button className="iconbtn" aria-label={`Remove ${entryTitle(e)}`} onClick={() => setEntries(entries.filter((x) => x.id !== e.id))}><Icon name="x" size={18} /></button>}
              </div>
              {open === e.id && <Edit e={e} onChange={(x) => set(e.id, x)} />}
            </div>
          ))}
        </div>
        {n > 1 && <button className="textbtn" style={{ alignSelf: 'flex-start' }} onClick={() => { const one = { ...readEntry(text), text: text.trim(), type: 'NOTE' as const, sure: false }; setEntries([one]); setOpen(one.id) }}>Keep it as one thing</button>}
        {err && <div role="alert" style={{ color: '#FF9A52', fontSize: 15 }}>{err}</div>}
        <div className="row" style={{ gap: 12, marginTop: 'auto', position: 'sticky', bottom: 0, background: '#121214', paddingTop: 8 }}>
          {!sort && <button className="btn lg" style={{ flex: '0 0 auto', padding: '0 16px', fontSize: 15 }} onClick={() => { setEntries(null); setOpen(null) }}>Edit words</button>}
          <button className="btn primary lg cut stamp" style={{ flex: '1 1 0', minWidth: 0, padding: '0 10px', fontSize: 16 }} disabled={!!missing} onClick={() => commit(entries)}>{n === 1 ? 'Save it' : n === 2 ? 'Save both' : `Save all ${word(n).toLowerCase()}`}</button>
        </div>
      </Sheet>
    )
  }

  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const hint = mpesa ? 'An M-Pesa text. Save opens the check for it.'
    : read.length > 1 ? `${word(read.length)} things. You’ll check them next.`
    : lone?.sure ? `${lone.type === 'MONEY' ? `KES ${lone.amount.toLocaleString('en-KE')}. ` : ''}${entryNote(lone, ymd(), cats)}` : lone ? 'Save, then say what it is.' : ''
  return (
    <Sheet title="Capture" onClose={onClose}>
      <textarea autoFocus rows={4} className="input" aria-label="What’s on your mind" style={{ resize: 'none', lineHeight: 1.45, fontSize: 17 }} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save() }} placeholder="450 lunch, gym 45 minutes, call the gear owner tomorrow" />
      <div className="between" style={{ marginTop: -6 }}>
        <span className="small" aria-live="polite" style={{ minHeight: 20, color: 'var(--muted)' }}>{rec ? `Listening, ${clock}` : busy ? 'Writing down what you said…' : hint || (audio ? `Voice note, ${clock}` : 'Type it or say it. A spend, a task, training, an idea.')}</span>
        <button onClick={toggleRec} aria-label={rec ? 'Stop recording' : 'Record a voice note'} aria-pressed={!!rec} className="btn fill" style={{ width: 56, height: 48, padding: 0, flexShrink: 0, background: rec ? 'var(--red)' : undefined }}><Icon name={rec ? 'stop' : 'mic'} size={20} sw={2} /></button>
      </div>
      {lone?.type === 'IDEA' && (
        <button type="button" onClick={() => setSpot(!spot)} aria-pressed={spot} className="item panel" style={{ padding: '10px 14px' }}>
          <Check on={spot} /><span className="t">Spotlight it on Today<span className="small" style={{ display: 'block' }}>Opens a board for it{findLinks(text).length ? ' with your links on it' : ''}.</span></span>
        </button>
      )}
      {err && <div role="alert" style={{ color: '#FF9A52', fontSize: 15 }}>{err}</div>}
      <button onClick={save} className="btn primary lg cut stamp" disabled={!text.trim() && !audio && !rec}>{rec ? 'Stop' : 'Save'}</button>
    </Sheet>
  )
}

const TYPES: EntryType[] = ['TASK', 'MONEY', 'INCOME', 'TRAINING', 'IDEA', 'NOTE']
function Edit({ e, onChange }: { e: Entry; onChange: (e: Entry) => void }) {
  const types = findLinks(e.raw).length ? [...TYPES, 'SAVE' as const] : TYPES
  const money = e.type === 'MONEY' || e.type === 'INCOME'
  return (
    <div className="stack" style={{ gap: 12, padding: '4px 0 20px' }}>
      <div className="chips" role="group" aria-label="What it is">{types.map((t) => <button key={t} aria-pressed={e.type === t} className={`chip${e.type === t ? ' on' : ''}`} onClick={() => onChange({ ...retype(e, t), date: e.date, spotlight: t === 'IDEA' && e.spotlight })}>{ENTRY_LABEL[t]}</button>)}</div>
      {e.type === 'TRAINING'
        ? <div className="chips" role="group" aria-label="Kind of training">{(Object.keys(TRAIN_LABEL) as TrainKind[]).map((k) => <button key={k} aria-pressed={e.train === k} className={`chip${e.train === k ? ' on' : ''}`} onClick={() => onChange({ ...e, train: k })}>{TRAIN_LABEL[k]}</button>)}</div>
        : <label className="field"><span className="label">{e.type === 'MONEY' ? 'What or where' : e.type === 'INCOME' ? 'From' : 'Words'}</span><input className="input" value={e.text} onChange={(x) => onChange({ ...e, text: x.target.value })} /></label>}
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
        {money && <label className="field" style={{ flex: 1 }}><span className="label">Amount, KES</span><input className="input" inputMode="numeric" value={e.amount || ''} onChange={(x) => onChange({ ...e, amount: Number(x.target.value.replace(/[^\d.]/g, '')) || 0 })} /></label>}
        {e.type === 'TRAINING' && <label className="field" style={{ flex: 1 }}><span className="label">Minutes</span><input className="input" inputMode="numeric" value={e.minutes || ''} onChange={(x) => onChange({ ...e, minutes: Number(x.target.value.replace(/\D/g, '')) || 0 })} /></label>}
        {(e.type === 'TASK' || e.type === 'MONEY' || e.type === 'TRAINING') && <label className="field" style={{ flex: 1 }}><span className="label">Day</span><input className="input" type="date" value={e.date} max={e.type === 'TASK' ? undefined : ymd()} onChange={(x) => x.target.value && onChange({ ...e, date: x.target.value })} /></label>}
      </div>
      {e.type === 'IDEA' && <button className="item" aria-pressed={e.spotlight} onClick={() => onChange({ ...e, spotlight: !e.spotlight })}><Check on={e.spotlight} /><span className="t">Spotlight it on Today</span></button>}
    </div>
  )
}
