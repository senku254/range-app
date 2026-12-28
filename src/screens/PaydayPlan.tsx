import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, getKV, setKV, type Bill } from '../db'
import { kes, num, vibrate, ymd } from '../lib'
import { daysBetween, monthOf, shortDay } from '../life'
import {
  billsDue, buyPlan, currentGoal, DEFAULT_PLAN, envelope, getMoneyLeft, getPeriod, getPlan, guessPayday, payBill, potBalance, splitSalary, whatItBuys,
  type MoneyLeft, type MoneyPlan, type PayPeriod,
} from '../money'
import { Check, Icon, Wordmark } from '../ui/bits'
import { LineHead } from '../ui/day'
import { toast } from '../ui/toast'
import { BillForm } from './Money'
import { BalanceForm } from './Payday'

/*
  The salary, one question at a time: when it runs to, bills, everyday money, then goals. The top line counts down
  what's still without a job. Nothing is written until "Split it" (a bill you mark paid is the one exception, and
  it says so). Before a salary is in, the same steps run on your usual one as a practice and save nothing.
*/

type Step = 0 | 1 | 2 | 3 | 4
const LAST = 4
interface Edits { next?: string; early?: boolean; cap?: string; family?: string; goals?: Record<string, string> }
/** What to do with the money outside RANGE, once it's split. */
interface Moves { goals: [string, number][]; mpesa: number; ziidi?: number; bills: { name: string; amount: number; due: string }[]; buys: string[] }
interface Draft { start: string; step: Step; edits: Edits; moves?: Moves; at: number }

// Going to M-Pesa and back can restart the app, so where you were is kept on this device.
const KEY = 'range.payday'
const readDraft = (): Draft | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null } catch { return null } }
const keepDraft = (d: Draft | null) => { try { if (d) localStorage.setItem(KEY, JSON.stringify(d)); else localStorage.removeItem(KEY) } catch { /* private window: it just starts over */ } }

/** A salary this many days before the expected payday was paid early. */
const EARLY_DAYS = 5

export default function PaydayPlan({ onDone }: { onDone: () => void }) {
  const today = ymd()
  const data = useLiveQuery(async () => {
    const [entries, bills, goals, board, plan, period, left, kitOn] = await Promise.all([
      db.money.toArray(), db.bills.orderBy('due').toArray(), db.goals.orderBy('order').toArray(), db.board.toArray(), getPlan(), getPeriod(today), getMoneyLeft(today), getKitOn(),
    ])
    return { entries, bills, goals, board, plan: plan ?? DEFAULT_PLAN, period, left, kitOn }
  }, [today])
  if (!data) return <div className="full" aria-busy="true" />
  return <Steps {...data} today={today} onDone={onDone} />
}

type Data = { entries: Parameters<typeof currentGoal>[1]; bills: Bill[]; goals: Parameters<typeof currentGoal>[0]; board: Parameters<typeof currentGoal>[2]; plan: MoneyPlan; period: PayPeriod; left: MoneyLeft; kitOn: boolean }

function Steps({ entries, bills, goals, board, plan: saved, period, left, kitOn, today, onDone }: Data & { today: string; onDone: () => void }) {
  const [boot] = useState(() => { const d = readDraft(); return d && d.start === period.start && (period.split ? !!d.moves && Date.now() - d.at < 2 * 86400_000 : !d.moves) ? d : null })
  const [step, setStep] = useState<Step>(boot?.step ?? 0)
  const [edits, setEdits] = useState<Edits>(boot?.edits ?? {})
  const [moves, setMoves] = useState<Moves | undefined>(boot?.moves)
  const [addBill, setAddBill] = useState(false)
  const [fixBalance, setFixBalance] = useState(false)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false), head = useRef<HTMLHeadingElement>(null)
  // A practice run: no salary is waiting to be split.
  const practice = period.split && !moves && !saving
  useEffect(() => { if (!practice) keepDraft({ start: period.start, step, edits, moves, at: Date.now() }) }, [practice, period.start, step, edits, moves])
  const goTo = (s: Step) => { setStep(s); setAddBill(false); setFixBalance(false); scrollTo(0, 0); requestAnimationFrame(() => head.current?.focus({ preventScroll: true })) }

  /* the stretch this pay covers */
  const usual = period.prev?.next
  const wasEarly = !practice && !!usual && daysBetween(period.start, usual) >= EARLY_DAYS
  const early = wasEarly && (edits.early ?? true)
  const start = practice ? period.next : early ? usual! : period.start
  const next = edits.next || (practice || early ? guessPayday(start, saved.payday) : period.next)
  const badNext = next <= start || next <= today && !practice

  /* where it goes */
  const plan: MoneyPlan = { ...saved, dailyCap: edits.cap === undefined ? saved.dailyCap : num(edits.cap), family: edits.family === undefined ? saved.family : num(edits.family) }
  const salaryIn = entries.filter((m) => m.kind === 'earned' && m.source === 'salary' && m.date >= period.start).reduce((a, b) => a + b.amount, 0)
  const salary = practice ? saved.salary : salaryIn || saved.salary
  // Bills before the day it counts from are covered by the pay before.
  const due = billsDue(bills, next, practice || early ? start : '')
  const paid = practice || early ? 0 : entries.filter((m) => m.kind === 'spent' && m.category === 'Bills' && !m.potId && m.date >= period.start).reduce((a, b) => a + b.amount, 0)
  const goal = currentGoal(goals, entries, board)
  const { lines } = splitSalary({ plan, bills: due, paid, goals, goal, kitOn, start, next, salary })
  const amountOf = (l: typeof lines[number]) => l.goalId && edits.goals?.[l.goalId] !== undefined ? num(edits.goals[l.goalId]) : l.amount
  const sum = (f: (l: typeof lines[number]) => boolean) => lines.filter(f).reduce((a, l) => a + amountOf(l), 0)
  const billTotal = sum((l) => l.key.startsWith('bill-') || l.key === 'paid'), living = sum((l) => l.key === 'family' || l.key === 'everyday')
  const goalLines = lines.filter((l) => l.goalId), toGoals = sum((l) => !!l.goalId)
  const parts = [billTotal, living, toGoals]
  const unplaced = salary - parts.slice(0, step).reduce((a, b) => a + b, 0)
  const days = daysBetween(start, next) + 1
  const leftover = left.balance === undefined || practice ? undefined : left.balance - salaryIn
  const over = salary - billTotal - living - toGoals

  const split = async () => {
    if (busy.current) return
    busy.current = true
    try {
      if (practice) { goTo(LAST); return }
      setSaving(true)
      const createdAt = Date.now(), ids: number[] = [], planBefore = await getKV<MoneyPlan | null>('moneyPlan', null)
      const ok = await db.transaction('rw', db.money, db.kv, async () => {
        // Checked again inside, so a second tap or the other device can't split the same salary twice.
        const now = await getPeriod()
        if (now.split || now.start !== period.start) return false
        for (const l of goalLines) if (amountOf(l) > 0) ids.push(await db.money.add({ kind: 'saved', amount: amountOf(l), goalId: l.goalId, note: `From ${monthOf(start)}’s salary`, date: today, createdAt }))
        if (plan.dailyCap !== saved.dailyCap || plan.family !== saved.family) await setKV('moneyPlan', plan)
        await setKV('payPeriod', { start, next, split: true } satisfies PayPeriod)
        return true
      })
      if (!ok) { toast('This salary is already split'); onDone(); return }
      // Read back, so the amounts to move match what the rest of RANGE now shows.
      const now = await getMoneyLeft(today), week = envelope(await db.money.toArray(), plan.dailyCap, today, now.daily)
      const mpesa = Math.max(0, now.balance === undefined ? week.left : Math.min(week.left, now.balance))
      const m: Moves = {
        goals: goalLines.filter((l) => amountOf(l) > 0).map((l) => [l.label, amountOf(l)]), mpesa,
        ziidi: now.balance === undefined ? undefined : Math.max(0, now.balance - mpesa),
        bills: now.bills.filter((b) => daysBetween(today, b.due) <= 5), buys: covered,
      }
      // The period's start can change with an early pay, and the draft follows it.
      keepDraft({ start, step: LAST, edits: {}, moves: m, at: Date.now() })
      setMoves(m); goTo(LAST)
      vibrate([30, 40, 30, 40, 60])
      toast('Salary split', async () => {
        await db.transaction('rw', db.money, db.kv, async () => { await db.money.bulkDelete(ids); if (planBefore) await setKV('moneyPlan', planBefore); await setKV('payPeriod', period) })
        keepDraft(null); setMoves(undefined); setStep(3)
      })
    } finally { busy.current = false; setSaving(false) }
  }

  const goalBal = goal ? potBalance(entries, goal.id) : 0
  const goalLine = goalLines.find((l) => l.goalId === goal?.id)
  const goalAmount = goalLine ? amountOf(goalLine) : 0
  const items = goal ? buyPlan(goal, goalBal + goalAmount, board, saved, next) : []
  const covered = items.filter((b) => b.toGo === 0).map((b) => b.name)
  const free = over + goalAmount // what the current goal could take
  const reach = goal ? buyPlan(goal, goalBal, board, saved, next).filter((b) => b.toGo && b.toGo <= free) : []
  const setGoal = (id: string, v: string) => setEdits({ ...edits, goals: { ...edits.goals, [id]: v } })

  const TITLES = [practice ? 'Payday, a practice run' : 'Your salary is in', 'Bills first', 'Everyday money', 'What you’re saving for', practice ? 'Then you’d move it' : 'Now move the money']
  const stop = step === 0 ? badNext : step === 2 ? !plan.dailyCap : step === 3 ? over < 0 && toGoals > 0 : false
  const leave = () => { if (moves) keepDraft(null); onDone() }
  const moved = moves ?? { goals: goalLines.filter((l) => amountOf(l) > 0).map((l) => [l.label, amountOf(l)] as [string, number]), mpesa: plan.dailyCap * 7, bills: [], buys: covered }

  return (
    <div className="full rise">
      <header className="pay-head">
        <div className="between" style={{ minHeight: 44 }}>
          <Wordmark w={78} />
          {step < LAST && <button className="btn ghost" style={{ height: 44, padding: '0 12px', color: 'var(--bone)' }} onClick={onDone}>{practice ? 'Close' : 'Finish later'}</button>}
        </div>
        {step < LAST && <>
          <div className="between" style={{ alignItems: 'baseline' }}>
            <span className="num" style={{ fontSize: 28, lineHeight: 1.1, fontWeight: 750, color: unplaced < 0 ? '#FF9A52' : undefined }} aria-live="polite">KES {kes(Math.abs(unplaced))}</span>
            <span className="small">{unplaced < 0 ? 'more than the salary' : !step ? 'to place' : step < 3 ? `left of ${kes(salary)}` : `spare, of ${kes(salary)}`}</span>
          </div>
          <div className="pay-bar" role="img" aria-label={`Step ${step + 1} of 4`}>{parts.map((p, i) => <i key={i} className={`p${i}`} style={{ width: `${i < step && salary ? Math.min(100, p / salary * 100) : 0}%` }} />)}</div>
        </>}
      </header>
      <main className="full-body" style={{ paddingBottom: 96 }}>
        <h1 ref={head} tabIndex={-1} className="h-display" style={{ fontSize: 40, outline: 'none' }}>{TITLES[step]}</h1>

        {step === 0 && <>
          <p className="body">{practice ? `This uses your usual KES ${kes(salary)}, from ${shortDay(start)}. Change anything you like; nothing is saved.` : `KES ${kes(salary)}. Four short steps, and nothing is set until the end.`}</p>
          {wasEarly && (
            <section className="stack" style={{ gap: 10 }}>
              <LineHead title="It came early. When does it start?" />
              <div className="thirds" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
                <button className={`btn${early ? ' on' : ''}`} aria-pressed={early} onClick={() => setEdits({ ...edits, early: true, next: undefined })}>{shortDay(usual!)}</button>
                <button className={`btn${early ? '' : ' on'}`} aria-pressed={!early} onClick={() => setEdits({ ...edits, early: false, next: undefined })}>{period.start === today ? 'Today' : shortDay(period.start)}</button>
              </div>
              <p className="small" style={{ margin: 0 }}>{early ? `Until ${shortDay(usual!)} you’re still spending what was left from the last pay.` : 'Everyday money comes out of this pay from now.'}</p>
            </section>
          )}
          <label className="field"><span className="label">{practice ? 'The payday after that' : 'Next payday'}</span>
            <input className="input" type="date" value={next} min={start} onChange={(e) => setEdits({ ...edits, next: e.target.value || undefined })} />
            <span className="small" style={badNext ? { color: '#FF9A52' } : undefined}>{badNext ? 'Pick a day after this pay starts.' : `It has to last ${days} days.`}</span></label>
          {!practice && (left.balance === undefined || fixBalance
            ? <section className="stack" style={{ gap: 10 }}><LineHead title="What do you have now, with this salary in?" /><BalanceForm key={String(left.balance)} balance={left.balance} onDone={left.balance === undefined ? undefined : () => setFixBalance(false)} /></section>
            : leftover !== undefined && leftover >= 0 && (
              <div className="between" style={{ gap: 16 }}>
                <span><b>KES {kes(leftover)}</b> was left from your last pay<span className="small" style={{ display: 'block' }}>It stays on top of this one.</span></span>
                <button className="textbtn" onClick={() => setFixBalance(true)}>Correct it</button>
              </div>
            ))}
        </>}

        {step === 1 && <>
          <p className="body">{due.length ? `Due before ${shortDay(next)}. This comes off the top.` : `Nothing is due before ${shortDay(next)}.`}{paid ? ` You’ve already paid KES ${kes(paid)} out of this pay.` : ''}</p>
          <div className="rows">
            {due.map((b, i) => {
              const bill = bills.find((x) => x.name === b.name && x.due === b.due)
              return (
                <div key={`${b.name}-${b.due}-${i}`} className="row-item">
                  <div style={{ flex: 1, minWidth: 0 }}><div className="t">{b.name}</div><div className="s">Due {shortDay(b.due)}</div></div>
                  <span className="num" style={{ fontWeight: 650 }}>{kes(b.amount)}</span>
                  {!practice && bill && <button className="btn sm" aria-label={`${b.name} is paid`} onClick={() => pay(bill, today)}>Paid</button>}
                </div>
              )
            })}
          </div>
          {!practice && (addBill ? <BillForm onDone={() => setAddBill(false)} /> : <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAddBill(true)}><Icon name="plus" size={16} />Add a bill</button>)}
          {!practice && due.length > 0 && <p className="small" style={{ margin: 0 }}>Paid logs the bill straight away and moves it to its next date.</p>}
        </>}

        {step === 2 && <>
          <p className="body">For {days} days, {shortDay(start)} to {shortDay(next)}.</p>
          <div className="rows">
            <Money label="Each day" note={`KES ${kes(plan.dailyCap * 7)} a week, ${kes(plan.dailyCap * days)} in all`} value={edits.cap ?? String(saved.dailyCap)} onChange={(v) => setEdits({ ...edits, cap: v })} />
            <Money label="Family" note="Once, from this pay" value={edits.family ?? String(saved.family)} onChange={(v) => setEdits({ ...edits, family: v })} />
          </div>
          {(plan.dailyCap !== saved.dailyCap || plan.family !== saved.family) && !practice && <p className="small" style={{ margin: 0 }}>This also becomes your plan from now on. You can change it back in Plan.</p>}
          {!plan.dailyCap && <p className="small" style={{ margin: 0, color: '#FF9A52' }}>Set an amount for each day.</p>}
        </>}

        {step === 3 && <>
          <p className="body">{over < 0 && !toGoals ? 'Bills and everyday money already take more than this pay, so nothing goes to goals this time.' : 'What’s left after the steps before. Anything you don’t place stays spare, for one-offs.'}</p>
          <div className="rows">
            {goalLines.filter((l) => l.goalId !== goal?.id).map((l) => <Money key={l.key} label={l.label} note={l.note} value={edits.goals?.[l.goalId!] ?? String(l.amount)} onChange={(v) => setGoal(l.goalId!, v)} />)}
            {goalLine && <Money label={goalLine.label} note={[edits.goals?.[goalLine.goalId!] === undefined && goalLine.note, goal && whatItBuys(goal, goalBal, goalAmount, board)].filter(Boolean).join(' ')} value={edits.goals?.[goalLine.goalId!] ?? String(goalLine.amount)} onChange={(v) => setGoal(goalLine.goalId!, v)} />}
          </div>
          {goal && goalLine && free > 0 && (
            <div className="chips" role="group" aria-label={`Quick amounts for ${goal.name}`}>
              {[['Usual', (goalLine.want ?? 0) <= free ? goalLine.want ?? 0 : 0] as const, ...reach.slice(0, 3).map((b) => [goal.wish ? `Up to ${b.name}` : 'The rest of it', b.toGo!] as const), ['Everything', free] as const]
                .filter(([, v], i, a) => v > 0 && a.findIndex(([, x]) => x === v) === i)
                .map(([l, v]) => <button key={l} className={`chip${goalAmount === v ? ' on' : ''}`} aria-pressed={goalAmount === v} onClick={() => { vibrate(10); setGoal(goal.id, String(v)) }}>{l}, {kes(v)}</button>)}
            </div>
          )}
          {goal?.wish && items.length > 0 && (
            <section>
              <LineHead title="Then you can buy" />
              <div className="items">
                {items.slice(0, 5).map((b, i) => (
                  <div key={`${b.name}-${i}`} className="item"><Check on={b.toGo === 0} /><span className="t">{b.name}</span><span className="n">{b.toGo === undefined ? 'No price yet' : b.toGo ? b.month ? `After ${monthOf(b.month)}’s salary` : `${kes(b.toGo)} to go` : 'Covered'}</span></div>
                ))}
              </div>
              {items.length > 5 && <p className="small" style={{ margin: '4px 0 0' }}>And {items.length - 5} more after that.</p>}
            </section>
          )}
          {stop && <p className="small" style={{ margin: 0, color: '#FF9A52' }}>That’s more than the salary. Put less into goals.</p>}
        </>}

        {step === 4 && <>
          <p className="body">{practice ? 'On the day, RANGE saves the split and gives you this list.' : 'RANGE has the split. It can’t touch M-Pesa or Ziidi, so these are yours to do.'}</p>
          <div className="items">
            {moved.goals.length > 0 && <Todo title={`Lock KES ${kes(moved.goals.reduce((a, [, v]) => a + v, 0))} in Ziidi`} note={moved.goals.map(([n, v]) => `${n} ${kes(v)}`).join(', ')} />}
            <Todo title={`Have KES ${kes(moved.mpesa)} in M-Pesa`} note={practice ? 'A week of everyday money' : 'Everyday money until Sunday'} />
            <Todo title={moved.ziidi === undefined ? 'Keep the rest in Ziidi, unlocked' : `Keep KES ${kes(moved.ziidi)} in Ziidi, unlocked`} note="Bills, later weeks and what’s spare" />
            {moved.bills.map((b) => <Todo key={`${b.name}-${b.due}`} title={`Pay ${b.name}, KES ${kes(b.amount)}`} note={`Due ${shortDay(b.due)}. Then tap Paid on it in Plan.`} />)}
            {moved.buys.length > 0 && <Todo title={`Buy ${moved.buys.join(', ')}`} note="Your goal covers it. Tap Bought in Goals when you have it." />}
          </div>
        </>}
      </main>
      <div className="full-foot">
        {step > 0 && step < LAST && <button className="btn lg" onClick={() => goTo(step - 1 as Step)}>Back</button>}
        {step < 3 && <button className="btn light lg" style={{ flex: 1 }} disabled={stop} onClick={() => goTo(step + 1 as Step)}>{['Next: bills', 'Next: everyday money', 'Next: goals'][step]}</button>}
        {step === 3 && <button className={`btn lg ${practice ? 'light' : 'primary cut stamp'}`} style={{ flex: 1 }} disabled={stop} onClick={split}>{practice ? 'Next: your list' : 'Split it'}</button>}
        {step === LAST && practice && <button className="btn lg" onClick={() => goTo(3)}>Back</button>}
        {step === LAST && <button className={`btn lg ${practice ? 'light' : 'primary cut stamp'}`} style={{ flex: 1 }} onClick={leave}>{practice ? 'Close' : 'Done'}</button>}
      </div>
    </div>
  )
}

/** Marks a bill paid from here, with a way back: the entry it logged and the date it moved. */
async function pay(b: Bill, today: string) {
  const made = await payBill(b, today)
  vibrate([30, 40, 30])
  toast(b.logToMoney === false ? `${b.name} marked paid` : `${b.name} paid, KES ${kes(b.amount)} logged`, () => db.transaction('rw', db.money, db.bills, async () => { if (made) await db.money.delete(made); await db.bills.put(b) }))
}

function Money({ label, note, value, onChange }: { label: string; note?: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="kv" style={{ padding: '10px 0' }}><span style={{ minWidth: 0, fontWeight: 600 }}>{label}{note && <span className="small" style={{ display: 'block', fontWeight: 400 }}>{note}</span>}</span>
      <input className="input num" inputMode="numeric" value={value} onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} style={{ width: 116, flex: 'none', textAlign: 'right' }} /></label>
  )
}

function Todo({ title, note }: { title: string; note: string }) {
  const [on, setOn] = useState(false)
  return (
    <button className={`item${on ? ' is-done' : ''}`} aria-pressed={on} onClick={() => { vibrate(15); setOn(!on) }} style={{ padding: '12px 0' }}>
      <Check on={on} /><span className="t">{title}<span className="small" style={{ display: 'block' }}>{note}</span></span>
    </button>
  )
}
