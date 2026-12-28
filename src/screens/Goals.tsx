import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, type BoardItem, type Goal, type MoneyEntry } from '../db'
import { kes, num, vibrate, ymd } from '../lib'
import { monthOf } from '../life'
import {
  coolingLeft, currentGoal, goalFull, goalMonthly, goalPrice, goalToSave, KIT_POTS, potBalance, potMonthly, potStatus, potTarget, queueOf, salaryThatCovers, wishFor,
  type MoneyLeft, type MoneyPlan,
} from '../money'
import { Icon, Seg } from '../ui/bits'
import { Section } from '../ui/layout'
import { toast } from '../ui/toast'
import { openMoneyLog } from './MoneyLog'

/** Buys a wishlist item: logs the spend out of its goal and ticks it off. */
export async function buyItem(w: BoardItem, goals: Goal[]) {
  const goal = goals.find((p) => p.id === w.potId)
  const id = w.price ? await db.money.add({ kind: 'spent', amount: w.price, note: w.name, category: 'Household', big: true, potId: goal?.id, date: ymd(), createdAt: Date.now() }) : undefined
  await db.board.update(w.id!, { status: 'done', boughtAt: Date.now() })
  vibrate([30, 40, 30])
  toast(`${w.name} bought${w.price ? `, KES ${kes(w.price)} from ${goal?.name ?? 'spending money'}` : ''}`, async () => { if (id) await db.money.delete(id); await db.board.put(w) })
}

/** When an item on the current goal's list can be bought: the ones above it come first. */
export function itemWhen(w: BoardItem, items: BoardItem[], balance: number, plan: MoneyPlan, left: MoneyLeft): { ready: boolean; text: string } {
  const need = items.slice(0, items.findIndex((i) => i.id === w.id) + 1).reduce((a, b) => a + (b.price ?? 0), 0)
  if (balance >= need) { const cool = coolingLeft(w); return cool > 0 ? { ready: false, text: `Cooling off, ${Math.ceil(cool / 3600000)} hours left` } : { ready: true, text: 'Ready to buy' } }
  const month = salaryThatCovers(need - balance, plan, left.period.next)
  return { ready: false, text: month ? `After ${monthOf(month)}’s salary` : `KES ${kes(need - balance)} to go` }
}

export default function Goals({ entries, plan, left }: { entries: MoneyEntry[]; plan: MoneyPlan; left: MoneyLeft }) {
  const goals = useLiveQuery(() => db.goals.orderBy('order').toArray(), [])
  const board = useLiveQuery(() => db.board.orderBy('order').toArray(), [])
  const bills = useLiveQuery(() => db.bills.toArray(), []) ?? []
  const kitOn = useLiveQuery(() => getKitOn(), [])
  const [adding, setAdding] = useState(false)
  if (!goals || !board) return null
  const queue = queueOf(goals), now = currentGoal(goals, entries, board)
  const emergency = goals.find((g) => g.id === 'emergency')
  const bal = (g: Goal) => potBalance(entries, g.id)
  const others = goals.filter((g) => g.queue === undefined && g.id !== 'emergency' && !g.boughtAt && (bal(g) !== 0 || kitOn && KIT_POTS.includes(g.id) || ![...KIT_POTS, 'bigbuys'].includes(g.id)))
  const got = goals.filter((g) => g.boughtAt)
  const move = async (g: Goal, by: -1 | 1) => {
    const i = queue.indexOf(g), other = queue[i + by]
    if (!other) return
    const list = [...queue]; [list[i], list[i + by]] = [other, g]
    await db.transaction('rw', db.goals, async () => { for (const [n, x] of list.entries()) await db.goals.update(x.id, { queue: n + 1 }) })
  }
  return (
    <div className="grid-12">
      <Section className="c7" title="One at a time" label="The next starts when this one is full">
        <div className="stack" style={{ gap: 'var(--gap)' }}>
          {queue.map((g, i) => <GoalCard key={g.id} g={g} now={g.id === now?.id} balance={bal(g)} board={board} goals={goals} plan={plan} left={left}
            up={i ? () => move(g, -1) : undefined} down={i < queue.length - 1 ? () => move(g, 1) : undefined} />)}
          {adding ? <NewGoal onDone={() => setAdding(false)} order={goals.length + 1} place={queue.length + 1} /> : <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />New goal</button>}
        </div>
      </Section>
      <Section className="c5" title="Alongside">
        <div className="stack" style={{ gap: 'var(--gap)' }}>
          {emergency && <PotCard p={emergency} balance={bal(emergency)} target={potTarget(emergency, bills, plan.dailyCap)} />}
          {others.map((p) => <PotCard key={p.id} p={p} balance={bal(p)} target={potTarget(p, bills, plan.dailyCap)} />)}
          {got.length > 0 && <p className="small" style={{ margin: 0 }}>Bought: {got.map((g) => g.name).join(', ')}</p>}
        </div>
      </Section>
    </div>
  )
}

function GoalCard({ g, now, balance, board, goals, plan, left, up, down }: { g: Goal; now: boolean; balance: number; board: BoardItem[]; goals: Goal[]; plan: MoneyPlan; left: MoneyLeft; up?: () => void; down?: () => void }) {
  const [open, setOpen] = useState<'edit' | 'buy' | null>(null)
  if (open === 'edit') return <GoalForm p={g} balance={balance} up={up} down={down} onDone={() => setOpen(null)} />
  const price = goalPrice(g, board), need = goalToSave(g, board), full = goalFull(g, balance, board)
  const items = g.wish ? wishFor(g, board) : []
  const step = plan.goalStep.amount !== plan.goal && plan.goalStep.from > left.period.next.slice(0, 7) ? `, ${kes(plan.goalStep.amount)} from ${monthOf(plan.goalStep.from)}` : ''
  const old = g.sellName || 'old one'
  return (
    <div className="card">
      <div className="between" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 10, minWidth: 0 }}><span style={{ fontSize: 18, fontWeight: 650, color: now ? undefined : 'var(--muted)' }}>{g.name}</span>{now && <span className="pill next">Now</span>}</div>
        <button className="textbtn quiet" aria-label={`Edit ${g.name}`} onClick={() => setOpen('edit')}>Edit</button>
      </div>
      {now && <p className="small" style={{ margin: '2px 0 12px' }}>{kes(goalMonthly(plan, left.period.next.slice(0, 7)))} from each salary{step}, plus gigs and Sunday leftovers.</p>}
      {(now || balance !== 0) && <>
        <Seg pct={need ? balance / need * 100 : 0} h={8} />
        <p style={{ margin: '8px 0 0', fontSize: 16 }}>KES {kes(balance)}{need ? ` of ${kes(need)}` : ' saved'}</p>
      </>}
      {!g.wish && (price ? <p className="small" style={{ margin: '4px 0 0' }}>Costs about KES {kes(price)}.{g.sell ? ` Selling the ${old} covers about ${kes(g.sell)}, so save ${kes(need!)}.` : ''}</p>
        : <p className="small" style={{ margin: '4px 0 0' }}>No target yet. Add one with Edit when you know the price.</p>)}
      {g.note && <p className="small" style={{ margin: '4px 0 0' }}>{g.note}</p>}
      {g.wish && <div className="rows" style={{ marginTop: 8 }}>
        {items.map((w) => {
          const st = !w.price ? null : now ? itemWhen(w, items, balance, plan, left) : null
          return (
            <div key={w.id} className="row-item" style={{ gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}><div className="t">{w.name}</div>{st && <div className="s" style={{ color: st.ready ? 'var(--bone)' : undefined }}>{st.text}</div>}{!w.price && <PriceEdit w={w} />}</div>
              {w.price && <span className="num" style={{ fontWeight: 650 }}>{kes(w.price)}</span>}
              {st?.ready && <button className="btn sm" onClick={() => buyItem(w, goals)}>Bought</button>}
            </div>
          )
        })}
        {!items.length && <p className="empty">Nothing on the list. Add things in <a className="link" href="#/money/wishlist">Wishlist</a>.</p>}
        {items.some((i) => !i.price) && <p className="small" style={{ margin: 0, paddingTop: 12 }}>Add the missing prices so RANGE can tell you when each one fits.</p>}
      </div>}
      {!g.wish && full && balance > 0 && open !== 'buy' && <p style={{ margin: '12px 0 0', fontSize: 16 }}>{g.sell ? `Your savings and the ${old} cover it now. This is the time to sell it.` : 'You can buy it now.'}</p>}
      {open === 'buy' ? <BuyForm g={g} balance={balance} price={price ?? 0} onDone={() => setOpen(null)} /> : (now || balance > 0 || g.wish) && (
        <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          {!g.wish && full && balance > 0 && <button className="btn sm light" onClick={() => setOpen('buy')}>I bought it</button>}
          {(now || balance > 0) && <button className="btn sm" onClick={() => openMoneyLog({ mode: 'move', potId: g.id })}><Icon name="plus" size={15} />Add money</button>}
          {g.wish && <a className="btn sm" href="#/money/wishlist">Edit the list</a>}
        </div>
      )}
    </div>
  )
}

/** Bought: the price comes out of the goal, the old one's sale goes in, and anything over moves to the next goal. */
function BuyForm({ g, balance, price, onDone }: { g: Goal; balance: number; price: number; onDone: () => void }) {
  const [cost, setCost] = useState(String(price || ''))
  const [sold, setSold] = useState(g.sell ? String(g.sell) : '')
  const over = balance + num(sold) - num(cost)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!num(cost)) return
    const date = ymd(), createdAt = Date.now(), ids: number[] = []
    await db.transaction('rw', db.money, db.goals, db.board, async () => {
      const add = async (m: Omit<MoneyEntry, 'date' | 'createdAt'>) => { ids.push(await db.money.add({ ...m, date, createdAt })) }
      if (num(sold)) {
        await add({ kind: 'earned', amount: num(sold), note: `Sold the ${g.sellName || 'old one'}`, source: 'other' })
        await add({ kind: 'saved', amount: num(sold), goalId: g.id, note: `Sold the ${g.sellName || 'old one'}` })
      }
      if (over < 0) await add({ kind: 'saved', amount: -over, goalId: g.id, note: 'From spending money' })
      await add({ kind: 'spent', amount: num(cost), note: g.name, category: 'Personal', big: true, potId: g.id })
      await db.goals.update(g.id, { boughtAt: createdAt })
      if (over > 0) {
        const next = currentGoal(await db.goals.toArray(), await db.money.toArray(), await db.board.toArray())
        await add({ kind: 'saved', amount: -over, goalId: g.id, note: next ? `To ${next.name}` : 'Back to spending money' })
        if (next) await add({ kind: 'saved', amount: over, goalId: next.id, note: `Left over from ${g.name}` })
      }
    })
    vibrate([30, 40, 30, 40, 60]); onDone()
    toast(`${g.name} bought`, () => db.transaction('rw', db.money, db.goals, async () => { await db.money.bulkDelete(ids); await db.goals.put(g) }))
  }
  return (
    <form onSubmit={save} className="stack" style={{ gap: 12, marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">What it cost, KES</span><input className="input" inputMode="numeric" autoFocus value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{g.sellName ? `Sold the ${g.sellName} for` : 'Sold the old one for'}</span><input className="input" inputMode="numeric" value={sold} onChange={(e) => setSold(e.target.value)} placeholder="0" /></label>
      </div>
      <p className="small" style={{ margin: 0 }}>{over < 0 ? `KES ${kes(-over)} comes from spending money.` : over > 0 ? `KES ${kes(over)} left over goes to the next goal.` : 'That uses the goal exactly.'}</p>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn sm" onClick={onDone}>Cancel</button><button className="btn sm light" disabled={!num(cost)}>Save</button></div>
    </form>
  )
}

function PotCard({ p, balance, target }: { p: Goal; balance: number; target: number | null }) {
  const [edit, setEdit] = useState(false)
  if (edit) return <GoalForm p={p} balance={balance} onDone={() => setEdit(false)} />
  const st = potStatus(p, balance, target), monthly = potMonthly(p)
  return (
    <div className="card">
      <div className="between" style={{ gap: 8 }}><span style={{ fontSize: 18, fontWeight: 650 }}>{p.name}</span><button className="textbtn quiet" aria-label={`Edit ${p.name}`} onClick={() => setEdit(true)}>Edit</button></div>
      {monthly > 0 && <p className="small" style={{ margin: '2px 0 12px' }}>{kes(monthly)} from each salary{p.id === 'emergency' ? ', alongside the current goal' : ''}.</p>}
      {!!target && <Seg pct={balance / target * 100} h={8} />}
      <p style={{ margin: '8px 0 0', fontSize: 16 }}>KES {kes(balance)}{target ? ` of ${kes(target)}` : ''}</p>
      <p className="small" style={{ margin: '4px 0 0' }}>{p.auto ? 'Three months of bills and everyday money. ' : ''}{target ? `${st.text}.` : ''}</p>
      <div className="row" style={{ gap: 8, marginTop: 14 }}>
        <button className="btn sm" onClick={() => openMoneyLog({ mode: 'move', potId: p.id })}><Icon name="plus" size={15} />Add money</button>
        {balance > 0 && <button className="btn sm" onClick={() => openMoneyLog({ mode: 'spend', big: true, potId: p.id })}>Spend from it</button>}
      </div>
    </div>
  )
}

function GoalForm({ p, balance, up, down, onDone }: { p: Goal; balance: number; up?: () => void; down?: () => void; onDone: () => void }) {
  const queued = p.queue !== undefined
  const [name, setName] = useState(p.name)
  const [target, setTarget] = useState(p.target ? String(p.target) : '')
  const [monthly, setMonthly] = useState(p.monthly ? String(p.monthly) : '')
  const [sellName, setSellName] = useState(p.sellName ?? '')
  const [sell, setSell] = useState(p.sell ? String(p.sell) : '')
  const [note, setNote] = useState(p.note)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    await db.goals.update(p.id, { name: name.trim() || p.name, note: note.trim(), ...(p.auto || p.wish ? {} : { target: num(target) || null }), ...(queued ? { sell: num(sell) || undefined, sellName: sellName.trim() || undefined } : { monthly: num(monthly) || undefined }) })
    onDone()
  }
  // Deleting a goal with money in it would hide that money, so it has to be moved out first.
  const remove = async () => {
    const items = await db.board.filter((b) => b.potId === p.id).toArray()
    await db.transaction('rw', db.goals, db.board, async () => {
      await db.board.toCollection().modify((b) => { if (b.potId === p.id) delete b.potId })
      await db.goals.delete(p.id)
    })
    toast(`${p.name} deleted`, () => db.transaction('rw', db.goals, db.board, async () => { await db.goals.put(p); await db.board.bulkPut(items) }))
  }
  const f = (label: string, v: string, set: (v: string) => void, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) =>
    <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{label}</span><input className="input" value={v} onChange={(e) => set(e.target.value)} {...extra} /></label>
  const kept = ['kit', 'reserve', 'emergency', 'home'].includes(p.id)
  return (
    <form onSubmit={save} className="card stack" style={{ gap: 12 }}>
      {f('Name', name, setName)}
      {!p.auto && !p.wish && f('Price, KES', target, setTarget, { inputMode: 'numeric' })}
      {p.wish && <p className="small" style={{ margin: 0 }}>The target is your wishlist added up. Change prices and order in Wishlist.</p>}
      {queued && !p.wish && <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{f('What you’d sell', sellName, setSellName, { placeholder: 'Old phone' })}{f('Should bring in, KES', sell, setSell, { inputMode: 'numeric' })}</div>}
      {!queued && f('From each salary, KES', monthly, setMonthly, { inputMode: 'numeric' })}
      {f('Note', note, setNote)}
      {queued && (up || down) && <div className="row" style={{ gap: 8 }}>{up && <button type="button" className="btn sm" onClick={up}>Move earlier</button>}{down && <button type="button" className="btn sm" onClick={down}>Move later</button>}</div>}
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save</button></div>
      {!kept && (balance === 0 ? <button type="button" className="textbtn quiet" onClick={remove}>Delete this goal</button>
        : <p className="small" style={{ margin: 0 }}>To delete this, move its KES {kes(balance)} to another goal or back to spending money first.</p>)}
    </form>
  )
}

function NewGoal({ onDone, order, place }: { onDone: () => void; order: number; place: number }) {
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  return (
    <form className="card stack" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await db.goals.add({ id: `pot-${Date.now()}`, name: name.trim(), book: 'personal', target: num(target) || null, note: '', order, queue: place }); onDone() }}>
      <label className="field"><span className="label">Goal</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Trip to Diani" /></label>
      <label className="field"><span className="label">Price, KES (optional)</span><input className="input" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Add goal</button></div>
    </form>
  )
}

export function PriceEdit({ w }: { w: BoardItem }) {
  const [on, setOn] = useState(false)
  const [v, setV] = useState(String(w.price ?? ''))
  if (!on) return <button className="textbtn quiet" onClick={() => setOn(true)}>{w.price ? 'Change price' : 'Add price'}</button>
  return (
    <form className="row" style={{ gap: 6, marginTop: 6 }} onSubmit={async (e) => { e.preventDefault(); await db.board.update(w.id!, { price: num(v) || undefined }); setOn(false) }}>
      <input className="input" aria-label={`Price of ${w.name}`} inputMode="numeric" autoFocus value={v} onChange={(e) => setV(e.target.value)} style={{ width: 120 }} /><button className="btn sm light">Set</button>
    </form>
  )
}
