import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, getKV, setKV, type MoneyEntry } from '../db'
import { addDays, kes, num, vibrate, ymd } from '../lib'
import { daysBetween, monthOf, parseYmd, shortDay, weekDays } from '../life'
import {
  billsDue, currentGoal, getPeriod, guessPayday, potBalance, splitSalary, whatItBuys,
  type Balance, type MoneyLeft, type MoneyPlan, type PayPeriod,
} from '../money'
import { Seg } from '../ui/bits'
import { toast } from '../ui/toast'

/* The pieces of Money that run from one payday to the next. */

export const Row = ({ label, note, value, strong, hot }: { label: string; note?: string; value: string; strong?: boolean; hot?: boolean }) => (
  <div className="kv" style={{ padding: '8px 0' }}>
    <span style={{ fontWeight: strong ? 650 : undefined, minWidth: 0 }}>{label}{note && <span className="small" style={{ display: 'block' }}>{note}</span>}</span>
    <span className="num" style={{ fontWeight: 650, whiteSpace: 'nowrap', color: hot ? '#FF9A52' : undefined }}>{value}</span>
  </div>
)

/** The balance you type in: M-Pesa and unlocked Ziidi together. Goals sit apart and aren't part of it. */
export function BalanceForm({ balance, onDone }: { balance?: number; onDone?: () => void }) {
  const [v, setV] = useState(balance === undefined ? '' : String(balance))
  return (
    <form className="stack" style={{ gap: 8 }} onSubmit={async (e) => {
      e.preventDefault()
      if (!v.trim()) return
      const before = await getKV<Balance | null>('moneyBalance', null)
      await setKV('moneyBalance', { amount: num(v), at: Date.now() } satisfies Balance)
      vibrate(20); toast(`Balance set to KES ${kes(num(v))}`, () => setKV('moneyBalance', before)); onDone?.()
    }}>
      <label className="field"><span className="label">In M-Pesa and unlocked Ziidi, KES</span>
        <input className="input" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} style={{ maxWidth: 260 }} /></label>
      <p className="small" style={{ margin: 0 }}>Leave out money locked for goals. After this RANGE keeps it up to date from what you log.</p>
      <div className="row" style={{ gap: 8 }}>{onDone && <button type="button" className="btn sm" onClick={onDone}>Cancel</button>}<button className="btn sm light" disabled={!v.trim()}>Save balance</button></div>
    </form>
  )
}

/** The bigger picture, closed until you ask for it. It stays off Today and away from the safe-to-spend number. */
export function MoneyLeftFold({ left }: { left: MoneyLeft }) {
  const [edit, setEdit] = useState(false)
  const known = left.balance !== undefined
  return (
    <details className="fold c12">
      <summary>Money left<span className="small">Until payday on {shortDay(left.period.next)}</span></summary>
      <div style={{ maxWidth: 620, padding: '12px 0 20px' }}>
        {!known || edit ? <BalanceForm key={String(left.balance)} balance={left.balance} onDone={known ? () => setEdit(false) : undefined} /> : (
          <>
            <div className="rows">
              <Row label="In M-Pesa and unlocked Ziidi" value={kes(left.balance!)} />
              {left.bills.map((b) => <Row key={`${b.name}-${b.due}`} label={b.name} note={`Due ${shortDay(b.due)}`} value={`−${kes(b.amount)}`} />)}
              {left.family > 0 && <Row label="Family" value={`−${kes(left.family)}`} />}
              <Row label={`${kes(left.cap)} a day, ${left.days} day${left.days === 1 ? '' : 's'} to go`} note={left.spentToday > 0 ? 'Less what you’ve spent today' : undefined} value={`−${kes(left.everyday)}`} />
              <Row strong hot={left.spare < 0} label={left.spare < 0 ? `Short until ${shortDay(left.period.next)}` : `Spare until ${shortDay(left.period.next)}`} value={kes(Math.abs(left.spare))} />
            </div>
            {left.daily < left.cap && <p className="small" style={{ margin: '8px 0 0' }}>To make it last, the daily amount is {kes(left.daily)} instead of {kes(left.cap)}.</p>}
            <button className="btn sm" style={{ marginTop: 14 }} onClick={() => setEdit(true)}>Correct the balance</button>
          </>
        )}
      </div>
    </details>
  )
}

/** Monday to Wednesday: move the week's money from Ziidi to M-Pesa. */
export function TopUp({ left }: { left: MoneyLeft }) {
  const monday = weekDays(parseYmd(left.today))[0]
  const done = useLiveQuery(() => getKV('topUpDone', ''), [])
  if (done === undefined || done === monday || daysBetween(monday, left.today) > 2) return null
  const amount = left.daily * 7
  if (!amount) return null
  return (
    <div className="card between" style={{ gap: 16, flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 240px' }}><div style={{ fontSize: 17, fontWeight: 650 }}>Monday top-up</div><p className="body" style={{ margin: '4px 0 0' }}>Move KES {kes(amount)} from Ziidi to M-Pesa for this week.</p></div>
      <button className="btn" onClick={() => { vibrate(20); setKV('topUpDone', monday); toast('Top-up done', () => setKV('topUpDone', done)) }}>Moved it</button>
    </div>
  )
}

/** This stretch, from the last salary to the next one. */
export function PeriodCard({ left }: { left: MoneyLeft }) {
  const [edit, setEdit] = useState(false)
  const { next } = left.period
  const late = next < left.today, away = daysBetween(left.today, next)
  return (
    <div className="card">
      <Seg pct={Math.min(100, left.dayNo / left.length * 100)} h={10} />
      <p className="body" style={{ margin: '10px 0 0' }}>{late ? `Payday was expected on ${shortDay(next)}. Log the salary when it lands, or change the date.` : `Day ${left.dayNo} of ${left.length}. ${away === 0 ? 'Payday is today.' : `Next payday in ${away} day${away === 1 ? '' : 's'}.`}`}</p>
      {edit ? <PeriodForm period={left.period} onDone={() => setEdit(false)} /> : <button className="btn sm" style={{ marginTop: 14 }} onClick={() => setEdit(true)}>Change payday</button>}
    </div>
  )
}

function PeriodForm({ period, onDone }: { period: PayPeriod; onDone: () => void }) {
  const [start, setStart] = useState(period.start)
  const [next, setNext] = useState(period.next)
  const bad = !start || !next || next <= start
  return (
    <form className="stack" style={{ gap: 12, marginTop: 16 }} onSubmit={async (e) => { e.preventDefault(); if (bad) return; await setKV('payPeriod', { ...period, start, next } satisfies PayPeriod); vibrate(20); onDone() }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Next payday</span><input className="input" type="date" value={next} min={start} onChange={(e) => setNext(e.target.value)} /></label>
        <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Last salary came</span><input className="input" type="date" value={start} max={ymd()} onChange={(e) => setStart(e.target.value)} /></label>
      </div>
      {bad && <p className="small" style={{ margin: 0, color: '#FF9A52' }}>The next payday has to come after the last salary.</p>}
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn sm" onClick={onDone}>Cancel</button><button className="btn sm light" disabled={bad}>Save</button></div>
    </form>
  )
}

/** Where each part of the money should be. You move it; RANGE only tells you how much. */
export function WhereItSits({ left, weekLeft, goals }: { left: MoneyLeft; weekLeft: number; goals: number }) {
  const mpesa = Math.max(0, Math.min(weekLeft, left.balance ?? 0))
  return (
    <div className="card rows">
      {left.balance === undefined ? <BalanceForm /> : <>
        <Row label="M-Pesa" note="The rest of this week’s spending" value={kes(mpesa)} />
        <Row label="Ziidi, unlocked" note="Bills and later weeks" value={kes(left.balance - mpesa)} />
        <Row label="Ziidi, locked" note="Your goals" value={kes(goals)} />
      </>}
    </div>
  )
}

/**
 * The salary, divided up. Before it lands this is only a preview; the button comes with the salary you log.
 * Goals get their entries when you tap it, and everything else stays in the balance until it's spent.
 */
export function SplitCard({ entries, plan, left }: { entries: MoneyEntry[]; plan: MoneyPlan; left: MoneyLeft }) {
  const bills = useLiveQuery(() => db.bills.toArray(), [])
  const goals = useLiveQuery(() => db.goals.orderBy('order').toArray(), [])
  const board = useLiveQuery(() => db.board.toArray(), [])
  const kitOn = useLiveQuery(() => getKitOn(), [])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const busy = useRef(false)
  if (!bills || !goals || !board || kitOn === undefined) return <div className="card" style={{ minHeight: 320 }} aria-busy="true" />
  const { period } = left
  const landed = !period.split
  const start = landed ? period.start : period.next
  const next = landed ? period.next : guessPayday(period.next, plan.payday)
  const salaryIn = entries.filter((m) => m.kind === 'earned' && m.source === 'salary' && m.date >= period.start).reduce((a, b) => a + b.amount, 0)
  const salary = landed && salaryIn ? salaryIn : plan.salary
  const paid = landed ? entries.filter((m) => m.kind === 'spent' && m.category === 'Bills' && !m.potId && m.date >= start).reduce((a, b) => a + b.amount, 0) : 0
  const { lines, rest } = splitSalary({ plan, bills: billsDue(bills, next, landed ? '' : start), paid, goals, goal: currentGoal(goals, entries, board), kitOn, start, next, salary })
  const amountOf = (l: typeof lines[number]) => landed && l.goalId && edits[l.key] !== undefined ? num(edits[l.key]) : l.amount
  // The goal's share by what it gets you, and it follows the amount as you change it.
  const goal = currentGoal(goals, entries, board)
  const noteOf = (l: typeof lines[number]) => [l.note, goal && l.goalId === goal.id && whatItBuys(goal, potBalance(entries, goal.id), amountOf(l), board)].filter(Boolean).map((t) => String(t).replace(/\.$/, '')).join('. ') || undefined
  const over = rest + lines.reduce((a, l) => a + l.amount - amountOf(l), 0)
  const split = async () => {
    if (busy.current) return
    busy.current = true
    try {
      const createdAt = Date.now(), ids: number[] = []
      await db.transaction('rw', db.money, db.kv, async () => {
        // Checked again inside, so a second tap or the other device can't split the same salary twice.
        const now = await getPeriod()
        if (now.split || now.start !== period.start) return
        for (const l of lines) if (l.goalId && amountOf(l) > 0) ids.push(await db.money.add({ kind: 'saved', amount: amountOf(l), goalId: l.goalId, note: `From ${monthOf(start)}’s salary`, date: ymd(), createdAt }))
        await setKV('payPeriod', { start: now.start, next: now.next, split: true } satisfies PayPeriod)
      })
      vibrate([30, 40, 30, 40, 60])
      toast('Salary split', () => db.transaction('rw', db.money, db.kv, async () => { await db.money.bulkDelete(ids); await setKV('payPeriod', period) }))
    } finally { busy.current = false }
  }
  const toGoals = lines.filter((l) => l.goalId).reduce((a, l) => a + amountOf(l), 0)
  return (
    <div className="card">
      <div className="rows">
        <Row strong label={landed && salaryIn ? 'Salary in' : 'Usual salary'} value={kes(salary)} />
        {lines.map((l) => landed && l.goalId ? (
          <label key={l.key} className="kv" style={{ padding: '8px 0' }}><span>{l.label}{noteOf(l) && <span className="small" style={{ display: 'block' }}>{noteOf(l)}</span>}</span>
            <input className="input num" inputMode="numeric" value={edits[l.key] ?? String(l.amount)} onChange={(e) => setEdits({ ...edits, [l.key]: e.target.value })} style={{ width: 112, textAlign: 'right' }} /></label>
        ) : <Row key={l.key} label={l.label} note={noteOf(l)} value={kes(l.amount)} />)}
        <Row strong hot={over < 0} label={over < 0 ? 'Short by' : 'Left as spare'} value={kes(Math.abs(over))} />
      </div>
      {landed ? (
        <>
          <p className="small" style={{ margin: '10px 0 14px' }}>Next payday is set to {shortDay(period.next)}. If that’s wrong, change it first: the days in between decide the everyday money.</p>
          <button className="btn primary cut stamp block" style={{ height: 56 }} onClick={split} disabled={over < 0 && toGoals > 0}>Split it</button>
          {over < 0 && toGoals > 0 && <p className="small" style={{ margin: '10px 0 0', color: '#FF9A52' }}>That’s more than the salary. Put less into goals.</p>}
          {toGoals > 0 && <p className="small" style={{ margin: '10px 0 0' }}>Then lock KES {kes(toGoals)} in Ziidi for your goals, and keep the rest there unlocked.</p>}
        </>
      ) : <p className="small" style={{ margin: '10px 0 0' }}>A preview for {shortDay(start)} to about {shortDay(next)}. Nothing is split until you log the salary under Money in.</p>}
    </div>
  )
}

/** Sunday evening counts as this week; Monday and Tuesday look back at last week. */
export const weekToClose = (now = new Date()) => {
  const day = now.getDay()
  return day === 0 && now.getHours() >= 18 ? ymd(now) : day === 1 || day === 2 ? ymd(addDays(now, -day)) : null
}
