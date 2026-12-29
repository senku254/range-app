import { getKV, setKV } from './db'

/* Calendar and Interests: read through the app's own Vercel functions, cached on the device. */

export interface CalEvent { title: string; start: string; end: string; allDay: boolean; location?: string }
export interface CalCache { fetchedAt: number; events: CalEvent[] }
export interface FeedItem { title: string; link: string; date: number; source: string; topic: string; image?: string }
export interface FeedCache { fetchedAt: number; topics: string; items: FeedItem[]; failed: string[] }

export const TOPICS: { id: string; label: string }[] = [
  { id: 'f1', label: 'F1' }, { id: 'nba', label: 'NBA · Sixers' }, { id: 'film', label: 'Film' }, { id: 'gear', label: 'Camera gear' },
  { id: 'bikes', label: 'Bikes' }, { id: 'anime', label: 'Anime' }, { id: 'games', label: 'Games' }, { id: 'tech', label: 'Tech · LTT · MKBHD' },
  { id: 'wrestling', label: 'Wrestling' }, { id: 'comics', label: 'Comics' },
]
export const DEFAULT_TOPICS = ['f1', 'nba', 'film', 'gear', 'bikes', 'tech']

/** Interests you add yourself are stored in the same list as `q:<words>` and read as a news search. */
export const CUSTOM = 'q:'
export const isCustom = (id: string) => id.startsWith(CUSTOM)
export const customLabel = (id: string) => id.slice(CUSTOM.length)
export const MAX_CUSTOM = 8
export const topicLabel = (id: string) => isCustom(id) ? customLabel(id) : TOPICS.find((t) => t.id === id)?.label ?? id

const STALE = 15 * 60 * 1000
/** How far ahead the calendar is read, so a deadline a few weeks out can be checked against it. */
const CAL_DAYS = 31
const apiError = async (r: Response) => {
  const ct = r.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return 'The online helper is only available on the deployed app.'
  return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `Error ${r.status}`
}

let calBusy: Promise<string | null> | null = null
/** Returns an error message, or null when the cache is fresh. */
export function refreshCalendar(force = false): Promise<string | null> {
  if (calBusy) return calBusy
  calBusy = (async () => {
    const url = await getKV('calendarUrl', '')
    if (!url) return null
    const cache = await getKV<CalCache | null>('calendarCache', null)
    if (!force && cache && Date.now() - cache.fetchedAt < STALE) return null
    if (!navigator.onLine) return "You're offline. Showing the last saved calendar."
    try {
      const r = await fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, days: CAL_DAYS }) })
      if (!r.ok) return await apiError(r)
      const j = await r.json() as CalCache
      await setKV('calendarCache', { fetchedAt: j.fetchedAt, events: j.events })
      return null
    } catch { return "Couldn't reach the calendar helper." }
  })().finally(() => { calBusy = null })
  return calBusy
}

export async function refreshFeeds(topics: string[], force = false): Promise<string | null> {
  const key = [...topics].sort().join(',')
  const builtIn = topics.filter((t) => !isCustom(t)).sort().join(',')
  const queries = topics.filter(isCustom).slice(0, MAX_CUSTOM).map(customLabel)
  const cache = await getKV<FeedCache | null>('feedCache', null)
  if (!force && cache && cache.topics === key && Date.now() - cache.fetchedAt < STALE) return null
  if (!navigator.onLine) return "You're offline. Showing the last saved stories."
  if (!key) { await setKV('feedCache', { fetchedAt: Date.now(), topics: '', items: [], failed: [] }); return null }
  try {
    const r = await fetch(`/api/feeds?topics=${encodeURIComponent(builtIn)}${queries.map((q) => `&q=${encodeURIComponent(q)}`).join('')}`)
    if (!r.ok) return await apiError(r)
    const j = await r.json() as Omit<FeedCache, 'topics'>
    await setKV('feedCache', { ...j, topics: key })
    return null
  } catch { return "Couldn't reach the feed helper." }
}

/* ---------- formatting ---------- */

const pad = (n: number) => String(n).padStart(2, '0')
export const localYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** The local day an event starts on. */
export const eventDay = (e: CalEvent) => e.allDay ? e.start : localYmd(new Date(e.start))
export const eventTime = (e: CalEvent) => e.allDay ? 'All day' : new Date(e.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
/** Events that touch a given local day (all-day events use an exclusive end date). */
export const eventsOn = (events: CalEvent[], day: string) => events.filter((e) => e.allDay ? e.start <= day && e.end > day : eventDay(e) === day)
export const timeAgo = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`
}
