import { clashText } from './clash'
import { db, getKV, setKV, type MoneyEntry } from './db'
import { addDays, kes, ymd } from './lib'
import { daysBetween, dueText, parseYmd, shortDay } from './life'
import { buyPlan, currentGoal, DEFAULT_PLAN, envelope, getPeriod, getPlan, isEveryday, moneyLeft, potBalance, weekWarning, type Balance, type Envelope } from './money'
import { nameShield } from './names'
import { eventsOn, eventTime, type CalCache } from './online'
import { sleepAndTraining } from './patterns'
import { currentRoutine, sessionMinutes, weekday } from './routine'
import { beforePush } from './sync'

/*
  What the 8 AM and 8 PM reminders say, and the one extra alert about the week's money. RANGE works the lines out
  here from your own records, for the week ahead, and they go up with every sync. The database only picks the day's
  line and sends it (supabase/reminders.sql), so a reminder says what the app would, and no assistant money is spent.
  A line about a later day is written as if nothing more gets logged. Logging anything writes them all again.
*/

const KEY = 'reminderLines'
const DAYS = 7

export interface DayLines { am: string; pm: string; money?: { kind: string; title: string; body: string } }
export interface ReminderLines { days: Record<string, DayLines> }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const lower = (s: string) => s[0].toLowerCase() + s.slice(1)
/** "Tuesday" this past week, "21 Dec" before that. */
const since = (d: string, day: string) => daysBetween(d, day) < 7 ? parseYmd(d).toLocaleDateString('en-GB', { weekday: 'long' }) : shortDay(d)

/** The everyday spend that took the most this week, when it's one thing bought more than once. Bills and one-offs are never in it. */
export function topSpend(entries: MoneyEntry[], days: string[]): { label: string; amount: number } | undefined {
  const by = new Map<string, { label: string; amount: number; n: number }>()
  let all = 0
  for (const m of entries) {
    if (!isEveryday(m) || m.date < days[0] || m.date > days[6]) continue
    all += m.amount
    const label = m.note.trim() || (m.category === 'Other' ? '' : m.category ?? '')
    if (!label) continue
    const row = by.get(label.toLowerCase()) ?? { label, amount: 0, n: 0 }
    row.amount += m.amount; row.n++
    by.set(label.toLowerCase(), row)
  }
  const top = [...by.values()].filter((r) => r.n > 1).sort((a, b) => b.amount - a.amount)[0]
  return top && top.amount >= all / 4 ? top : undefined
}

export async function buildLines(now = new Date()): Promise<ReminderLines> {
  const today = ymd(now)
  const [entries, plan, period, bills, balance, goals, board, jobs, tasks, errands, cal, routine, shield] = await Promise.all([
    db.money.toArray(), getPlan(), getPeriod(today), db.bills.toArray(), getKV<Balance | null>('moneyBalance', null),
    db.goals.orderBy('order').toArray(), db.board.toArray(),
    db.jobs.filter((j) => j.stage < 4 && !!j.due).sortBy('due'), db.tasks.filter((t) => !t.done).toArray(), db.errands.filter((e) => !e.done && !!e.due).toArray(),
    getKV<CalCache | null>('calendarCache', null), currentRoutine(), nameShield(),
  ])
  const training = routine ? await db.training.where('date').aboveOrEqual(ymd(addDays(now, -7))).toArray() : []
  const events = cal?.events ?? []
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const lastSpend = entries.reduce((a, m) => m.kind === 'spent' && m.date > a && m.date <= today ? m.date : a, '')
  const goal = currentGoal(goals, entries, board)
  /** People you check in with don't show up on a lock screen, so a line with a name in it is left out. */
  const ok = (t?: string) => t && shield.hide(t) === t ? t : undefined

  const moneyAt = (day: string) => {
    if (!plan) return null
    const left = moneyLeft({ entries, bills, plan, period, balance, today: day })
    const env = envelope(entries, cap, day, left.daily)
    return { left, env, warn: weekWarning(env) }
  }
  const stale = (day: string) => `Nothing logged since ${since(lastSpend, day)}. Add what you’ve spent and today’s amount will be right.`

  const morningMoney = (day: string, fresh: boolean): string | undefined => {
    const m = moneyAt(day)
    if (!m) return
    if (day === period.next) return 'Payday is expected today. When it lands, add it in Money and RANGE helps you divide it.'
    if (day > period.next) return `Payday was expected on ${shortDay(period.next)}. Add it in Money once it’s in.`
    if (!fresh) return lastSpend ? stale(day) : undefined
    const { env, warn, left } = m
    if (left.balance !== undefined && !left.daily) return `Nothing is spare until payday on ${shortDay(period.next)}. Must-haves only today.`
    if (warn && env.left <= 0) return `This week’s KES ${kes(env.weekCap)} is used up with ${plural(env.daysLeft, 'day')} left, counting today. Must-haves only until Monday.`
    if (warn) return `KES ${kes(Math.max(0, env.safe))} is safe to spend today. The week is at ${kes(env.spent)} of ${kes(env.weekCap)} with ${plural(env.daysLeft, 'day')} left, counting today.`
    if (env.safe <= 0) return 'This week’s money is used up. A new week starts on Monday.'
    return `KES ${kes(env.safe)} is safe to spend today.${left.daily < cap ? ' That’s what lasts until payday.' : ''}`
  }

  const eveningMoney = (day: string, fresh: boolean): string | undefined => {
    const m = moneyAt(day)
    if (!m || (!fresh && !lastSpend)) return
    if (!fresh) return `Nothing logged since ${since(lastSpend, day)}. Add what you remember.`
    const { env, warn, left } = m
    const today = env.spentToday ? `KES ${kes(env.spentToday)} spent today` : ''
    // Once payday has come, the amounts wait for the salary.
    if (day >= period.next) return today ? `${today}.` : 'No spends logged today. Add any you missed.'
    const spare = Math.max(0, Math.min(env.left, left.balance === undefined ? env.left : left.spare))
    if (weekday(day) === 6 && spare > 0 && goal) return `KES ${kes(spare)} is left from this week. Log anything else from today, then it can go toward ${ok(buys(day).find((b) => b.toGo)?.name) ?? ok(goal.name) ?? 'your goal'}.`
    if (warn && env.left <= 0) return `${overBy(env)} with ${plural(warn.days, 'day')} to come.`
    if (warn) return `${kes(env.spent)} of this week’s KES ${kes(env.weekCap)} is gone. KES ${kes(warn.perDay)} a day gets you to Sunday.`
    if (!today) return 'No spends logged today. Add any you missed.'
    return `${today}, ${env.safe ? `${kes(Math.abs(env.safe))} ${env.safe > 0 ? 'under' : 'over'}` : 'right on'} today’s amount.`
  }
  const overBy = (env: Envelope) => env.left < 0 ? `This week is KES ${kes(-env.left)} over` : 'This week’s money is used up'

  const buys = (day: string) => goal ? buyPlan(goal, potBalance(entries, goal.id), board, plan ?? DEFAULT_PLAN, period.next > day ? period.next : day).filter((b) => !!b.price) : []

  /** The day's own thing, the most pressing one first. */
  const morningThing = (day: string): string | undefined => {
    const next = ymd(addDays(parseYmd(day), 1))
    const say: (string | undefined)[] = jobs.filter((j) => j.due === day || j.due === next).map((j) => `${j.title} is due ${dueText(j.due, day).toLowerCase()}.`)
    // A job that stays late for days stops hiding everything else.
    const late = jobs.filter((j) => j.due < day).reverse(), tell = (j: typeof jobs[number]) => `${j.title} is ${dueText(j.due, day)}.`
    say.push(...late.filter((j) => daysBetween(j.due, day) <= 3).map(tell))
    for (const j of jobs) if (j.due > next && daysBetween(day, j.due) <= 5) { const c = clashText(events, j.due, j.title, day); if (c) say.push(`${j.title} is ${lower(c)}`) }
    const n = routine?.sessions.findIndex((s, i) => s.day === weekday(day) && !doneIn(day, i)) ?? -1
    if (routine && n >= 0) say.push(`${routine.sessions[n].name} is on today, ${sessionMinutes(routine.sessions[n])} minutes.`)
    const buy = weekday(day) === 0 && plan ? buys(day)[0] : undefined
    if (buy) say.push(buy.toGo ? `Next to buy: ${buy.name}, with KES ${kes(buy.toGo)} still to save.` : `There’s enough saved for ${buy.name} now.`)
    const list = [...tasks.filter((t) => t.date <= day).sort((a, b) => b.date.localeCompare(a.date) || a.createdAt - b.createdAt), ...errands.filter((e) => e.due <= day)].map((t) => t.title).filter((t) => ok(t))
    if (list.length) say.push(list.length === 1 ? `On the list: ${list[0]}.` : `${list.length} things on the list. First: ${list[0]}.`)
    say.push(...late.map(tell))
    return say.find((s) => ok(s))
  }
  const doneIn = (day: string, i: number) => { const mon = ymd(addDays(parseYmd(day), -weekday(day))); return training.some((t) => t.of === `${routine!.id}|${i}` && t.date >= mon && t.date <= day) }

  const pattern = await sleepAndTraining(today)
  const eveningThing = (day: string): string | undefined => {
    const next = ymd(addDays(parseYmd(day), 1))
    const say: (string | undefined)[] = jobs.filter((j) => j.due <= next).sort((a, b) => Number(b.due === next) - Number(a.due === next)).map((j) => j.due === next ? `${j.title} is due tomorrow.` : j.due === day ? `${j.title} was due today and is still open.` : undefined)
    if (weekday(day) === 2) say.push(pattern)
    const first = eventsOn(events, next).sort((a, b) => Number(a.allDay) - Number(b.allDay) || a.start.localeCompare(b.start))[0]
    if (first) say.push(first.allDay ? `Tomorrow: ${first.title}, all day.` : `Tomorrow starts with ${first.title} at ${eventTime(first)}.`)
    const n = routine?.sessions.findIndex((s, i) => s.day === weekday(next) && !doneIn(next, i)) ?? -1
    if (routine && n >= 0) say.push(`${routine.sessions[n].name} is on tomorrow, ${sessionMinutes(routine.sessions[n])} minutes.`)
    return say.find((s) => ok(s))
  }

  const alertAt = (day: string): DayLines['money'] => {
    const m = moneyAt(day)
    if (!m?.warn || day >= period.next) return
    const { env, warn } = m
    const top = topSpend(entries, env.days), over = env.left <= 0
    // Before anything is spent today, today is one of the days the money has to cover.
    const perDay = env.spentToday ? warn.perDay : Math.floor(env.left / env.daysLeft)
    const most = top && ok(top.label) ? ` ${top.label} took KES ${kes(top.amount)} of it.` : ''
    return {
      kind: `money-${env.days[0]}-${over ? 100 : 80}`,
      title: over ? overBy(env) : `${kes(env.spent)} of this week’s KES ${kes(env.weekCap)} is gone`,
      body: over ? `${plural(warn.days, 'day')} to come after today.${most}` : `KES ${kes(perDay)} a day gets you to Sunday.${most}`,
    }
  }

  const days: Record<string, DayLines> = {}
  for (let i = 0; i < DAYS; i++) {
    const day = ymd(addDays(now, i))
    // The day after RANGE was last open still starts from what was logged. After that, the amounts would be guesses.
    const fresh = i < 2
    const money = fresh ? alertAt(day) : undefined
    days[day] = {
      am: [morningMoney(day, fresh), morningThing(day) ?? 'One minute to pick your one thing.'].filter(Boolean).join(' '),
      pm: [eveningMoney(day, fresh), eveningThing(day) ?? 'One minute to pick tomorrow’s one thing.'].filter(Boolean).join(' '),
      ...(money && { money }),
    }
  }
  return { days }
}

/** Writes the lines when they've changed. Runs just before each sync, so they travel with whatever was logged. */
export async function writeLines(now = new Date()) {
  const next = await buildLines(now)
  if (JSON.stringify(await getKV<ReminderLines | null>(KEY, null)) !== JSON.stringify(next)) await setKV(KEY, next)
}
export const startLines = () => beforePush(() => writeLines())

/** The next reminder's words, for Settings. */
export async function nextLine(now = new Date()): Promise<{ when: string; text: string } | null> {
  const lines = (await getKV<ReminderLines | null>(KEY, null))?.days
  const h = now.getHours(), day = lines?.[ymd(h < 20 ? now : addDays(now, 1))]
  if (!day) return null
  return h < 8 ? { when: 'today at 8 AM', text: day.am } : h < 20 ? { when: 'today at 8 PM', text: day.pm } : { when: 'tomorrow at 8 AM', text: day.am }
}
