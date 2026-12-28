import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, getKV } from '../db'
import { kes, num, vibrate, ymd } from '../lib'
import { parseYmd, shortDay } from '../life'
import {
  CATEGORIES, DEFAULT_PLAN, KIT_POTS, SOURCES, envelope, getCurrentGoal, getIncomeTo, getMoneyLeft, getPayeeCats, getPeriod, getPlan, getPresets, guessCategory, importMpesa,
  knownCodes, oneOffEffect, parseMpesa, potBalance, rememberPayee, routeIncome, startPeriod, txKey, isEveryday, weekWarning, weekWarningLine, weekWarningNow, type Balance, type Category, type ImportRow, type Preset, type Source, type WeekWarning,
} from '../money'
import { Check, Icon } from '../ui/bits'
import { Sheet } from '../ui/sheet'
import { toast } from '../ui/toast'

export type LogMode = 'spend' | 'income' | 'move' | 'mpesa'
export interface LogInit { mode?: LogMode; text?: string; amount?: number; note?: string; category?: Category; big?: boolean; potId?: string; captureId?: number; source?: Source }

/** Opens the money sheet from anywhere: Today, Money, the share sheet. */
export const openMoneyLog = (init: LogInit = {}) => dispatchEvent(new CustomEvent<LogInit>('range:money-log', { detail: init }))

/** Logs one of your one-tap spends straight away. Returns false when the preset needs an amount. */
export async function logPreset(p: Preset) {
  if (!p.amount) { openMoneyLog({ mode: 'spend', note: p.label, category: p.category }); return false }
  const id = await db.money.add({ kind: 'spent', amount: p.amount, note: p.label, payee: p.label, category: p.category, preset: p.label, alt: p.alt, date: ymd(), createdAt: Date.now() })
  vibrate(25)
  const warn = await weekWarningNow().catch(() => null)
  toast(`${p.label}, KES ${kes(p.amount)} logged.${warn ? ` ${weekWarningLine(warn)}` : ''}`.replace(/\.$/, ''), () => db.money.delete(id))
  return true
}

/** After a salary: the walk-through, or Plan when it was the second part of one that's already split. */
const toSplit = async () => { location.hash = (await getPeriod()).split ? '#/money/plan' : '#/payday' }

const dayName = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'long' })
const Warning = ({ w }: { w: WeekWarning }) => (
  <div className="warnbox"><Icon name="warn" size={22} color="#FF9A52" sw={2} /><span>
    <b>{w.left < 0 ? `This takes the week KES ${kes(-w.left)} over its ${kes(w.cap)}.` : `This takes you to ${kes(w.spent)} of ${kes(w.cap)} this week.`}</b>
    <span style={{ display: 'block' }}>{w.left > 0 ? `That leaves KES ${kes(w.left)} for ${dayName(w.from)} to ${dayName(w.to)}, about ${kes(w.perDay)} a day.` : `Nothing is left for ${dayName(w.from)} to ${dayName(w.to)}.`}</span>
  </span></div>
)

const TITLES: Record<LogMode, string> = { spend: 'Log a spend', income: 'Money in', move: 'Move money', mpesa: 'From spending money' }

export default function MoneyLog({ init, onClose }: { init: LogInit; onClose: () => void }) {
  const [mode, setMode] = useState<LogMode>(init.mode ?? (init.text ? 'mpesa' : 'spend'))
  return (
    <Sheet title={TITLES[mode]} onClose={onClose}>
        <div className="chips" role="tablist" aria-label="What kind of money">
          {([['spend', 'Spend'], ['income', 'Money in'], ['move', 'Move to a goal'], ['mpesa', 'M-Pesa text']] as const).map(([k, l]) =>
            <button key={k} role="tab" aria-selected={mode === k} className={`chip${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        {mode === 'spend' && <SpendForm init={init} onDone={onClose} />}
        {mode === 'income' && <IncomeForm init={init} onDone={onClose} />}
        {mode === 'move' && <MoveForm init={init} onDone={onClose} />}
        {mode === 'mpesa' && <MpesaForm text={init.text ?? ''} onDone={onClose} />}
    </Sheet>
  )
}

function Amount({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="stack" style={{ gap: 6 }}><span className="label">Amount, KES</span>
      <input className="input dot" inputMode="decimal" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" style={{ fontSize: 40, height: 72, letterSpacing: '.02em' }} />
    </label>
  )
}

function Toggle({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="row" style={{ gap: 14, padding: '12px 14px', border: `1px solid ${on ? '#6B7079' : 'var(--edge)'}`, background: on ? 'var(--panel2)' : 'transparent', textAlign: 'left' }}>
      <Check on={on} />
      <span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16, fontWeight: 650 }}>{title}</span><span className="small">{sub}</span></span>
    </button>
  )
}

/** Goals money can go to or come from, in your order. RANGE Kit's own only show while it's on, or while they hold money. */
function usePots() {
  return useLiveQuery(async () => {
    const [goals, entries, on] = await Promise.all([db.goals.orderBy('order').toArray(), db.money.toArray(), getKitOn()])
    return goals.map((g) => ({ ...g, balance: potBalance(entries, g.id) }))
      .filter((g) => !g.boughtAt && (on || !KIT_POTS.includes(g.id) || g.balance !== 0)).sort((a, b) => (a.queue ?? 99) - (b.queue ?? 99) || a.order - b.order)
  }, []) ?? []
}

function SpendForm({ init, onDone }: { init: LogInit; onDone: () => void }) {
  const today = ymd()
  const presets = useLiveQuery(() => getPresets(), [])
  const memory = useLiveQuery(() => getPayeeCats(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const week = useLiveQuery(() => db.money.where('date').aboveOrEqual(ymd(new Date(Date.now() - 8 * 86400000))).toArray(), [])
  const left = useLiveQuery(() => getMoneyLeft(today), [today])
  const balance = useLiveQuery(() => getKV<Balance | null>('moneyBalance', null), [])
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
  const env = week && left ? envelope(week, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today, left.daily) : null
  const pot = big ? pots.find((p) => p.id === potId) : undefined
  // What a big one does to the daily amount, before it's saved. One dated before your balance was typed is already in it.
  const effect = big && !potId && n > 0 && left?.balance !== undefined && balance && date >= ymd(new Date(balance.at)) ? oneOffEffect(left, n) : null
  const pick = (p: Preset) => { setPreset(p); setNote(p.label); setCat(p.category); if (p.amount) setAmount(String(p.amount)) }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n) return
    const p = preset && preset.label === note ? preset : null
    const id = await db.money.add({ kind: 'spent', amount: n, note: note.trim(), payee: note.trim() || undefined, category, big: big || undefined, potId: big && potId ? potId : undefined, preset: p?.label, alt: p?.alt, date, createdAt: Date.now() })
    await rememberPayee(note, category)
    vibrate(30); toast(`${note.trim() || category}, KES ${kes(n)} logged`, () => db.money.delete(id)); onDone()
  }
  const after = env && !big && date === today ? env.safe - n : null
  // The week as it would stand with this spend in it.
  const entry = { kind: 'spent' as const, amount: n, note, category, big, date, createdAt: 0 }
  const warn = env && week && left && n > 0 && isEveryday(entry) && date >= env.days[0] ? weekWarning(envelope([...week, entry], plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today, left.daily)) : null
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14 }}>
      {!!presets?.length && (
        <div className="stack" style={{ gap: 6 }}><span className="label">Your usual</span>
          <div className="chips">{presets.map((p) => <button type="button" key={p.label} className={`chip${preset?.label === p.label ? ' on' : ''}`} onClick={() => pick(p)}>{p.label}{p.amount ? ` · ${kes(p.amount)}` : ''}</button>)}</div>
        </div>
      )}
      <Amount value={amount} onChange={setAmount} autoFocus={!init.note} />
      <label className="stack" style={{ gap: 6 }}><span className="label">What or where</span>
        <input className="input" value={note} onChange={(e) => { setNote(e.target.value); setPreset(null) }} placeholder="Naivas, lunch, KPLC tokens" autoFocus={!!init.note && !init.amount} />
      </label>
      <div className="stack" style={{ gap: 6 }}><span className="label">Category{cat ? '' : ' (guessed)'}</span>
        <div className="chips">{CATEGORIES.map((c) => <button type="button" key={c} className={`chip${category === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      </div>
      <Toggle on={big} onClick={() => setBig(!big)} title="Big one-off" sub="An appliance, a trip, a repair. Kept out of this week’s money." />
      {big && (
        <label className="stack" style={{ gap: 6 }}><span className="label">Paid from</span>
          <select className="input" value={potId} onChange={(e) => setPotId(e.target.value)}>
            <option value="">Spending money</option>
            {pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label className="stack" style={{ gap: 6 }}><span className="label">Date</span><input className="input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></label>
      <div role="status">
        {effect && left && <Effect title={effect.short ? `This is KES ${kes(effect.short)} more than you have until payday.` : effect.daily >= left.daily ? `You stay at ${kes(left.daily)} a day.` : `Your daily amount drops from ${kes(left.daily)} to ${kes(effect.daily)}.`}
          sub={effect.short ? 'Pay for it from a goal, or wait for the next salary.' : effect.daily >= left.daily ? (left.daily < left.cap ? 'Nothing changes until payday.' : 'Your spare money covers it.') : `It stays there until payday on ${shortDay(left.period.next)}.`} />}
        {big && !potId && n > 0 && left && left.balance === undefined && <Effect title="RANGE can’t tell what this does yet." sub="Type your balance under Money left, at the bottom of Money, and you’ll see it here." />}
        {pot && n > 0 && <Effect title={n > pot.balance ? `${pot.name} is KES ${kes(n - pot.balance)} short.` : `Your daily amount doesn’t change.`} sub={n > pot.balance ? `It holds KES ${kes(pot.balance)} now.` : `${pot.name} will have KES ${kes(pot.balance - n)} left.`} />}
      </div>
      <div role="status">{warn && <Warning w={warn} />}</div>
      {!warn && after !== null && n > 0 && <div className="small" style={{ color: after < 0 ? 'var(--red)' : 'var(--muted)' }}>{after < 0 ? `That puts today KES ${kes(-after)} over. The rest of the week tightens to match.` : `KES ${kes(after)} still safe to spend today after this.`}</div>}
      <button className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!n}>Log KES {n ? kes(n) : '0'}</button>
    </form>
  )
}

const Effect = ({ title, sub }: { title: string; sub: string }) => (
  <div style={{ padding: 16, background: 'var(--panel2)', fontSize: 17, fontWeight: 600, lineHeight: 1.35 }}>{title}<span className="small" style={{ display: 'block', marginTop: 4, fontWeight: 400 }}>{sub}</span></div>
)

function IncomeForm({ init, onDone }: { init: LogInit; onDone: () => void }) {
  const today = ymd()
  const pots = usePots()
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '')
  const [source, setSource] = useState<Source>(init.source ?? 'gig')
  const [note, setNote] = useState(init.note ?? '')
  const [date, setDate] = useState(today)
  const [route, setRoute] = useState(true)
  const n = num(amount)
  const to = useLiveQuery(() => getIncomeTo(), [])
  const moves = to ? routeIncome(source, n, to) : []
  const potName = (id: string) => pots.find((p) => p.id === id)?.name ?? id
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n) return
    const createdAt = Date.now()
    await db.money.add({ kind: 'earned', amount: n, note: note.trim() || SOURCES.find(([k]) => k === source)![1], source, date, createdAt })
    if (route) for (const m of moves) if (m.amount) await db.money.add({ kind: 'saved', amount: m.amount, goalId: m.goalId, note: m.why, date, createdAt })
    if (source === 'salary') await startPeriod(date)
    // It came from an inbox note, which is sorted now that the money is logged.
    if (init.captureId) await db.captures.update(init.captureId, { filed: true, filedTo: 'Money' })
    vibrate([30, 40, 30]); onDone()
    if (source === 'salary') await toSplit()
  }
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14 }}>
      <Amount value={amount} onChange={setAmount} />
      <div className="stack" style={{ gap: 6 }}><span className="label">From</span>
        <div className="chips">{SOURCES.filter(([k]) => to?.kitOn || k !== 'commission').map(([k, l]) => <button type="button" key={k} className={`chip${source === k ? ' on' : ''}`} onClick={() => setSource(k)}>{l}</button>)}</div>
      </div>
      <label className="stack" style={{ gap: 6 }}><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={source === 'gig' ? 'Poster for a client' : source === 'commission' ? 'Brokered day, 2 lights' : ''} /></label>
      <label className="stack" style={{ gap: 6 }}><span className="label">Date</span><input className="input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></label>
      {moves.length > 0 && <Toggle on={route} onClick={() => setRoute(!route)} title={moves.map((m) => `KES ${kes(m.amount)} to ${potName(m.goalId)}`).join(' · ')} sub={moves.map((m) => m.why).join(' · ')} />}
      {source === 'salary' && <p className="small" style={{ margin: 0 }}>Next, RANGE walks you through where it goes: bills, everyday money, then your goals.</p>}
      <button className="btn primary cut stamp" style={{ height: 56, fontSize: 16 }} disabled={!n}>Log KES {n ? kes(n) : '0'} in</button>
    </form>
  )
}

function MoveForm({ init, onDone }: { init: LogInit; onDone: () => void }) {
  const pots = usePots()
  const [amount, setAmount] = useState(init.amount ? String(init.amount) : '')
  const [from, setFrom] = useState('')
  const goal = useLiveQuery(() => getCurrentGoal(), [])
  const [picked, setTo] = useState(init.potId)
  const to = picked ?? goal?.id ?? ''
  const [date, setDate] = useState(ymd())
  const n = num(amount)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!n || from === to) return
    const createdAt = Date.now()
    if (from) await db.money.add({ kind: 'saved', amount: -n, goalId: from, note: to ? `To ${pots.find((p) => p.id === to)?.name}` : 'Back to spending money', date, createdAt })
    if (to) await db.money.add({ kind: 'saved', amount: n, goalId: to, note: from ? `From ${pots.find((p) => p.id === from)?.name}` : 'From spending money', date, createdAt })
    vibrate(30); onDone()
  }
  const sel = (v: string, set: (v: string) => void, label: string) => (
    <label className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}><span className="label">{label}</span>
      <select className="input" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">Spending money</option>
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

const AS_LABEL: Record<ImportRow['as'], string> = { spend: 'Spend', income: 'Money in', save: 'Into a goal', unsave: 'Out of a goal', skip: 'Skip' }

function MpesaForm({ text, onDone }: { text: string; onDone: () => void }) {
  const [raw, setRaw] = useState(text)
  const memory = useLiveQuery(() => getPayeeCats(), [])
  const pots = usePots()
  const to = useLiveQuery(() => getIncomeTo(), [])
  const parsed = useMemo(() => parseMpesa(raw), [raw])
  const keys = parsed.map(txKey)
  const known = useLiveQuery(() => knownCodes(keys), [keys.join()])
  const [edits, setEdits] = useState<Record<string, Partial<ImportRow>>>({})
  // Already logged, or the same text pasted twice.
  const dupes = keys.map((k, i) => !!known?.has(k) || keys.indexOf(k) < i)
  const rows: ImportRow[] = parsed.map((tx, i) => {
    const as: ImportRow['as'] = dupes[i] || ['unknown', 'fuliza', 'fuliza-repay', 'save', 'unsave'].includes(tx.kind) ? 'skip' : tx.kind as ImportRow['as']
    return { tx, as, category: guessCategory(tx.payee, memory), source: 'other', goalId: to?.goal?.id ?? 'home', big: false, ...edits[keys[i]] }
  })
  const set = (key: string, p: Partial<ImportRow>) => setEdits({ ...edits, [key]: { ...edits[key], ...p } })
  const count = rows.filter((r, i) => !dupes[i] && (r.as !== 'skip' || r.tx.fuliza)).length
  const save = async () => {
    const mine = rows.filter((_, i) => !dupes[i])
    await importMpesa(mine)
    vibrate([30, 40, 30]); onDone()
    if (mine.some((r) => r.as === 'income' && r.source === 'salary')) await toSplit()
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
                <span className="mono" style={{ fontSize: 17, color: r.tx.kind === 'income' ? 'var(--bone)' : 'var(--bone)' }}>{kes(r.tx.amount)}</span>
              </div>
              {r.tx.fuliza ? (
                <p className="small" style={{ margin: '8px 0 0' }}>{r.tx.kind === 'fuliza' ? `Fuliza: KES ${kes(r.tx.fuliza.owed)} owed${r.tx.fuliza.due ? `, due ${r.tx.fuliza.due}` : ''}. The fee (KES ${kes(r.tx.fuliza.fee)}) goes under Fees; the spend itself comes in its own text.` : `Fuliza repaid. Owed now: KES ${kes(r.tx.fuliza.owed)}.`}</p>
              ) : !dupe && (
                <div className="stack" style={{ gap: 8, marginTop: 10 }}>
                  <div className="chips">{(['spend', 'income', 'save', 'unsave', 'skip'] as const).map((k) => <button type="button" key={k} className={`chip${r.as === k ? ' on' : ''}`} onClick={() => set(key, { as: k })}>{AS_LABEL[k]}</button>)}</div>
                  {r.as === 'skip' && (r.tx.kind === 'save' || r.tx.kind === 'unsave') && <p className="small" style={{ margin: 0 }}>Moving money between M-Pesa and Ziidi doesn’t change what you have. Log it only if it’s for a goal.</p>}
                  {r.as === 'spend' && <div className="row" style={{ gap: 8 }}>
                    <select className="input" aria-label="Category" value={r.category} onChange={(e) => set(key, { category: e.target.value as Category })} style={{ flex: 1 }}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                    <button type="button" className={`chip${r.big ? ' on' : ''}`} onClick={() => set(key, { big: !r.big })}>Big one-off</button>
                  </div>}
                  {r.as === 'income' && <select className="input" aria-label="Source" value={r.source} onChange={(e) => set(key, { source: e.target.value as Source })}>{SOURCES.filter(([k]) => to?.kitOn || k !== 'commission').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
                  {(r.as === 'save' || r.as === 'unsave') && <select className="input" aria-label="Goal" value={r.goalId} onChange={(e) => set(key, { goalId: e.target.value })}>{pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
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
