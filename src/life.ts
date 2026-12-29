import { db, getKV, type Bill, type Person } from './db'
import { addDays, kes, ymd } from './lib'

/* Shared Body and Life logic: used by the screens, Today, the briefing and Ask RANGE. */

export const parseYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const daysBetween = (a: string, b: string) => Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000)

/** "5 Jan" */
export const shortDay = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
/** "January", from a date or a YYYY-MM month. */
export const monthOf = (d: string) => parseYmd(`${d.slice(0, 7)}-01`).toLocaleDateString('en-GB', { month: 'long' })

/** Same day next month (or year), clamped to the month's last day: a bill due on the 31st lands on the 30th or 28th.
 * `day` is the real day of the month, so a bill on the 30th that fell on 28 February goes back to the 30th in March. */
export function nextDue(due: string, cadence: Bill['cadence'], day = parseYmd(due).getDate(), times = 1) {
  const d = parseYmd(due)
  const months = (cadence === 'yearly' ? 12 : 1) * times
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, last))
  return ymd(target)
}

/** "Today", "Tomorrow", "Fri", "in 12 days", "3 days late". */
export function dueText(due: string, today = ymd()) {
  const n = daysBetween(today, due)
  if (n < 0) return n === -1 ? '1 day late' : `${-n} days late`
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n < 7) return parseYmd(due).toLocaleDateString('en-GB', { weekday: 'short' })
  return parseYmd(due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export const personDue = (p: Person, today = ymd()) => daysBetween(p.last, today) >= p.every

/** Monday-start week containing `d`, as YYYY-MM-DD strings. */
export const weekDays = (d = new Date()) => {
  const monday = addDays(d, -((d.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => ymd(addDays(monday, i)))
}

export async function bodyWeek(d = new Date()) {
  const days = weekDays(d)
  const [court, training, target] = await Promise.all([
    db.court.bulkGet(days),
    db.training.where('date').between(days[0], days[6], true, true).toArray(),
    getKV('bodyTarget', 5),
  ])
  const per = days.map((date, i) => ({
    date,
    court: court[i]?.status === 'went',
    sessions: training.filter((t) => t.date === date),
  }))
  const sessions = per.reduce((a, p) => a + (p.court ? 1 : 0) + p.sessions.length, 0)
  const minutes = training.reduce((a, t) => a + t.minutes, 0)
  return { per, sessions, minutes, target, courtDays: per.filter((p) => p.court).length }
}

export async function lifeDue(today = ymd()) {
  const soon = ymd(addDays(parseYmd(today), 7))
  const [bills, people, errands] = await Promise.all([
    db.bills.where('due').belowOrEqual(soon).sortBy('due'),
    db.people.toArray(),
    db.errands.filter((e) => !e.done).toArray(),
  ])
  return {
    bills,
    overdue: bills.filter((b) => b.due < today),
    checkins: people.filter((p) => personDue(p, today)),
    errands: errands.filter((e) => e.due && e.due <= today),
  }
}

/** Facts for the AI. Plain lines, no guesses. */
export async function bodyLifeSnapshot() {
  const today = ymd()
  const from14 = ymd(addDays(new Date(), -13))
  const [training, habits, habitDays, sleep, bills, people, errands, week] = await Promise.all([
    db.training.where('date').aboveOrEqual(from14).toArray(),
    db.habits.orderBy('order').toArray(),
    db.habitDays.where('date').aboveOrEqual(from14).toArray(),
    db.sleep.where('date').aboveOrEqual(ymd(addDays(new Date(), -6))).toArray(),
    db.bills.orderBy('due').toArray(),
    db.people.toArray(),
    db.errands.filter((e) => !e.done).toArray(),
    bodyWeek(),
  ])
  return {
    bodyThisWeek: `${week.sessions} of ${week.target} sessions (court ${week.courtDays}, other ${week.sessions - week.courtDays}), ${week.minutes} min logged. ${week.sessions >= week.target ? 'Target reached.' : `${week.target - week.sessions} to go, with ${week.per.filter((p) => p.date > today).length} days left after today.`}`,
    trainingLast14Days: training.map((t) => `${t.date} ${t.kind} ${t.minutes}min effort ${t.effort}/5${t.note ? ` ${t.note}` : ''}`),
    habits: habits.map((h) => `${h.name}: ${habitDays.filter((d) => d.habitId === h.id).length}/14 days${habitDays.some((d) => d.habitId === h.id && d.date === today) ? ', done today' : ''}`),
    sleepLast7Nights: sleep.map((s) => `${s.date} ${s.hours}h`),
    bills: bills.map((b) => `${b.name} KES ${kes(b.amount)} ${b.cadence} due ${b.due}`),
    checkIns: people.map((p) => `${p.name} every ${p.every} days, last ${p.last}${personDue(p, today) ? ' (due)' : ''}`),
    openErrands: errands.map((e) => `${e.title}${e.due ? ` due ${e.due}` : ''}`),
  }
}
