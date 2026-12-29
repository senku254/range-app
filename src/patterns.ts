import { db } from './db'
import { addDays, ymd } from './lib'
import { daysBetween, parseYmd, shortDay, weekDays } from './life'

/*
  Counts and averages across sleep, training and habits, worked out here so the assistant only has to read
  them. Models are poor at counting days in a table, and these are the numbers a pattern has to rest on.
*/

const DAYS = 42
/** The sleep line used in You: seven hours or more is a good night. */
const GOOD = 7
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const dow = (d: string) => (parseYmd(d).getDay() + 6) % 7
const mean = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null
const next = (d: string) => ymd(addDays(parseYmd(d), 1))

async function sixWeeks(today: string) {
  const start = ymd(addDays(parseYmd(today), -DAYS))
  const [training, court, nights, habits, ticks] = await Promise.all([
    db.training.where('date').aboveOrEqual(start).toArray(),
    db.court.where('date').aboveOrEqual(start).toArray(),
    db.sleep.where('date').aboveOrEqual(start).toArray(),
    db.habits.orderBy('order').toArray(),
    db.habitDays.where('date').aboveOrEqual(start).toArray(),
  ])
  const first = [...training, ...court, ...nights, ...ticks].reduce((a, r) => r.date < a ? r.date : a, today)
  // Up to yesterday: today isn't over, so something not done yet isn't a miss.
  const days = Array.from({ length: Math.max(0, daysBetween(first, today)) }, (_, i) => ymd(addDays(parseYmd(first), i)))
  const sleep = new Map(nights.map((n) => [n.date, n.hours]))
  const went = new Set(court.filter((c) => c.status === 'went').map((c) => c.date))
  const sessions = (d: string) => (went.has(d) ? 1 : 0) + training.filter((t) => t.date === d).length
  const active = days.filter((d) => sessions(d)), rest = days.filter((d) => !sessions(d))
  const good = days.filter((d) => (sleep.get(d) ?? 0) >= GOOD), short = days.filter((d) => sleep.has(d) && sleep.get(d)! < GOOD)
  return { first, days, sleep, sessions, active, rest, good, short, training, habits, ticks }
}

export async function bodyPatterns(today = ymd()): Promise<string[]> {
  const { first, days, sleep, sessions, active, rest, good, short, training, habits, ticks } = await sixWeeks(today)
  if (!days.length) return []
  const hours = (ds: string[]) => ds.flatMap((d) => sleep.has(d) ? [sleep.get(d)!] : [])
  const avg = (ds: string[]) => { const h = hours(ds); return h.length ? `${mean(h)}h over ${h.length} night${h.length === 1 ? '' : 's'}` : 'none logged' }
  const of = (ds: string[], yes: (d: string) => boolean) => `${ds.filter(yes).length} of ${ds.length}`
  const effort = (ds: string[]) => { const e = training.filter((t) => ds.includes(t.date)).map((t) => t.effort); return e.length ? `${mean(e)} of 5 over ${e.length}` : 'none logged' }

  const out = [
    `Covers ${days.length} day${days.length === 1 ? '' : 's'}, from ${shortDay(first)} to yesterday. A training day is one with court or a logged session: ${active.length} of ${days.length}. Sleep was logged on ${hours(days).length} nights, averaging ${mean(hours(days)) ?? 0}h.`,
    `Sleep the night before a training day: ${avg(active)}. Before a day without training: ${avg(rest)}.`,
    `Sleep the night after a training day: ${avg(active.map(next))}. After a day without: ${avg(rest.map(next))}.`,
    `Trained on ${of(good, (d) => sessions(d) > 0)} days after a night of ${GOOD}h or more, and on ${of(short, (d) => sessions(d) > 0)} after a shorter one.`,
    `Average effort after ${GOOD}h or more: ${effort(good)}. After a shorter night: ${effort(short)}.`,
    `Training sessions by weekday: ${DOW.map((n, i) => `${n} ${days.filter((d) => dow(d) === i).reduce((a, d) => a + sessions(d), 0)}`).join(', ')}.`,
    // A night is stored on the morning it ended, so Friday and Saturday nights are Saturday and Sunday mornings.
    `Sleep on Friday and Saturday nights: ${avg(days.filter((d) => dow(d) >= 5))}. Other nights: ${avg(days.filter((d) => dow(d) < 5))}.`,
    `Sessions per week, oldest first: ${[...new Set(days.map((d) => weekDays(parseYmd(d))[0]))].map((m) => `${shortDay(m)}: ${days.filter((d) => weekDays(parseYmd(d))[0] === m).reduce((a, d) => a + sessions(d), 0)}`).join(', ')}.`,
  ]
  for (const h of habits) {
    const done = new Set(ticks.filter((t) => t.habitId === h.id).map((t) => t.date))
    const from = ymd(new Date(h.createdAt)), since = (ds: string[]) => ds.filter((d) => d >= from || done.has(d)), yes = (d: string) => done.has(d)
    if (!since(days).length) continue
    out.push(`Habit "${h.name}": done ${of(since(days), yes)} days. On training days ${of(since(active), yes)}, on others ${of(since(rest), yes)}. After ${GOOD}h or more of sleep ${of(since(good), yes)}, after less ${of(since(short), yes)}. Monday to Friday ${of(since(days.filter((d) => dow(d) < 5)), yes)}, weekends ${of(since(days.filter((d) => dow(d) >= 5)), yes)}.`)
  }
  return out
}

/** One line for an evening reminder, only when the gap is wide and rests on enough nights. */
export async function sleepAndTraining(today = ymd()): Promise<string | undefined> {
  const ENOUGH = 8
  const { sleep, sessions, active, rest, good, short } = await sixWeeks(today)
  const went = (ds: string[]) => ds.filter((d) => sessions(d)).length
  if (good.length >= ENOUGH && short.length >= ENOUGH && went(good) / good.length - went(short) / short.length >= 0.3)
    return `Lately you trained on ${went(good)} of ${good.length} days after ${GOOD} hours or more of sleep, and on ${went(short)} of ${short.length} after less.`
  const after = (ds: string[]) => ds.flatMap((d) => sleep.get(next(d)) ?? [])
  const a = after(active), b = after(rest), gap = (mean(a) ?? 0) - (mean(b) ?? 0)
  if (a.length >= ENOUGH && b.length >= ENOUGH && gap >= 0.5) return `Lately you sleep about ${Math.round(gap * 6) * 10} minutes longer after a training day.`
}
