import { db, getKV } from './db'
import { addDays, ymd } from './lib'
import { parseYmd, shortDay } from './life'
import { eventsOn, type CalCache, type CalEvent } from './online'
import { words } from './skills'

/*
  Deadlines that land on a day your calendar has already filled. Worked out on the device from the calendar
  RANGE has read (about a month ahead), so it costs nothing and shows without asking.
*/

/** This much on the calendar leaves no room to finish something the same day. */
const FULL_HOURS = 4
/** All-day entries that don't take up the day. */
const MARKER = /birthday|b-?day|holiday|anniversary|\bdue\b|deadline|deliver/i

/** What fills a day, or undefined when there's room in it. `title` is the deadline's own, so its calendar entry isn't counted against it. */
export function filledBy(events: CalEvent[], day: string, title = ''): string | undefined {
  const own = words(title)
  const other = (e: CalEvent) => {
    const has = words(e.title), same = [...has].filter((x) => own.has(x)).length
    // One word in common isn't enough: a "Poster workshop" fills the day the "Poster" is due.
    return same < 2 && !(same && own.size === 1 && (has.size === 1 || MARKER.test(e.title)))
  }
  const all = eventsOn(events, day).find((e) => e.allDay && !MARKER.test(e.title) && other(e))
  if (all) return `${all.title} is on all day`
  const from = parseYmd(day).getTime(), to = addDays(parseYmd(day), 1).getTime()
  const spans = events.filter((e) => !e.allDay && other(e)).map((e) => ({ title: e.title, a: Math.max(from, new Date(e.start).getTime()), b: Math.min(to, new Date(e.end).getTime()) })).filter((s) => s.b > s.a).sort((x, y) => x.a - y.a)
  // Two things at the same hour fill it once.
  let hours = 0, until = from
  for (const s of spans) { hours += Math.max(0, s.b - Math.max(s.a, until)) / 3600_000; until = Math.max(until, s.b) }
  if (hours < FULL_HOURS) return
  const main = spans.reduce((x, y) => y.b - y.a > x.b - x.a ? y : x)
  return spans.length > 1 ? `the calendar has ${Math.round(hours)} hours on, mostly ${main.title}` : `${main.title} takes ${Math.round(hours)} hours`
}

/** "Kalacha is on all day. The last clear day before it is Wed 6 Jan." Undefined when the day has room, or it's already late. */
export function clashText(events: CalEvent[], due: string, title: string, today = ymd()): string | undefined {
  if (!due || due < today) return
  const what = filledBy(events, due, title)
  if (!what) return
  const line = `${due === today ? 'Due today, and' : `Due ${shortDay(due)}, but`} ${what}.`
  if (due === today) return line
  for (let d = ymd(addDays(parseYmd(due), -1)); d >= today; d = ymd(addDays(parseYmd(d), -1))) {
    if (!filledBy(events, d, title)) return `${line} ${d === today ? 'Today is the last clear day before it.' : `The last clear day before it is ${parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short' })} ${shortDay(d)}.`}`
  }
  return `${line} No day before it is clear either.`
}

export interface Clash { kind: 'job' | 'idea'; id: number; title: string; text: string }

/** Every open job and idea board whose date clashes with the calendar. */
export async function clashes(today = ymd()): Promise<Clash[]> {
  const cal = await getKV<CalCache | null>('calendarCache', null)
  if (!cal) return []
  const [jobs, ideas] = await Promise.all([db.jobs.filter((j) => j.stage < 4 && !!j.due).toArray(), db.ideas.filter((i) => i.status !== 'done' && !!i.due).toArray()])
  const look = (kind: Clash['kind']) => (r: { id?: number; title: string; due: string }): Clash[] => {
    const text = clashText(cal.events, r.due, r.title, today)
    return text ? [{ kind, id: r.id!, title: r.title, text }] : []
  }
  return [...jobs.flatMap(look('job')), ...ideas.flatMap(look('idea'))]
}
