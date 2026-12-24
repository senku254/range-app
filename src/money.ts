import { db, getKV, setKV, type Bill, type BoardItem, type Goal, type MoneyEntry } from './db'
import { addDays, ymd } from './lib'
import { daysBetween, nextDue, parseYmd, weekDays } from './life'

/*
  Money: the rules behind the Money screen, Today's money card, Capture, the share sheet,
  Review and Ask RANGE.

  The model is the plan you set on 6 December 2026:
  - A daily cap (KES 750) inside a weekly envelope of 7 x the cap, Monday to Sunday. "Safe to spend today" is
    what's left in the envelope spread over the days left, never more than the cap, minus today's spends.
    A heavy day lowers the days after it; a quiet day doesn't raise them, it grows Sunday's sweep to the kit fund.
  - Big one-offs (an appliance, rent) stay outside the envelope.
  - Payday (end of month, onto M-Pesa) gets split into bills, pots and the everyday envelope.
  - Design-gig money goes 100% to the RANGE Kit fund; RANGE Kit commission puts 10% in the damage reserve.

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

export interface MoneyPlan { salary: number; payday: number; dailyCap: number; family: number }
export const DEFAULT_PLAN: MoneyPlan = { salary: 65000, payday: 30, dailyCap: 750, family: 1500 }
export const getPlan = () => getKV<MoneyPlan | null>('moneyPlan', null)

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
export function envelope(entries: MoneyEntry[], dailyCap: number, today = ymd()): Envelope {
  const days = weekDays(parseYmd(today))
  const weekCap = dailyCap * 7
  const mine = entries.filter((m) => isEveryday(m) && m.date >= days[0] && m.date <= days[6])
  const perDay = days.map((d) => mine.filter((m) => m.date === d).reduce((a, b) => a + b.amount, 0))
  const i = Math.max(0, days.indexOf(today))
  const before = perDay.slice(0, i).reduce((a, b) => a + b, 0)
  const spentToday = perDay[i] ?? 0
  const daysLeft = 7 - i
  const allowance = Math.min(dailyCap, Math.max(0, weekCap - before) / daysLeft)
  const spent = perDay.reduce((a, b) => a + b, 0)
  return { cap: dailyCap, weekCap, days, perDay, spent, spentToday, left: weekCap - spent, daysLeft, safe: Math.round(allowance - spentToday), pct: spent / weekCap }
}

/** Amber at 80% of the week, red past it. */
export const envTone = (pct: number) => pct >= 1 ? 'var(--red)' : pct >= 0.8 ? 'var(--orange)' : 'var(--bone)'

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
  // Payday at the end of each month pays for the next, so count every month after this one up to the target month.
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
  return { tone: 'behind', text: potMonthly(p) ? `At this pace about KES ${fmt(Math.round(projected))} by ${when}: KES ${fmt(short)} short.${p.book === 'business' ? ' Gigs and commission close the gap.' : ''}` : `Needs KES ${fmt(Math.ceil(left / Math.max(1, Math.round(daysBetween(today, p.by) / 30.4))))} a month to hit it by ${when}` }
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
  if (!tips.length && perDay.length && spends.length) tips.push(`Under the cap every day so far. Keep it going: what's left in the week goes to the kit fund on Sunday.`)

  return {
    days: perDay.length, under: perDay.length - over, over, everyday, capTotal: o.cap * perDay.length, heaviest, cats,
    habits, fees, fulizaFees, intoPots: [...pots.entries()].map(([goalId, amount]) => ({ goalId, amount })).sort((a, b) => b.amount - a.amount),
    sweep, earned, tips: tips.slice(0, 4),
  }
}

/** One paragraph of the period's money for the AI draft. */
export function periodMoneyFacts(pm: PeriodMoney, potName: (id: string) => string, kitPace: string, word: string) {
  const fmt = (n: number) => Math.round(n).toLocaleString('en-KE')
  return [
    `Money this ${word}: under the daily cap on ${pm.under} of ${pm.days} days; everyday spending KES ${fmt(pm.everyday)} against a cap of ${fmt(pm.capTotal)}.`,
    pm.heaviest?.amount ? `Heaviest day ${pm.heaviest.date}: KES ${fmt(pm.heaviest.amount)}${pm.heaviest.top ? `, mostly ${pm.heaviest.top}` : ''}.` : '',
    pm.cats.length ? `By category (last ${word} in brackets): ${pm.cats.map((c) => `${c.cat} ${fmt(c.amount)} (${fmt(c.prev)})`).join(', ')}.` : '',
    pm.habits.length ? `Habits: ${pm.habits.map((h) => `${h.key} x${h.n} KES ${fmt(h.total)}${h.extra ? `, ${fmt(h.extra)} more than the cheaper option` : ''}`).join('; ')}.` : '',
    pm.fees ? `Fees KES ${fmt(pm.fees)} (Fuliza ${fmt(pm.fulizaFees)}).` : '',
    pm.intoPots.length ? `Into pots: ${pm.intoPots.map((p) => `${potName(p.goalId)} ${fmt(p.amount)}`).join(', ')}${pm.sweep ? `, including a Sunday sweep of ${fmt(pm.sweep)}` : ''}.` : 'Nothing moved into pots.',
    `Kit fund: ${kitPace}`,
  ].filter(Boolean).join(' ')
}

/* ───────────── income routing ───────────── */

export interface Move { goalId: string; amount: number; why: string }
/** Your rules: gig money all goes to RANGE; commission puts 10% aside for damage, the rest in the kit fund. */
export function routeIncome(source: Source, amount: number): Move[] {
  if (source === 'gig') return [{ goalId: 'kit', amount, why: 'Design gig: 100% to RANGE' }]
  if (source === 'commission') {
    const reserve = Math.round(amount * 0.1)
    return [{ goalId: 'reserve', amount: reserve, why: '10% damage reserve' }, { goalId: 'kit', amount: amount - reserve, why: 'Rest to the kit fund' }]
  }
  return []
}

/* ───────────── payday ───────────── */

export interface PaydayLine { key: string; label: string; amount: number; kind: 'bill' | 'pot' | 'envelope' | 'family'; goalId?: string; note?: string }
/** Next payday on or after `from`: the plan's day, or the month's last day if shorter. */
export function nextPayday(day: number, from = new Date()) {
  const at = (y: number, m: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()))
  const t = at(from.getFullYear(), from.getMonth())
  return ymd(t) >= ymd(from) ? t : at(from.getFullYear(), from.getMonth() + 1)
}
/** The payday that's open now: the one just gone for six days after it, otherwise the next one. */
export const currentPayday = (day: number, now = new Date()) => nextPayday(day, addDays(now, -6))
/** Payday window: from 3 days before payday to 6 days after, until the split is done. */
export function inPaydayWindow(day: number, now = new Date()) {
  const next = currentPayday(day, now)
  const d = daysBetween(ymd(now), ymd(next))
  return d <= 3 && d >= -6 ? ymd(next).slice(0, 7) : null
}

export function paydayLines(plan: MoneyPlan, bills: Bill[], pots: Goal[], month: string): PaydayLine[] {
  const lines: PaydayLine[] = []
  for (const b of bills.filter((b) => b.cadence === 'monthly' && (!b.ends || b.ends.slice(0, 7) >= month))) lines.push({ key: `bill-${b.id}`, label: b.name, amount: b.amount, kind: 'bill', note: 'Set aside, pay when due' })
  const yearly = bills.filter((b) => b.cadence === 'yearly').reduce((a, b) => a + b.amount, 0)
  if (yearly) lines.push({ key: 'yearly', label: 'Yearly renewals ÷ 12', amount: Math.round(yearly / 12), kind: 'bill', note: 'Set aside' })
  for (const p of pots) { const m = potMonthly(p, month); if (m) lines.push({ key: `pot-${p.id}`, label: p.name, amount: m, kind: 'pot', goalId: p.id }) }
  if (plan.family) lines.push({ key: 'family', label: 'Family and people', amount: plan.family, kind: 'family', note: 'Spend when needed' })
  lines.push({ key: 'env', label: `Everyday · ${plan.dailyCap.toLocaleString('en-KE')} a day x 30`, amount: plan.dailyCap * 30, kind: 'envelope', note: 'Stays on M-Pesa' })
  return lines
}

/* ───────────── categories ───────────── */

const CAT_RULES: [RegExp, Category][] = [
  [/fuliza|transaction cost|\bfee\b|charge/i, 'Fees'],
  [/uber|bolt|little cab|boda|matatu|\bfare\b|sacco|petrol|fuel|parking|taxi|\bbus\b|shell|rubis|total energies/i, 'Transport'],
  [/airtime|bundle|\bdata\b|okoa/i, 'Airtime and data'],
  [/kplc|token|water|zuku|faiba|wifi|internet|netflix|spotify|showmax|dstv|gotv|\brent\b|subscription|youtube premium|icloud|adobe/i, 'Bills'],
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
      for (const mv of routeIncome(r.source, tx.amount)) if (mv.amount) await db.money.add({ kind: 'saved', amount: mv.amount, goalId: mv.goalId, note: mv.why, date: tx.date, createdAt: now })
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
 * and moves it to its next date, or removes a one-off or a finished loan.
 */
export async function payBill(b: Bill, today = ymd()) {
  if (b.logToMoney !== false) await db.money.add({ kind: 'spent', amount: b.amount, note: b.name, payee: b.name, category: 'Bills', date: today, createdAt: Date.now() })
  const next = nextDue(b.due, b.cadence)
  if (b.cadence === 'once' || (b.ends && next > b.ends)) await db.bills.delete(b.id!)
  else await db.bills.update(b.id!, { due: next })
}

export const COOL_OFF_MS = 72 * 3600 * 1000
export const coolingLeft = (w: BoardItem, now = Date.now()) => Math.max(0, (w.addedAt ?? 0) + COOL_OFF_MS - now)

/* ───────────── facts for Today, the briefing and Ask RANGE ───────────── */

export async function moneySnapshot() {
  const today = ymd()
  const from = ymd(addDays(new Date(), -92))
  const [plan, entries, pots, fz, bills] = await Promise.all([
    getPlan(), db.money.where('date').aboveOrEqual(from).toArray(), db.goals.orderBy('order').toArray(), getFuliza(), db.bills.toArray(),
  ])
  const all = await db.money.toArray()
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const env = envelope(entries, cap, today)
  const months = [...new Set(entries.map((m) => m.date.slice(0, 7)))].sort()
  const byMonth = months.map((mo) => {
    const rows = entries.filter((m) => m.date.startsWith(mo))
    const cats: Record<string, number> = {}
    for (const m of rows.filter((r) => r.kind === 'spent')) cats[m.category ?? 'Other'] = (cats[m.category ?? 'Other'] ?? 0) + m.amount
    const sum = (k: string) => rows.filter((r) => r.kind === k).reduce((a, b) => a + b.amount, 0)
    return `${mo}: earned ${sum('earned')}, spent ${sum('spent')}, moved to pots ${sum('saved')}. Spending by category: ${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${c} ${v}`).join(', ') || 'none'}`
  })
  return {
    plan: plan ? `Salary KES ${plan.salary} on about day ${plan.payday} of the month (onto M-Pesa). Daily cap KES ${plan.dailyCap}, so KES ${plan.dailyCap * 7} a week. Big one-offs sit outside the cap.` : 'Money plan not set up yet.',
    thisWeek: `Spent KES ${env.spent} of ${env.weekCap} this week (Mon to Sun). Safe to spend today: KES ${env.safe}. Days left: ${env.daysLeft}.`,
    pots: pots.map((p) => { const b = potBalance(all, p.id); const t = potTarget(p, bills, cap); return `${p.name} (${p.book ?? 'personal'}${p.home ? `, kept in ${p.home}` : ''}): KES ${b}${t ? ` of ${t}` : ''}${p.by ? ` by ${p.by}` : ''}` }),
    fuliza: `Fuliza owed KES ${fz.owed} of a ${fz.limit} limit${fz.due ? `, due ${fz.due}` : ''}`,
    months: byMonth,
  }
}
