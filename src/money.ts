import { db, getKitOn, getKV, setKV, type Bill, type BoardItem, type Goal, type MoneyEntry } from './db'
import { addDays, ymd } from './lib'
import { daysBetween, nextDue, parseYmd, weekDays } from './life'

/*
  Money: the rules behind the Money screen, Today's money card, Capture, the share sheet,
  Review and Ask RANGE.

  The model:
  - A daily cap (KES 750) inside a weekly envelope of 7 x the cap, Monday to Sunday. "Safe to spend today" is
    what's left in the envelope spread over the days left, never more than the cap, minus today's spends.
    A heavy day lowers the days after it; a quiet day doesn't raise them, it grows Sunday's sweep to your goal.
  - The budget runs from one real payday to the next. Logging a salary starts a new stretch; you set when the next is due.
  - Big one-offs stay outside the envelope and come out of what's spare. Once nothing is spare, the daily amount drops.
  - Goals fill one at a time, in your order. Gigs, Sunday leftovers and part of each salary go to the current one.
  - RANGE Kit money rules (gigs and commission to the kit fund) only apply while RANGE Kit is switched on in Settings.

  Records stay in the existing `money` table so older screens keep working:
  - spent  = money out. `category`, `big` (outside the cap), `potId` (paid out of a pot), `preset`, `alt`.
  - earned = money in, with a `source`.
  - saved  = money moved into a pot (`goalId`). A negative amount moves money back out.
*/

export const CATEGORIES = ['Food', 'Transport', 'Airtime and data', 'Bills', 'Going out', 'Household', 'Personal', 'Family and gifts', 'Cash', 'Fees', 'Other'] as const
export type Category = typeof CATEGORIES[number]
export const SOURCES = [['salary', 'Salary'], ['gig', 'Design gig'], ['commission', 'RANGE Kit commission'], ['other', 'Other']] as const
export type Source = typeof SOURCES[number][0]
export const sourceLabel = (s?: string) => SOURCES.find(([k]) => k === s)?.[1] ?? 'Other'

/** `payday` is the usual day of the month, only used to guess the next date. `goal` goes to the current goal from each salary, `goalStep` once the loan is done. */
export interface MoneyPlan { salary: number; payday: number; dailyCap: number; family: number; goal: number; goalStep: { from: string; amount: number } }
export const DEFAULT_PLAN: MoneyPlan = { salary: 65000, payday: 30, dailyCap: 750, family: 1500, goal: 12000, goalStep: { from: '2027-05', amount: 19000 } }
/** Your saved numbers, or null before set-up. Plans saved by an older version get the newer fields filled in. */
export const getPlan = async (): Promise<MoneyPlan | null> => {
  const p = await getKV<Partial<MoneyPlan> | null>('moneyPlan', null)
  return p && { ...DEFAULT_PLAN, ...p }
}

/** One-tap spends, from your own day: the matatu, the Uber boda you want to cut, the work lunch. */
export interface Preset { label: string; amount: number; category: Category; alt?: number }
export const DEFAULT_PRESETS: Preset[] = [
  { label: 'Matatu', amount: 70, category: 'Transport' },
  { label: 'Uber boda', amount: 250, category: 'Transport', alt: 70 },
  { label: 'Work lunch', amount: 350, category: 'Food' },
  { label: 'Cheap lunch', amount: 200, category: 'Food' },
  { label: 'Snacks', amount: 0, category: 'Food' },
  { label: 'Matatu home', amount: 50, category: 'Transport' },
]
export const getPresets = () => getKV<Preset[]>('moneyPresets', DEFAULT_PRESETS)

/** `asOf` is the day the owed figure is true for, so an older text can't bring back a debt you've cleared. */
export interface Fuliza { limit: number; owed: number; due?: string; asOf?: string; updatedAt?: number }
export const DEFAULT_FULIZA: Fuliza = { limit: 1600, owed: 0 }
export const getFuliza = () => getKV<Fuliza>('fuliza', DEFAULT_FULIZA)

/* ───────────── the week's envelope ───────────── */

/** Counts against the daily cap: everyday spending, not big one-offs, not bills, not money paid out of a pot. */
export const isEveryday = (m: MoneyEntry) => m.kind === 'spent' && !m.big && !m.potId && m.category !== 'Bills'

export interface Envelope {
  cap: number; weekCap: number; days: string[]; perDay: number[]; spent: number; spentToday: number
  left: number; daysLeft: number; safe: number; pct: number
}
/** `daily` is what the money left until payday allows a day (see moneyLeft); below the cap, it takes over. */
export function envelope(entries: MoneyEntry[], dailyCap: number, today = ymd(), daily = dailyCap): Envelope {
  const days = weekDays(parseYmd(today))
  const mine = entries.filter((m) => isEveryday(m) && m.date >= days[0] && m.date <= days[6])
  const perDay = days.map((d) => mine.filter((m) => m.date === d).reduce((a, b) => a + b.amount, 0))
  const i = Math.max(0, days.indexOf(today))
  const before = perDay.slice(0, i).reduce((a, b) => a + b, 0)
  const spentToday = perDay[i] ?? 0
  const daysLeft = 7 - i
  const cap = Math.min(dailyCap, daily)
  const full = dailyCap * 7
  const weekCap = cap < dailyCap ? Math.min(full, before + cap * daysLeft) : full
  const allowance = Math.min(cap, Math.max(0, full - before) / daysLeft)
  const spent = perDay.reduce((a, b) => a + b, 0)
  return { cap, weekCap, days, perDay, spent, spentToday, left: weekCap - spent, daysLeft, safe: Math.round(allowance - spentToday), pct: weekCap ? spent / weekCap : spent ? 1 : 0 }
}

/** Amber at 80% of the week, red past it. */
export const envTone = (pct: number) => pct >= 1 ? 'var(--red)' : pct >= 0.8 ? 'var(--orange)' : 'var(--bone)'

export interface WeekWarning { spent: number; cap: number; left: number; days: number; from: string; to: string; perDay: number }
/** What to say when 80% of the week's money is gone with two or more days still to come after today. Null when there's nothing to warn about. */
export function weekWarning(e: Envelope): WeekWarning | null {
  const days = e.daysLeft - 1
  if (days < 2 || !e.spent || e.pct < 0.8) return null
  return { spent: e.spent, cap: e.weekCap, left: e.left, days, from: e.days[7 - days], to: e.days[6], perDay: Math.max(0, Math.floor(e.left / days)) }
}
/** The same warning in one line, for a toast. */
export const weekWarningLine = (w: WeekWarning) => w.left < 0 ? `This week is KES ${Math.round(-w.left).toLocaleString('en-KE')} over.` : `This week is at ${Math.round(w.spent).toLocaleString('en-KE')} of ${Math.round(w.cap).toLocaleString('en-KE')}.`
/** The warning as it stands now, for spends logged in one tap. */
export async function weekWarningNow(today = ymd()) {
  const [entries, plan, left] = await Promise.all([db.money.where('date').aboveOrEqual(ymd(addDays(parseYmd(today), -8))).toArray(), getPlan(), getMoneyLeft(today)])
  return weekWarning(envelope(entries, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today, left.daily))
}

/* ───────────── pots ───────────── */

export const potBalance = (entries: MoneyEntry[], id: string) =>
  entries.reduce((a, m) => a + (m.kind === 'saved' && m.goalId === id ? m.amount : 0) - (m.kind === 'spent' && m.potId === id ? m.amount : 0), 0)

/** What the pot should get this month: the step (e.g. 15,000 from May 2027) once it starts. */
export const potMonthly = (p: Goal, month = ymd().slice(0, 7)) => p.step && month >= p.step.from ? p.step.monthly : p.monthly ?? 0

/** Three months of bills plus three months of the everyday envelope. */
export function emergencyTarget(bills: Bill[], dailyCap: number) {
  const monthly = bills.filter((b) => b.cadence === 'monthly').reduce((a, b) => a + b.amount, 0)
  const yearly = bills.filter((b) => b.cadence === 'yearly').reduce((a, b) => a + b.amount, 0)
  return Math.round((monthly + yearly / 12 + dailyCap * 30) * 3)
}
export const potTarget = (p: Goal, bills: Bill[], dailyCap: number) => p.auto ? emergencyTarget(bills, dailyCap) : p.target

export interface PotStatus { tone: 'good' | 'behind' | 'none'; text: string }
export function potStatus(p: Goal, balance: number, target: number | null, today = ymd()): PotStatus {
  if (!target) return { tone: 'none', text: 'No target yet' }
  if (balance >= target) return { tone: 'good', text: 'Target reached' }
  const left = target - balance
  const fmt = (n: number) => n.toLocaleString('en-KE')
  if (!p.by) {
    const m = potMonthly(p)
    return m ? { tone: 'good', text: `About ${Math.ceil(left / m)} more month${Math.ceil(left / m) === 1 ? '' : 's'} at KES ${fmt(m)} a month` } : { tone: 'none', text: `KES ${fmt(left)} to go` }
  }
  // Each salary pays for the month after it, so count every month after this one up to the target month.
  let projected = balance
  const end = p.by.slice(0, 7)
  for (let d = parseYmd(`${today.slice(0, 7)}-01`), i = 0; i < 240; i++) {
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    const mo = ymd(d).slice(0, 7)
    if (mo > end) break
    projected += potMonthly(p, mo)
  }
  const when = parseYmd(p.by).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  if (projected >= target) return { tone: 'good', text: `On track: about KES ${fmt(Math.round(projected))} by ${when}` }
  const short = Math.round(target - projected)
  return { tone: 'behind', text: potMonthly(p) ? `At this pace about KES ${fmt(Math.round(projected))} by ${when}: KES ${fmt(short)} short.` : `Needs KES ${fmt(Math.ceil(left / Math.max(1, Math.round(daysBetween(today, p.by) / 30.4))))} a month to hit it by ${when}` }
}

/* ───────────── habits and the review ───────────── */

export interface HabitLine { key: string; n: number; total: number; extra: number }
/** Your one-tap spends plus snacks and Uber boda rides, with what the cheaper option would have cost. */
export function habitLines(spends: MoneyEntry[]): HabitLine[] {
  const by = new Map<string, HabitLine>()
  for (const m of spends) {
    if (m.kind !== 'spent') continue
    const key = m.preset ?? (/snack|juice|soda|crisps/i.test(m.note) ? 'Snacks' : /uber|bolt|boda/i.test(m.note) ? 'Uber boda' : null)
    if (!key) continue
    const r = by.get(key) ?? { key, n: 0, total: 0, extra: 0 }
    r.n++; r.total += m.amount; if (m.alt !== undefined) r.extra += Math.max(0, m.amount - m.alt)
    by.set(key, r)
  }
  return [...by.values()].sort((a, b) => b.total - a.total)
}

export interface PeriodMoney {
  days: number; under: number; over: number; everyday: number; capTotal: number
  heaviest?: { date: string; amount: number; top?: string }
  cats: { cat: string; amount: number; prev: number }[]
  habits: HabitLine[]; fees: number; fulizaFees: number
  intoPots: { goalId: string; amount: number }[]; sweep: number; earned: number
  tips: string[]
}

/**
 * The money side of a review: days under the cap, where it went against the period before, habits,
 * what went into pots, and a few tips worked out from your own numbers (no AI needed).
 */
export function periodMoney(entries: MoneyEntry[], o: { from: string; to: string; prevFrom: string; prevTo: string; cap: number; word: string; today?: string }): PeriodMoney {
  const today = o.today ?? ymd()
  const inP = (m: MoneyEntry, a: string, b: string) => m.date >= a && m.date <= b
  const rows = entries.filter((m) => inP(m, o.from, o.to))
  const prev = entries.filter((m) => inP(m, o.prevFrom, o.prevTo))
  const spends = rows.filter((m) => m.kind === 'spent')
  const fmt = (n: number) => Math.round(n).toLocaleString('en-KE')

  // Days so far in the period, each against the daily cap.
  const last = o.to < today ? o.to : today
  const perDay: { date: string; amount: number }[] = []
  for (let d = parseYmd(o.from); ymd(d) <= last; d = addDays(d, 1)) {
    const date = ymd(d)
    perDay.push({ date, amount: rows.filter((m) => m.date === date && isEveryday(m)).reduce((a, b) => a + b.amount, 0) })
  }
  const over = perDay.filter((d) => d.amount > o.cap).length
  const everyday = perDay.reduce((a, b) => a + b.amount, 0)
  const top = perDay.reduce<{ date: string; amount: number } | undefined>((a, b) => (b.amount > (a?.amount ?? 0) ? b : a), undefined)
  let heaviest: PeriodMoney['heaviest']
  if (top) {
    const cats: Record<string, number> = {}
    for (const m of rows.filter((r) => r.date === top.date && isEveryday(r))) cats[m.category ?? 'Other'] = (cats[m.category ?? 'Other'] ?? 0) + m.amount
    heaviest = { ...top, top: Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0] }
  }

  const byCat = (list: MoneyEntry[]) => {
    const out: Record<string, number> = {}
    for (const m of list.filter((r) => r.kind === 'spent')) out[m.category ?? 'Other'] = (out[m.category ?? 'Other'] ?? 0) + m.amount
    return out
  }
  const now = byCat(rows), before = byCat(prev)
  const cats = Object.keys({ ...now, ...before }).map((cat) => ({ cat, amount: now[cat] ?? 0, prev: before[cat] ?? 0 })).filter((c) => c.amount || c.prev).sort((a, b) => b.amount - a.amount || b.prev - a.prev)

  const habits = habitLines(spends)
  const feeRows = spends.filter((m) => m.category === 'Fees')
  const fulizaFees = feeRows.filter((m) => /fuliza/i.test(`${m.payee ?? ''} ${m.note}`)).reduce((a, b) => a + b.amount, 0)
  const fees = feeRows.reduce((a, b) => a + b.amount, 0)
  const pots = new Map<string, number>()
  for (const m of rows.filter((r) => r.kind === 'saved' && r.amount > 0 && r.goalId)) pots.set(m.goalId!, (pots.get(m.goalId!) ?? 0) + m.amount)
  const sweep = rows.filter((m) => m.kind === 'saved' && /what was left/i.test(m.note)).reduce((a, b) => a + b.amount, 0)
  const earned = rows.filter((m) => m.kind === 'earned').reduce((a, b) => a + b.amount, 0)

  // Tips, biggest money first. Each names the habit and what changing it is worth.
  const tips: string[] = []
  const boda = habits.find((h) => /boda/i.test(h.key))
  if (boda?.extra) tips.push(boda.n === 1
    ? `Uber boda: 1 ride, KES ${fmt(boda.extra)} more than the matatu. The matatu next time saves that.`
    : `Uber boda: ${boda.n} rides, KES ${fmt(boda.extra)} more than the matatu. Matatu for half of them next ${o.word} saves about KES ${fmt(boda.extra / 2)}.`)
  const snacks = habits.find((h) => /snack/i.test(h.key))
  if (snacks?.total) tips.push(`Snacks and juice: KES ${fmt(snacks.total)} over ${snacks.n} time${snacks.n === 1 ? '' : 's'}. Halving that saves about KES ${fmt(snacks.total / 2)}.`)
  if (over && heaviest) tips.push(`Over the cap on ${over} of ${perDay.length} day${perDay.length === 1 ? '' : 's'}. The heaviest was ${parseYmd(heaviest.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })} at KES ${fmt(heaviest.amount)}${heaviest.top ? `, mostly ${heaviest.top.toLowerCase()}` : ''}.`)
  if (fulizaFees) tips.push(`Fuliza cost KES ${fmt(fulizaFees)} in fees. Clearing it on payday stops the daily charge.`)
  if (fees - fulizaFees >= 50) tips.push(`M-Pesa fees: KES ${fmt(fees - fulizaFees)}. Paying a till (Buy Goods) instead of sending money costs you nothing.`)
  const jump = cats.filter((c) => c.prev > 0 && c.cat !== 'Fees' && c.amount - c.prev >= 500 && c.amount >= c.prev * 1.3).sort((a, b) => (b.amount - b.prev) - (a.amount - a.prev))[0]
  if (jump) tips.push(`${jump.cat} is up KES ${fmt(jump.amount - jump.prev)} on last ${o.word} (${fmt(jump.prev)} to ${fmt(jump.amount)}).`)
  if (!tips.length && perDay.length && spends.length) tips.push(`Under the cap every day so far. Keep it going: what's left in the week goes to your goal on Sunday.`)

  return {
    days: perDay.length, under: perDay.length - over, over, everyday, capTotal: o.cap * perDay.length, heaviest, cats,
    habits, fees, fulizaFees, intoPots: [...pots.entries()].map(([goalId, amount]) => ({ goalId, amount })).sort((a, b) => b.amount - a.amount),
    sweep, earned, tips: tips.slice(0, 4),
  }
}

/** One paragraph of the period's money for the AI draft. */
export function periodMoneyFacts(pm: PeriodMoney, potName: (id: string) => string, goalPace: string, word: string) {
  const fmt = (n: number) => Math.round(n).toLocaleString('en-KE')
  return [
    `Money this ${word}: under the daily cap on ${pm.under} of ${pm.days} days; everyday spending KES ${fmt(pm.everyday)} against a cap of ${fmt(pm.capTotal)}.`,
    pm.heaviest?.amount ? `Heaviest day ${pm.heaviest.date}: KES ${fmt(pm.heaviest.amount)}${pm.heaviest.top ? `, mostly ${pm.heaviest.top}` : ''}.` : '',
    pm.cats.length ? `By category (last ${word} in brackets): ${pm.cats.map((c) => `${c.cat} ${fmt(c.amount)} (${fmt(c.prev)})`).join(', ')}.` : '',
    pm.habits.length ? `Habits: ${pm.habits.map((h) => `${h.key} x${h.n} KES ${fmt(h.total)}${h.extra ? `, ${fmt(h.extra)} more than the cheaper option` : ''}`).join('; ')}.` : '',
    pm.fees ? `Fees KES ${fmt(pm.fees)} (Fuliza ${fmt(pm.fulizaFees)}).` : '',
    pm.intoPots.length ? `Into goals: ${pm.intoPots.map((p) => `${potName(p.goalId)} ${fmt(p.amount)}`).join(', ')}${pm.sweep ? `, including a Sunday sweep of ${fmt(pm.sweep)}` : ''}.` : 'Nothing moved into goals.',
    `Current goal: ${goalPace}`,
  ].filter(Boolean).join(' ')
}

/* ───────────── goals, one at a time ───────────── */

/** The goals that wait their turn, in your order. Emergency and other pots sit outside the queue. */
export const queueOf = (goals: Goal[]) => goals.filter((g) => g.queue !== undefined && !g.boughtAt).sort((a, b) => a.queue! - b.queue!)
/** What's still to buy for a goal whose target is its wishlist, in order. */
export const wishFor = (g: Goal, board: BoardItem[]) => board.filter((b) => b.potId === g.id && b.status === 'next').sort((a, b) => a.order - b.order)

/** The full price of a goal: its wishlist added up, or the target you typed. Null when there isn't one yet. */
export function goalPrice(g: Goal, board: BoardItem[]) {
  if (g.wish) return wishFor(g, board).reduce((a, b) => a + (b.price ?? 0), 0) || null
  return g.target
}
/** What has to be saved: the price less what selling the old one should bring in. */
export const goalToSave = (g: Goal, board: BoardItem[]) => { const p = goalPrice(g, board); return p === null ? null : Math.max(0, p - (g.sell ?? 0)) }

/** Full, so the next goal starts filling. A wishlist goal isn't full while something on it has no price. */
export function goalFull(g: Goal, balance: number, board: BoardItem[]) {
  if (g.wish) { const items = wishFor(g, board); return !items.length || (items.every((i) => i.price) && balance >= goalToSave(g, board)!) }
  const need = goalToSave(g, board)
  return need !== null && balance >= need
}
/** The goal money goes to now: the first in your order that isn't full. When all are full, the last one keeps going. */
export function currentGoal(goals: Goal[], entries: MoneyEntry[], board: BoardItem[]): Goal | undefined {
  const q = queueOf(goals)
  return q.find((g) => !goalFull(g, potBalance(entries, g.id), board)) ?? q[q.length - 1]
}
export async function getCurrentGoal() {
  const [goals, entries, board] = await Promise.all([db.goals.toArray(), db.money.toArray(), db.board.toArray()])
  return currentGoal(goals, entries, board)
}

/** What a salary in `month` puts into the current goal. */
export const goalMonthly = (plan: MoneyPlan, month: string) => month >= plan.goalStep.from ? plan.goalStep.amount : plan.goal
/** The month of the salary that covers `need` more, counting from the next payday. Null when nothing goes in. */
export function salaryThatCovers(need: number, plan: MoneyPlan, nextPayday: string): string | null {
  let got = 0
  for (let i = 0; i < 120; i++) {
    const d = parseYmd(`${nextPayday.slice(0, 7)}-01`)
    const month = ymd(new Date(d.getFullYear(), d.getMonth() + i, 1)).slice(0, 7)
    got += goalMonthly(plan, month)
    if (got >= need) return month
  }
  return null
}

/** One thing a goal is saving for. `toGo` counts everything above it in the list too, since those are bought first. */
export interface Buy { name: string; price?: number; toGo?: number; month?: string | null }
/** What a goal buys, in order, and the salary that covers each. A goal without a wishlist is one thing: itself. */
export function buyPlan(g: Goal, balance: number, board: BoardItem[], plan: MoneyPlan, nextPayday: string): Buy[] {
  const need = goalToSave(g, board)
  const items = g.wish ? wishFor(g, board).map((w) => ({ name: w.name, price: w.price, cost: w.price })) : [{ name: g.name, price: g.target ?? undefined, cost: need ?? undefined }]
  let sum = -(g.wish ? g.sell ?? 0 : 0)
  return items.map(({ name, price, cost }) => {
    if (cost === undefined || !price) return { name }
    sum += cost
    const toGo = Math.max(0, sum - balance)
    return { name, price, toGo, month: toGo ? salaryThatCovers(toGo, plan, nextPayday) : undefined }
  })
}

const listOf = (a: string[]) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`
/** What putting `amount` into a goal gets you, by name: "Covers Bedsheets, with KES 8,500 toward the Fridge". */
export function whatItBuys(g: Goal, balance: number, amount: number, board: BoardItem[]): string {
  const fmt = (n: number) => Math.round(n).toLocaleString('en-KE')
  if (amount <= 0) return ''
  if (!g.wish) { const need = goalToSave(g, board); return need ? `Brings it to ${fmt(balance + amount)} of ${fmt(need)}` : '' }
  let have = balance + (g.sell ?? 0) + amount
  const got: string[] = []
  for (const w of wishFor(g, board)) {
    if (!w.price) continue
    if (have < w.price) return `${got.length ? `Covers ${listOf(got)}` : ''}${have > 0 ? `${got.length ? ', with ' : ''}KES ${fmt(have)} toward ${w.name} (${fmt(w.price)})` : ''}`
    have -= w.price; got.push(w.name)
  }
  return got.length ? `Covers ${listOf(got)}` : ''
}

/* ───────────── income routing ───────────── */

export interface Move { goalId: string; amount: number; why: string }
/** Where extra money goes: gigs and commission to the current goal, or by the RANGE Kit rules while that's switched on. */
export interface IncomeTo { goal?: Goal; kitOn: boolean }
export const getIncomeTo = async (): Promise<IncomeTo> => ({ goal: await getCurrentGoal(), kitOn: await getKitOn() })
export function routeIncome(source: Source, amount: number, to: IncomeTo): Move[] {
  if (source !== 'gig' && source !== 'commission') return []
  if (!to.kitOn) return to.goal ? [{ goalId: to.goal.id, amount, why: `Extra money, to ${to.goal.name}` }] : []
  if (source === 'gig') return [{ goalId: 'kit', amount, why: 'Design gig: 100% to RANGE' }]
  const reserve = Math.round(amount * 0.1)
  return [{ goalId: 'reserve', amount: reserve, why: '10% damage reserve' }, { goalId: 'kit', amount: amount - reserve, why: 'Rest to the kit fund' }]
}

/* ───────────── from payday to payday ───────────── */

/** The stretch the budget covers. `split` = its salary has been divided up. `prev` puts it back if that salary was a mistake. */
export interface PayPeriod { start: string; next: string; split: boolean; prev?: Omit<PayPeriod, 'prev'> }

/** A first guess at the next payday: your usual day at least 20 days out, or the Friday before when that's a weekend. */
export function guessPayday(start: string, day: number) {
  const from = addDays(parseYmd(start), 20)
  const at = (m: number) => new Date(from.getFullYear(), m, Math.min(day, new Date(from.getFullYear(), m + 1, 0).getDate()))
  let d = at(from.getMonth())
  if (ymd(d) < ymd(from)) d = at(from.getMonth() + 1)
  return ymd(addDays(d, d.getDay() === 6 ? -1 : d.getDay() === 0 ? -2 : 0))
}
export async function getPeriod(today = ymd()): Promise<PayPeriod> {
  const saved = await getKV<PayPeriod | null>('payPeriod', null)
  return saved ?? { start: today, next: guessPayday(today, (await getPlan())?.payday ?? DEFAULT_PLAN.payday), split: true }
}
/** A salary came in: start a new stretch from that day. A second part within ten days, or an older one, joins the current stretch. */
export async function startPeriod(date: string) {
  const now = await getKV<PayPeriod | null>('payPeriod', null)
  if (now && daysBetween(now.start, date) < 10) return
  const plan = await getPlan() ?? DEFAULT_PLAN
  await setKV('payPeriod', { start: date, next: guessPayday(date, plan.payday), split: false, prev: now ? { start: now.start, next: now.next, split: now.split } : undefined } satisfies PayPeriod)
}
/** Deletes an entry. Deleting the salary that started a stretch, before it's split, goes back to the stretch before. */
export async function removeEntry(m: MoneyEntry) {
  await db.transaction('rw', db.money, db.kv, async () => {
    await db.money.delete(m.id!)
    const p = await getKV<PayPeriod | null>('payPeriod', null)
    if (m.source === 'salary' && p?.prev && !p.split && p.start === m.date) await setKV('payPeriod', p.prev)
  })
}

export interface DueBill { name: string; amount: number; due: string }
/** Every payment due before `before` (and from `from` on), so a monthly bill counts once for each time it falls due. */
export function billsDue(bills: Bill[], before: string, from = ''): DueBill[] {
  const out: DueBill[] = []
  for (const b of bills) {
    // Counted from the bill's own date each time, so a short February doesn't shift the months after it.
    for (let due = b.due, i = 0; due < before && i < 60 && !(b.ends && i && due > b.ends); i++, due = nextDue(b.due, b.cadence, b.day, i)) {
      if (due >= from) out.push({ name: b.name, amount: b.amount, due })
      if (b.cadence === 'once') break
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}

/** What you said you have in M-Pesa and unlocked Ziidi, and when. Goals are kept apart and aren't in it. */
export interface Balance { amount: number; at: number }
/** Entries logged since the balance was typed change it. One dated before that day was already in the figure. */
const sinceBalance = (m: MoneyEntry, b: Balance) => m.createdAt > b.at && m.date >= ymd(new Date(b.at))
export function balanceNow(entries: MoneyEntry[], b: Balance) {
  return entries.reduce((a, m) => !sinceBalance(m, b) ? a : a + (m.kind === 'earned' ? m.amount : m.kind === 'saved' ? -m.amount : m.potId ? 0 : -m.amount), b.amount)
}

export interface MoneyLeft {
  period: PayPeriod; today: string; days: number; dayNo: number; length: number; cap: number
  /** Undefined until you've typed a balance. The rest is only meaningful with one. */
  balance?: number; bills: DueBill[]; family: number; everyday: number; spentToday: number
  /** The balance less bills and family; `spare` also takes off everyday money. */
  free: number; spare: number
  /** What each day until payday can take, never above the cap. */
  daily: number
}
export function moneyLeft(o: { entries: MoneyEntry[]; bills: Bill[]; plan: MoneyPlan; period: PayPeriod; balance: Balance | null; today: string }): MoneyLeft {
  const { entries, plan, period, today } = o
  const cap = plan.dailyCap
  // Today and payday itself both count, in case the salary lands late in the day.
  const days = Math.max(1, daysBetween(today, period.next) + 1)
  const bills = billsDue(o.bills, period.next)
  const familySpent = entries.filter((m) => m.kind === 'spent' && !m.potId && m.category === 'Family and gifts' && m.date >= period.start).reduce((a, b) => a + b.amount, 0)
  const family = Math.max(0, plan.family - familySpent)
  const spentToday = entries.filter((m) => m.date === today && isEveryday(m)).reduce((a, b) => a + b.amount, 0)
  const everyday = cap * (days - 1) + Math.max(0, cap - spentToday)
  const base = { period, today, days, dayNo: Math.max(1, daysBetween(period.start, today) + 1), length: daysBetween(period.start, period.next) + 1, cap, bills, family, everyday, spentToday }
  if (!o.balance) return { ...base, free: 0, spare: 0, daily: cap }
  const balance = balanceNow(entries, o.balance)
  const free = balance - family - bills.reduce((a, b) => a + b.amount, 0)
  // Spread as it stood this morning, so spending today's money doesn't lower today's amount.
  return { ...base, balance, free, spare: free - everyday, daily: Math.max(0, Math.min(cap, Math.floor((free + spentToday) / days))) }
}
export async function getMoneyLeft(today = ymd()): Promise<MoneyLeft> {
  const [entries, bills, plan, period, balance] = await Promise.all([db.money.toArray(), db.bills.toArray(), getPlan(), getPeriod(today), getKV<Balance | null>('moneyBalance', null)])
  return moneyLeft({ entries, bills, plan: plan ?? DEFAULT_PLAN, period, balance, today })
}

/** What a one-off paid from spending money does to the daily amount. `short` = more than there is until payday. */
export function oneOffEffect(left: MoneyLeft, amount: number): { daily: number; short: number } {
  const daily = Math.floor((left.free + left.spentToday - amount) / left.days)
  return { daily: Math.max(0, Math.min(left.cap, daily)), short: Math.max(0, amount - left.free) }
}

export interface SplitLine { key: string; label: string; amount: number; note?: string; goalId?: string; want?: number }
/**
 * A salary divided up for its stretch: bills, family and everyday money first, then emergency, then the current goal.
 * When it doesn't stretch that far the goal gets less, never the bills.
 */
export function splitSalary(o: { plan: MoneyPlan; bills: DueBill[]; paid?: number; goals: Goal[]; goal?: Goal; kitOn: boolean; start: string; next: string; salary: number }): { lines: SplitLine[]; rest: number } {
  const { plan } = o
  const days = daysBetween(o.start, o.next) + 1
  const day = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const lines: SplitLine[] = o.bills.map((b, i) => ({ key: `bill-${i}`, label: b.name, amount: b.amount, note: `Due ${day(b.due)}` }))
  if (o.paid) lines.push({ key: 'paid', label: 'Bills already paid', amount: o.paid })
  if (plan.family) lines.push({ key: 'family', label: 'Family', amount: plan.family })
  lines.push({ key: 'everyday', label: `${plan.dailyCap.toLocaleString('en-KE')} a day for ${days} days`, amount: plan.dailyCap * days })
  let rest = o.salary - lines.reduce((a, l) => a + l.amount, 0)
  const month = o.start.slice(0, 7)
  const pots = o.goals.filter((g) => g.queue === undefined && (o.kitOn || !KIT_POTS.includes(g.id)) && potMonthly(g, month) > 0)
  const save = [...pots.map((g) => ({ g, want: potMonthly(g, month) })), ...(o.goal ? [{ g: o.goal, want: goalMonthly(plan, month) }] : [])]
  for (const { g, want } of save) {
    const amount = Math.min(want, Math.max(0, rest))
    lines.push({ key: `goal-${g.id}`, label: g.name, amount, goalId: g.id, want, note: amount < want ? `Usually ${want.toLocaleString('en-KE')}. This salary doesn't stretch that far.` : undefined })
    rest -= amount
  }
  return { lines, rest }
}
/** Pots that belong to RANGE Kit and stay out of sight while it's on hold. */
export const KIT_POTS = ['kit', 'reserve']

/* ───────────── categories ───────────── */

const CAT_RULES: [RegExp, Category][] = [
  [/fuliza|transaction cost|\bfee\b|charge/i, 'Fees'],
  [/uber|bolt|little cab|boda|matatu|\bfare\b|sacco|petrol|fuel|parking|taxi|\bbus\b|shell|rubis|total energies/i, 'Transport'],
  [/airtime|bundle|\bdata\b|okoa/i, 'Airtime and data'],
  [/\bloan\b|kplc|token|water|zuku|faiba|wifi|internet|netflix|spotify|showmax|dstv|gotv|\brent\b|subscription|youtube premium|icloud|adobe/i, 'Bills'],
  [/naivas|quickmart|carrefour|chandarana|cleanshelf|java|kfc|chicken|pizza|caf[eé]|restaurant|hotel|lunch|breakfast|dinner|snack|juice|bread|food|eatery|coffee|artcaffe|supermarket|mutura|chapati|githeri|fries/i, 'Food'],
  [/\bbar\b|club|lounge|cinema|imax|beer|drinks|event|ticket|concert/i, 'Going out'],
  [/household|soap|detergent|\bgas\b|utensil|furniture|mattress|duvet|sheets|fridge|microwave|hardware/i, 'Household'],
  [/barber|salon|kinyozi|clothes|shoes|pharmacy|chemist|\bgym\b|haircut|skincare/i, 'Personal'],
  [/\bmum\b|\bmom\b|mother|\bdad\b|father|family|gift|sister|brother|girlfriend|\bbabe\b|birthday/i, 'Family and gifts'],
  [/withdraw|agent/i, 'Cash'],
]
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
export const getPayeeCats = () => getKV<Record<string, Category>>('payeeCats', {})
/** Your earlier choice for this payee wins; otherwise a guess from the words. */
export function guessCategory(text: string, memory: Record<string, Category> = {}): Category {
  const k = norm(text)
  if (k && memory[k]) return memory[k]
  return CAT_RULES.find(([r]) => r.test(text))?.[1] ?? 'Other'
}
export async function rememberPayee(payee: string | undefined, category: Category) {
  if (!payee?.trim()) return
  const m = await getPayeeCats()
  if (m[norm(payee)] === category) return
  await setKV('payeeCats', { ...m, [norm(payee)]: category })
}
/** Takes back what `rememberPayee` learned, unless you've changed that payee again since. */
export async function forgetPayee(payee: string, learned: Category, before: Record<string, Category>) {
  const k = norm(payee), m = { ...await getPayeeCats() }
  if (m[k] !== learned || before[k] === learned) return
  if (before[k]) m[k] = before[k]; else delete m[k]
  await setKV('payeeCats', m)
}

/* ───────────── quick lines: "450 lunch" ───────────── */

/** "450 lunch", "spent 1,200 at java", "paid kes 300 for airtime". Null when there's no amount. */
export function parseQuick(text: string): { amount: number; note: string } | null {
  const m = text.match(/(?:kes|ksh|sh)?\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)(\s?k\b)?(?:\s?bob\b|\/=)?/i)
  if (!m) return null
  const amount = Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1))
  if (!amount) return null
  const note = (text.slice(0, m.index) + ' ' + text.slice((m.index ?? 0) + m[0].length))
    .replace(/\b(spent|paid|bought|kes|ksh|on|for|at|bob)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  return { amount, note }
}

/** Money words only: a bare number (a time, a frame rate) is not money. */
export const looksLikeMoney = (t: string) =>
  isMpesa(t) || /\b(kes|ksh|bob|spent|paid|bought|m-?pesa|payout|fuliza|lunch|fare|uber|boda|matatu|airtime)\b/i.test(t) && /\d/.test(t)

/* ───────────── M-Pesa texts ───────────── */

export type MpesaKind = 'spend' | 'income' | 'save' | 'unsave' | 'fuliza' | 'fuliza-repay' | 'unknown'
export interface MpesaTx {
  code: string; kind: MpesaKind; amount: number; payee: string; fee: number; date: string; balance?: number
  fuliza?: { owed: number; due?: string; fee: number } ; raw: string
}
const CODE = /\b([A-Z0-9]{10})\s+Confirmed/gi
const money = (s?: string) => s ? Number(s.replace(/[, ]/g, '').replace(/\.$/, '')) : 0
const AMT = 'Ksh\\s?([\\d,]+(?:\\.\\d{1,2})?)'
const POT_WORDS = /ziidi|m-?shwari|lock savings|money market|\bmmf\b|sanlam|cytonn|etica|lofty|kcb m-?pesa/i

export const isMpesa = (t: string) => /\b[A-Z0-9]{10}\s+Confirmed/i.test(t) && /Ksh/i.test(t)

function mpesaDate(t: string): string {
  const d = t.match(/on (\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*at/i)
  if (!d) return ymd()
  const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3])
  return `${y}-${String(d[2]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`
}
const clean = (s: string) => s.replace(/\s+for account\b.*$/i, '').replace(/\s+\d{9,12}\b/, '').replace(/[.\s]+$/, '').trim()

/** Splits pasted or shared text into M-Pesa confirmations and reads each one. */
export function parseMpesa(text: string): MpesaTx[] {
  const starts = [...text.matchAll(CODE)].map((m) => m.index!)
  return starts.map((s, i) => parseOne(text.slice(s, starts[i + 1] ?? text.length).replace(/\s+/g, ' ').trim()))
}

function parseOne(t: string): MpesaTx {
  const code = t.slice(0, 10).toUpperCase()
  const fee = money(t.match(new RegExp(`Transaction cost,?\\s?${AMT}`, 'i'))?.[1])
  const balance = t.match(new RegExp(`balance is\\s?${AMT}`, 'i'))?.[1]
  const base = { code, fee, date: mpesaDate(t), balance: balance ? money(balance) : undefined, raw: t }
  let m: RegExpMatchArray | null
  if ((m = t.match(new RegExp(`Fuliza M-?PESA amount is\\s?${AMT}`, 'i')))) {
    const f = money(t.match(new RegExp(`(?:Access Fee|Interest) charged\\s?${AMT}`, 'i'))?.[1])
    const owed = money(t.match(new RegExp(`outstanding amount is\\s?${AMT}`, 'i'))?.[1])
    const due = t.match(/due on (\d{1,2})\/(\d{1,2})\/(\d{2,4})/i)
    return { ...base, kind: 'fuliza', amount: money(m[1]), payee: 'Fuliza', fuliza: { owed, fee: f, due: due ? mpesaDate(`on ${due[1]}/${due[2]}/${due[3]} at`) : undefined } }
  }
  if ((m = t.match(new RegExp(`${AMT} from your M-?PESA has been used to (fully|partially) pay your outstanding Fuliza`, 'i')))) {
    const owed = m[2].toLowerCase() === 'fully' ? 0 : money(t.match(new RegExp(`outstanding amount is\\s?${AMT}`, 'i'))?.[1])
    return { ...base, kind: 'fuliza-repay', amount: money(m[1]), payee: 'Fuliza', fuliza: { owed, fee: 0 } }
  }
  if ((m = t.match(new RegExp(`You have received\\s?${AMT} from (.+?)(?: on \\d| New M-?PESA|\\.\\s)`, 'i')))) {
    const payee = clean(m[2])
    return { ...base, kind: POT_WORDS.test(payee) ? 'unsave' : 'income', amount: money(m[1]), payee }
  }
  if ((m = t.match(new RegExp(`${AMT} paid to (.+?)\\.?\\s+on \\d`, 'i')))) return { ...base, kind: 'spend', amount: money(m[1]), payee: clean(m[2]) }
  if ((m = t.match(new RegExp(`${AMT} sent to (.+?)\\s+on \\d`, 'i')))) {
    const payee = clean(m[2])
    return { ...base, kind: POT_WORDS.test(m[2]) ? 'save' : 'spend', amount: money(m[1]), payee }
  }
  if ((m = t.match(new RegExp(`${AMT} transferred to (.+?) account`, 'i')))) return { ...base, kind: 'save', amount: money(m[1]), payee: clean(m[2]) }
  if ((m = t.match(new RegExp(`${AMT} transferred from (.+?) account`, 'i')))) return { ...base, kind: 'unsave', amount: money(m[1]), payee: clean(m[2]) }
  if ((m = t.match(new RegExp(`Withdraw\\s?${AMT} from (.+?)\\s+New`, 'i')))) return { ...base, kind: 'spend', amount: money(m[1]), payee: `Cash · ${clean(m[2]).replace(/^\d+\s*-\s*/, '')}` }
  if ((m = t.match(new RegExp(`bought\\s?${AMT} of airtime`, 'i')))) return { ...base, kind: 'spend', amount: money(m[1]), payee: 'Airtime' }
  m = t.match(new RegExp(AMT, 'i'))
  return { ...base, kind: 'unknown', amount: money(m?.[1]), payee: '' }
}

/**
 * The code a text is logged under. A Fuliza notice can carry the same code as the payment it funded,
 * so its fee line gets its own code and doesn't hide the payment.
 */
export const txKey = (tx: MpesaTx) => tx.kind === 'fuliza' || tx.kind === 'fuliza-repay' ? `${tx.code}-fz` : tx.code

/** Codes already logged, so a text shared twice isn't counted twice. */
export async function knownCodes(codes: string[]) {
  const rows = await db.money.where('code').anyOf(codes).toArray()
  return new Set(rows.map((r) => r.code!))
}

/** The day a Fuliza figure is true for. Draw notices carry no date, but Fuliza is due 30 days after the draw. */
const fulizaAsOf = (tx: MpesaTx) => tx.kind === 'fuliza' && tx.fuliza?.due ? ymd(addDays(parseYmd(tx.fuliza.due), -30)) : tx.date

export interface ImportRow { tx: MpesaTx; as: 'spend' | 'income' | 'save' | 'unsave' | 'skip'; category: Category; source: Source; goalId: string; big: boolean }

/**
 * Logs the rows you kept, with fees as their own Fees line and Fuliza kept up to date.
 * Texts already logged, or pasted twice in one go, are skipped.
 */
export async function importMpesa(rows: ImportRow[]) {
  const now = Date.now()
  const seen = await knownCodes(rows.map((r) => txKey(r.tx)))
  let fz: Fuliza | null = null
  const to = await getIncomeTo()
  for (const r of rows) {
    const { tx } = r
    const key = txKey(tx)
    if (seen.has(key)) continue
    seen.add(key)
    if (tx.fuliza) {
      fz = fz ?? await getFuliza()
      const asOf = fulizaAsOf(tx)
      if (asOf >= (fz.asOf ?? '')) fz = { ...fz, owed: tx.fuliza.owed, due: tx.fuliza.owed ? tx.fuliza.due ?? fz.due : undefined, asOf, updatedAt: now }
      if (tx.fuliza.fee) await db.money.add({ kind: 'spent', amount: tx.fuliza.fee, note: 'Fuliza access fee', payee: 'Fuliza', category: 'Fees', code: key, date: tx.date, createdAt: now })
      continue
    }
    if (r.as === 'skip') continue
    const common = { note: tx.payee, payee: tx.payee, code: tx.code, date: tx.date, createdAt: now }
    if (r.as === 'spend') { await db.money.add({ ...common, kind: 'spent', amount: tx.amount, category: r.category, big: r.big || undefined }); await rememberPayee(tx.payee, r.category) }
    if (r.as === 'income') {
      await db.money.add({ ...common, kind: 'earned', amount: tx.amount, source: r.source })
      for (const mv of routeIncome(r.source, tx.amount, to)) if (mv.amount) await db.money.add({ kind: 'saved', amount: mv.amount, goalId: mv.goalId, note: mv.why, date: tx.date, createdAt: now })
      if (r.source === 'salary') await startPeriod(tx.date)
    }
    if (r.as === 'save') await db.money.add({ ...common, kind: 'saved', amount: tx.amount, goalId: r.goalId })
    if (r.as === 'unsave') await db.money.add({ ...common, kind: 'saved', amount: -tx.amount, goalId: r.goalId })
    if (tx.fee) await db.money.add({ kind: 'spent', amount: tx.fee, note: `M-Pesa fee · ${tx.payee}`, payee: 'M-Pesa', category: 'Fees', code: `${tx.code}-fee`, date: tx.date, createdAt: now })
  }
  if (fz) await setKV('fuliza', fz)
}

/* ───────────── bills and the wishlist ───────────── */

/**
 * Marks a bill paid: logs it as a Bills spend (unless the bill is set not to, because its M-Pesa text logs it)
 * and moves it to its next date, or removes a one-off or a finished loan. Returns the id of what it logged.
 */
export async function payBill(b: Bill, today = ymd()) {
  const id = b.logToMoney === false ? undefined : await db.money.add({ kind: 'spent', amount: b.amount, note: b.name, payee: b.name, category: 'Bills', date: today, createdAt: Date.now() })
  const day = b.day ?? parseYmd(b.due).getDate()
  const next = nextDue(b.due, b.cadence, day)
  if (b.cadence === 'once' || (b.ends && next > b.ends)) await db.bills.delete(b.id!)
  else await db.bills.update(b.id!, { due: next, day })
  return id
}

export const COOL_OFF_MS = 72 * 3600 * 1000
export const coolingLeft = (w: BoardItem, now = Date.now()) => Math.max(0, (w.addedAt ?? 0) + COOL_OFF_MS - now)

/* ───────────── facts for Ask RANGE ───────────── */

/** The orders the assistant can suggest changing: `w1` and `g1` in its records are the first of each. */
export async function orderRefs() {
  const [goals, board] = await Promise.all([db.goals.toArray(), db.board.toArray()])
  return { goals: queueOf(goals), wishes: board.filter((b) => b.status === 'next').sort((a, b) => a.order - b.order) }
}

export async function moneySnapshot() {
  const today = ymd()
  const from = ymd(addDays(new Date(), -92))
  const [plan, entries, pots, fz, bills] = await Promise.all([
    getPlan(), db.money.where('date').aboveOrEqual(from).toArray(), db.goals.orderBy('order').toArray(), getFuliza(), db.bills.toArray(),
  ])
  const [all, board, left, kitOn] = await Promise.all([db.money.toArray(), db.board.toArray(), getMoneyLeft(today), getKitOn()])
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const env = envelope(entries, cap, today, left.daily)
  const now = currentGoal(pots, all, board)
  const months = [...new Set(entries.map((m) => m.date.slice(0, 7)))].sort()
  const byMonth = months.map((mo) => {
    const rows = entries.filter((m) => m.date.startsWith(mo))
    const cats: Record<string, number> = {}
    for (const m of rows.filter((r) => r.kind === 'spent')) cats[m.category ?? 'Other'] = (cats[m.category ?? 'Other'] ?? 0) + m.amount
    const sum = (k: string) => rows.filter((r) => r.kind === k).reduce((a, b) => a + b.amount, 0)
    return `${mo}: earned ${sum('earned')}, spent ${sum('spent')}, moved to goals ${sum('saved')}. Spending by category: ${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${v}`).join(', ') || 'none'}`
  })
  const { goals: line, wishes } = await orderRefs()
  const warn = weekWarning(env)
  const perPayday = plan ?? DEFAULT_PLAN
  const longDay = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const salaryOf = (mo: string) => `${parseYmd(`${mo}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} salary`
  const saved = now ? potBalance(all, now.id) : 0
  const buys = now ? buyPlan(now, saved, board, perPayday, left.period.next) : []
  const next = buys.find((b) => b.toGo === undefined || b.toGo > 0)
  const buyLine = (b: Buy) => b.toGo === undefined ? `${b.name}: no price typed in yet` : `${b.name}, KES ${b.price}: ${b.toGo ? `KES ${b.toGo} still to save, counting what's above it. ${b.month ? `The ${salaryOf(b.month)} covers it` : 'No salary covers it yet'}` : 'there is enough for it now'}`
  // "Other" says nothing by itself, so each spend in it goes along with what it was called.
  const others = entries.filter((m) => m.kind === 'spent' && (m.category ?? 'Other') === 'Other').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40)
  const first = all.reduce((a, m) => m.kind === 'spent' && m.date < a ? m.date : a, today)
  const lastPay = all.filter((m) => m.kind === 'earned' && m.source === 'salary').sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  return {
    ...(now && {
      nextToBuy: next ? `${buyLine(next)}. ${now.wish ? `It's paid from ${now.name}, which holds KES ${saved}.` : `KES ${saved} is saved.`}` : `Nothing is waiting in ${now.name}.`,
      ...(now.wish && { buyingInOrder: buys.map(buyLine) }),
      nextSalaryDoes: `KES ${goalMonthly(perPayday, left.period.next.slice(0, 7))} of the salary on ${longDay(left.period.next)} is meant for ${now.name}. ${whatItBuys(now, saved, goalMonthly(perPayday, left.period.next.slice(0, 7)), board)}`,
    }),
    parkedForLater: board.filter((b) => b.status === 'later').map((b) => `${b.name}${b.price ? ` KES ${b.price}` : ''}`),
    salary: `${lastPay ? `The last one logged is KES ${lastPay.amount} on ${longDay(lastPay.date)}. ` : ''}The current budget runs from ${longDay(left.period.start)} to payday on ${longDay(left.period.next)}. A salary can come before the day its budget starts; until then the person spends what was left from the one before. So none in between isn't a missing payment.`,
    spendsLoggedSince: `${longDay(first)}. Any month before or around that is only partly recorded.`,
    insideOther: others.map((m) => `${m.date} KES ${m.amount} ${m.note.trim() || '(no label)'}${m.big ? ' [big one-off]' : ''}`),
    goalPerPayday: `KES ${perPayday.goal} goes into the current goal from each salary, KES ${perPayday.goalStep.amount} from ${perPayday.goalStep.from} on. Gigs and what's left on Sundays go there too.`,
    goalOrder: line.map((g, i) => `g${i + 1} ${g.name}`),
    wishlistOrder: wishes.map((w, i) => `w${i + 1} ${w.name}${w.price ? ` KES ${w.price}` : ' (no price yet)'}${w.potId ? ` from ${pots.find((p) => p.id === w.potId)?.name ?? w.potId}` : ''}`),
    ...(warn && { weekWarning: `KES ${warn.spent} of ${warn.cap} is gone with ${warn.days} days to come after today.` }),
    plan: plan ? `Salary KES ${plan.salary}. This stretch started ${left.period.start}; the next payday is expected ${left.period.next}. Daily cap KES ${plan.dailyCap}, so KES ${plan.dailyCap * 7} a week. Big one-offs come out of spare money; once that's gone the daily amount drops.` : 'Money plan not set up yet.',
    thisWeek: `Spent KES ${env.spent} of ${env.weekCap} this week (Mon to Sun). Safe to spend today: KES ${env.safe}. Days left: ${env.daysLeft}.`,
    moneyLeft: left.balance === undefined ? 'No balance typed in yet.' : `KES ${left.balance} in M-Pesa and unlocked Ziidi. Before payday: bills ${left.bills.reduce((a, b) => a + b.amount, 0)}, family ${left.family}, everyday ${left.everyday}. ${left.spare >= 0 ? `Spare: ${left.spare}` : `Short by ${-left.spare}, so the daily amount is ${left.daily}`}.`,
    goals: pots.filter((p) => !p.boughtAt && (kitOn || !KIT_POTS.includes(p.id))).map((p) => { const b = potBalance(all, p.id); const t = p.queue !== undefined ? goalToSave(p, board) : potTarget(p, bills, cap); return `${p.name}${p.id === now?.id ? ' (current goal, filling now)' : p.queue !== undefined ? ' (waits its turn)' : ''}: KES ${b}${t ? ` of ${t} to save` : ''}${p.sell ? `, plus about ${p.sell} from selling the ${p.sellName || 'old one'}` : ''}` }),
    fuliza: `Fuliza owed KES ${fz.owed} of a ${fz.limit} limit${fz.due ? `, due ${fz.due}` : ''}`,
    months: byMonth,
  }
}
