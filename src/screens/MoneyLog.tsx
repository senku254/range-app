import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { kes, vibrate, ymd } from '../lib'
import {
  CATEGORIES, DEFAULT_PLAN, SOURCES, envelope, getPayeeCats, getPlan, getPresets, guessCategory, importMpesa,
  knownCodes, parseMpesa, rememberPayee, routeIncome, txKey, type Category, type ImportRow, type Preset, type Source,
} from '../money'
import { Icon } from '../ui/bits'

export type LogMode = 'spend' | 'income' | 'move' | 'mpesa'
export interface LogInit { mode?: LogMode; text?: string; amount?: number; note?: string; category?: Category; big?: boolean; potId?: string }

/** Opens the money sheet from anywhere: Today, Money, the share sheet. */
export const openMoneyLog = (init: LogInit = {}) => dispatchEvent(new CustomEvent<LogInit>('range:money-log', { detail: init }))

/** Logs one of your one-tap spends straight away. Returns false when the preset needs an amount. */
export async function logPreset(p: Preset) {
  if (!p.amount) { openMoneyLog({ mode: 'spend', note: p.label, category: p.category }); return false }
  await db.money.add({ kind: 'spent', amount: p.amount, note: p.label, payee: p.label, category: p.category, preset: p.label, alt: p.alt, date: ymd(), createdAt: Date.now() })
  vibrate(25)
  return true
}

const num = (s: string) => Math.round(Number(s.replace(/[, ]/g, '')) || 0)
const TITLES: Record<LogMode, string> = { spend: 'Spend.', income: 'Money in.', move: 'Move it.', mpesa: 'From M-Pesa.' }

export default function MoneyLog({ init, onClose }: { init: LogInit; onClose: () => void }) {
  const [mode, setMode] = useState<LogMode>(init.mode ?? (init.text ? 'mpesa' : 'spend'))
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet rise" role="dialog" aria-modal="true" aria-label="Log money" onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 40, height: 4, background: '#3A3D42', margin: '0 auto' }} />
        <div className="between"><div className="shout" style={{ fontSize: 26 }}>{TITLES[mode]}</div><button onClick={onClose} className="textbtn quiet">Close</button></div>
        <div className="chips" role="tablist" aria-label="What kind of money">
          {([['spend', 'Spend'], ['income', 'Money in'], ['move', 'Move to a pot'], ['mpesa', 'M-Pesa text']] as const).map(([k, l]) =>
            <button key={k} role="tab" aria-selected={mode === k} className={`chip${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{l.toUpperCase()}</button>)}
        </div>
        {mode === 'spend' && <SpendForm init={init} onDone={onClose} />}
        {mode === 'income' && <IncomeForm onDone={onClose} />}
        {mode === 'move' && <MoveForm init={init} onDone={onClose} />}
        {mode === 'mpesa' && <MpesaForm text={init.text ?? ''} onDone={onClose} />}
      </div>
    </div>
  )
}

function Amount({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="stack" style={{ gap: 6 }}><span className="label">Amount · KES</span>
      <input className="input dot" inputMode="decimal" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" style={{ fontSize: 40, height: 72, letterSpacing: '.02em' }} />
    </label>
  )
}

function Toggle({ on, onClick, title, sub, color = 'var(--fluoro)' }: { on: boolean; onClick: () => void; title: string; sub: string; color?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="row" style={{ gap: 14, padding: '12px 14px', border: `1.5px solid ${on ? color : 'var(--line)'}`, background: on ? 'rgba(228,255,26,.06)' : 'transparent', textAlign: 'left' }}>
      <span className={`check${on ? ' on' : ''}`} style={on ? { background: color, borderColor: color } : undefined}>{on && <Icon name="check" size={14} color="#0B0B0C" sw={3} />}</span>
      <span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16, fontWeight: 650, color: on ? color : 'var(--bone)' }}>{title}</span><span className="small">{sub}</span></span>
    </button>
  )
}

function usePots() {
  return useLiveQuery(() => db.goals.orderBy('order').toArray(), []) ?? []
}

function SpendForm({ init, onDone }: { init: LogInit; onDone: () => void }) {
  const today = ymd()
  const presets = useLiveQuery(() => getPresets(), [])
  const memory = useLiveQuery(() => getPayeeCats(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const week = useLiveQuery(() => db.money.where('date').aboveOrEqual(ymd(new Date(Date.now() - 8 * 86400000))).toArray(), [])
  const pots = usePots()
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '')
  const [note, setNote] = useState(init.note ?? '')
  const [cat, setCat] = useState<Category | null>(init.category ?? null)
  const [big, setBig] = useState(!!init.big)
  const [potId, setPotId] = useState(init.potId ?? '')
  const [date, setDate] = useState(today)
  const [preset, setPreset] = useState<Preset | null>(null)
  const category = cat ?? guessCategory(note, memory)
  const n = num(amount)
  const env = week ? envelope(week, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today) : null
  const pick = (p: Preset) => { setPreset(p); setNote(p.label); setCat(p.category); if (p.amount) setAmount(String(p.amount)) }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n) return
    const p = preset && preset.label === note ? preset : null
    await db.money.add({ kind: 'spent', amount: n, note: note.trim(), payee: note.trim() || undefined, category, big: big || undefined, potId: big && potId ? potId : undefined, preset: p?.label, alt: p?.alt, date, createdAt: Date.now() })
    await rememberPayee(note, category)
    vibrate(30); onDone()
  }
  const after = env && !big && date === today ? env.safe - n : null
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14 }}>
      {!!presets?.length && (
        <div className="stack" style={{ gap: 6 }}><span className="label">Your usual</span>
          <div className="chips">{presets.map((p) => <button type="button" key={p.label} className={`chip${preset?.label === p.label ? ' on' : ''}`} onClick={() => pick(p)}>{p.label.toUpperCase()}{p.amount ? ` · ${kes(p.amount)}` : ''}</button>)}</div>
        </div>
      )}
      <Amount value={amount} onChange={setAmount} autoFocus={!init.note} />
      <label className="stack" style={{ gap: 6 }}><span className="label">What or where</span>
        <input className="input" value={note} onChange={(e) => { setNote(e.target.value); setPreset(null) }} placeholder="Naivas, lunch, KPLC tokens" autoFocus={!!init.note && !init.amount} />
      </label>
      <div className="stack" style={{ gap: 6 }}><span className="label">Category{cat ? '' : ' · guessed'}</span>
        <div className="chips">{CATEGORIES.map((c) => <button type="button" key={c} className={`chip${category === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c.toUpperCase()}</button>)}</div>
      </div>
      <Toggle on={big} onClick={() => setBig(!big)} title="Big one-off" sub="An appliance, a trip, a repair. Kept outside the daily cap." color="var(--ochre)" />
      {big && (
        <label className="stack" style={{ gap: 6 }}><span className="label">Paid from</span>
          <select className="input" value={potId} onChange={(e) => setPotId(e.target.value)}>
            <option value="">M-Pesa, not a pot</option>
            {pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label className="stack" style={{ gap: 6 }}><span className="label">Date</span><input className="input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></label>
      {after !== null && n > 0 && <div className="small" style={{ color: after < 0 ? 'var(--red)' : 'var(--muted)' }}>{after < 0 ? `That puts today KES ${kes(-after)} over. The rest of the week tightens to match.` : `KES ${kes(after)} still safe to spend today after this.`}</div>}
      <button className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!n}>Log KES {n ? kes(n) : '0'}</button>
    </form>
  )
}

function IncomeForm({ onDone }: { onDone: () => void }) {
  const today = ymd()
  const pots = usePots()
  const [amount, setAmount] = useState('')
  const [source, setSource] = useState<Source>('gig')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(today)
  const [route, setRoute] = useState(true)
  const n = num(amount)
  const moves = routeIncome(source, n)
  const potName = (id: string) => pots.find((p) => p.id === id)?.name ?? id
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n) return
    const createdAt = Date.now()
    await db.money.add({ kind: 'earned', amount: n, note: note.trim() || SOURCES.find(([k]) => k === source)![1], source, date, createdAt })
    if (route) for (const m of moves) if (m.amount) await db.money.add({ kind: 'saved', amount: m.amount, goalId: m.goalId, note: m.why, date, createdAt })
    vibrate([30, 40, 30]); onDone()
    if (source === 'salary') location.hash = '#/money/plan'
  }
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14 }}>
      <Amount value={amount} onChange={setAmount} />
      <div className="stack" style={{ gap: 6 }}><span className="label">From</span>
        <div className="chips">{SOURCES.map(([k, l]) => <button type="button" key={k} className={`chip${source === k ? ' on' : ''}`} onClick={() => setSource(k)}>{l.toUpperCase()}</button>)}</div>
      </div>
      <label className="stack" style={{ gap: 6 }}><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={source === 'gig' ? 'Poster for a client' : source === 'commission' ? 'Brokered day, 2 lights' : ''} /></label>
      <label className="stack" style={{ gap: 6 }}><span className="label">Date</span><input className="input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></label>
      {moves.length > 0 && <Toggle on={route} onClick={() => setRoute(!route)} title={moves.map((m) => `KES ${kes(m.amount)} to ${potName(m.goalId)}`).join(' · ')} sub={moves.map((m) => m.why).join(' · ')} />}
      {source === 'salary' && <p className="small" style={{ margin: 0 }}>After this, RANGE opens your payday plan to split it.</p>}
      <button className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!n}>Log KES {n ? kes(n) : '0'} in</button>
    </form>
  )
}

function MoveForm({ init, onDone }: { init: LogInit; onDone: () => void }) {
  const pots = usePots()
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(init.potId ?? 'kit')
  const [date, setDate] = useState(ymd())
  const n = num(amount)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n || from === to) return
    const createdAt = Date.now()
    if (from) await db.money.add({ kind: 'saved', amount: -n, goalId: from, note: to ? `To ${pots.find((p) => p.id === to)?.name}` : 'Back to M-Pesa', date, createdAt })
    if (to) await db.money.add({ kind: 'saved', amount: n, goalId: to, note: from ? `From ${pots.find((p) => p.id === from)?.name}` : 'From M-Pesa', date, createdAt })
    vibrate(30); onDone()
  }
  const sel = (v: string, set: (v: string) => void, label: string) => (
    <label className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}><span className="label">{label}</span>
      <select className="input" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">M-Pesa (spending money)</option>
        {pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  )
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14 }}>
      <Amount value={amount} onChange={setAmount} />
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>{sel(from, setFrom, 'From')}{sel(to, setTo, 'To')}</div>
      <label className="stack" style={{ gap: 6 }}><span className="label">Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value || ymd())} /></label>
      {from === to && <div className="small" style={{ color: 'var(--orange)' }}>Pick two different places.</div>}
      <button className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!n || from === to}>Move KES {n ? kes(n) : '0'}</button>
    </form>
  )
}

const AS_LABEL: Record<ImportRow['as'], string> = { spend: 'Spend', income: 'Money in', save: 'Into a pot', unsave: 'Out of a pot', skip: 'Skip' }

function MpesaForm({ text, onDone }: { text: string; onDone: () => void }) {
  const [raw, setRaw] = useState(text)
  const memory = useLiveQuery(() => getPayeeCats(), [])
  const pots = usePots()
  const parsed = useMemo(() => parseMpesa(raw), [raw])
  const keys = parsed.map(txKey)
  const known = useLiveQuery(() => knownCodes(keys), [keys.join()])
  const [edits, setEdits] = useState<Record<string, Partial<ImportRow>>>({})
  // Already logged, or the same text pasted twice.
  const dupes = keys.map((k, i) => !!known?.has(k) || keys.indexOf(k) < i)
  const rows: ImportRow[] = parsed.map((tx, i) => {
    const as: ImportRow['as'] = dupes[i] || tx.kind === 'unknown' || tx.kind === 'fuliza-repay' ? 'skip' : tx.kind === 'fuliza' ? 'skip' : tx.kind
    return { tx, as, category: guessCategory(tx.payee, memory), source: 'other', goalId: 'kit', big: false, ...edits[keys[i]] }
  })
  const set = (key: string, p: Partial<ImportRow>) => setEdits({ ...edits, [key]: { ...edits[key], ...p } })
  const count = rows.filter((r, i) => !dupes[i] && (r.as !== 'skip' || r.tx.fuliza)).length
  const save = async () => {
    await importMpesa(rows.filter((_, i) => !dupes[i]))
    vibrate([30, 40, 30]); onDone()
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      <label className="stack" style={{ gap: 6 }}><span className="label">Paste one or more M-Pesa texts</span>
        <textarea className="input" rows={raw ? 3 : 5} value={raw} onChange={(e) => setRaw(e.target.value)} style={{ resize: 'vertical', fontSize: 14, lineHeight: 1.45 }}
          placeholder="SLK4ABC12D Confirmed. Ksh350.00 paid to JAVA HOUSE. on 20/12/26 at 1:15 PM…" />
      </label>
      {!parsed.length && <p className="small" style={{ margin: 0 }}>On your phone: long-press the M-Pesa text, tap Share, pick RANGE. Or copy a few and paste them here to catch up on the day.</p>}
      <div className="stack" style={{ gap: 10 }}>
        {rows.map((r, i) => {
          const dupe = dupes[i]
          const key = keys[i]
          return (
            <div key={`${key}-${i}`} className="card" style={{ padding: 14, opacity: dupe ? .55 : 1 }}>
              <div className="between" style={{ alignItems: 'flex-start', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{r.tx.payee || 'Not recognised'}</div>
                  <div className="small">{new Date(`${r.tx.date}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · {r.tx.code}{r.tx.fee ? ` · fee ${kes(r.tx.fee)}` : ''}{dupe ? (known?.has(key) ? ' · already logged' : ' · pasted twice') : ''}</div>
                </div>
                <span className="mono" style={{ fontSize: 17, color: r.tx.kind === 'income' ? 'var(--fluoro)' : 'var(--bone)' }}>{kes(r.tx.amount)}</span>
              </div>
              {r.tx.fuliza ? (
                <p className="small" style={{ margin: '8px 0 0' }}>{r.tx.kind === 'fuliza' ? `Fuliza: KES ${kes(r.tx.fuliza.owed)} owed${r.tx.fuliza.due ? `, due ${r.tx.fuliza.due}` : ''}. The fee (KES ${kes(r.tx.fuliza.fee)}) goes under Fees; the spend itself comes in its own text.` : `Fuliza repaid. Owed now: KES ${kes(r.tx.fuliza.owed)}.`}</p>
              ) : !dupe && (
                <div className="stack" style={{ gap: 8, marginTop: 10 }}>
                  <div className="chips">{(['spend', 'income', 'save', 'unsave', 'skip'] as const).map((k) => <button type="button" key={k} className={`chip${r.as === k ? ' on' : ''}`} onClick={() => set(key, { as: k })}>{AS_LABEL[k].toUpperCase()}</button>)}</div>
                  {r.as === 'spend' && <div className="row" style={{ gap: 8 }}>
                    <select className="input" aria-label="Category" value={r.category} onChange={(e) => set(key, { category: e.target.value as Category })} style={{ flex: 1 }}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                    <button type="button" className={`chip${r.big ? ' on' : ''}`} onClick={() => set(key, { big: !r.big })}>BIG ONE-OFF</button>
                  </div>}
                  {r.as === 'income' && <select className="input" aria-label="Source" value={r.source} onChange={(e) => set(key, { source: e.target.value as Source })}>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
                  {(r.as === 'save' || r.as === 'unsave') && <select className="input" aria-label="Pot" value={r.goalId} onChange={(e) => set(key, { goalId: e.target.value })}>{pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {parsed.length > 0 && <button onClick={save} className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!count}>Log {count} {count === 1 ? 'text' : 'texts'}</button>}
    </div>
  )
}
