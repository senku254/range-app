import { db, getKV, setKV, type Routine, type RoutineSession, type Save } from './db'
import { ymd } from './lib'
import { parseYmd, weekDays } from './life'
import { markTried } from './skills'

/*
  Turning saved drills into training. Once five basketball drills have steps there's enough for a routine, and
  RANGE offers to build one. It offers something once a week at most, and only after a new drill has come in.
  Routines are built from saves only, and live in You, under Training.
*/

export const ENOUGH = 5
const WEEK = 7 * 86400_000

/** A lesson with at least two numbered steps, as opposed to a line on what to take from it. */
export const stepsOf = (s: Pick<Save, 'lesson'>) => { const l = (s.lesson ?? '').split('\n').flatMap((x) => { const m = x.match(/^\s*\d+[.)]\s*(.+)$/); return m ? [m[1].trim()] : [] }); return l.length > 1 ? l : [] }
export const isDrill = (s: Save) => s.skills.includes('ball') && stepsOf(s).length > 0
export const drillName = (s: Pick<Save, 'title' | 'note'>) => s.title || s.note || 'Saved drill'
const since = (s: Save) => s.readAt ?? s.createdAt

/** Saved drills with steps, newest first. */
export const drills = async () => (await db.saves.filter(isDrill).toArray()).sort((a, b) => since(b) - since(a))
export const currentRoutine = async (): Promise<Routine | undefined> => (await db.routines.orderBy('createdAt').reverse().toArray()).find((r) => !r.endedAt)

/** Starts a routine. The one before it moves to Earlier routines. Returns the way back. */
export const startRoutine = (title: string, sessions: RoutineSession[]) => db.transaction('rw', db.routines, db.kv, async () => {
  const now = Date.now(), before = (await db.routines.toArray()).filter((r) => !r.endedAt), offer = await getKV<Offer | null>('drillOffer', null)
  for (const r of before) await db.routines.update(r.id!, { endedAt: now })
  const id = await db.routines.add({ title, sessions, createdAt: now })
  // That answers the suggestion to make one.
  if (offer?.kind === 'routine') await setKV('drillOffer', { ...offer, said: 'yes' })
  return () => db.transaction('rw', db.routines, db.kv, async () => {
    await db.routines.delete(id)
    for (const r of before) await db.routines.update(r.id!, { endedAt: undefined })
    if (offer?.kind === 'routine') await setKV('drillOffer', offer)
  })
})

/** Follows an earlier routine again. */
export const resumeRoutine = (id: number) => db.transaction('rw', db.routines, async () => {
  for (const r of await db.routines.toArray()) if (!r.endedAt && r.id !== id) await db.routines.update(r.id!, { endedAt: Date.now() })
  // It counts as the newest from here on, so two devices agree on which one is current.
  await db.routines.update(id, { endedAt: undefined, createdAt: Date.now() })
})

export const setDay = async (r: Routine, n: number, day: number) =>
  db.routines.update(r.id!, { sessions: r.sessions.map((s, i) => i === n ? { ...s, day: s.day === day ? undefined : day } : s) })

export const sessionMinutes = (s: RoutineSession) => s.drills.reduce((a, d) => a + d.minutes, 0)
export const weekday = (d: string) => (parseYmd(d).getDay() + 6) % 7
const key = (r: Routine, n: number) => `${r.id}|${n}`

/** Which sessions are done this week, by their place in the routine. */
export async function doneThisWeek(r: Routine, today = ymd()): Promise<Set<number>> {
  const days = weekDays(parseYmd(today))
  const rows = await db.training.where('date').between(days[0], days[6], true, true).toArray()
  return new Set(r.sessions.flatMap((_, i) => rows.some((t) => t.of === key(r, i)) ? [i] : []))
}

/** The session to do next: today's, or else the first one still open this week. */
export function nextSession(r: Routine, done: Set<number>, today = ymd()) {
  const open = r.sessions.map((s, i) => ({ s, i })).filter((x) => !done.has(x.i)), dow = weekday(today)
  const from = (d?: number) => d === undefined ? 7 : d < dow ? 6.5 : d
  return open.sort((a, b) => from(a.s.day) - from(b.s.day) || a.i - b.i)[0]?.i
}

/** Logs a session as ball skills and marks its drills tried. Returns the way back. */
export async function logSession(r: Routine, n: number, today = ymd()) {
  const s = r.sessions[n], ids = [...new Set(s.drills.map((d) => d.save))]
  // All of it or none of it, so a session never counts with its drills left untried.
  return db.transaction('rw', db.training, db.saves, async () => {
    const before = (await db.saves.bulkGet(ids)).filter((v): v is Save => !!v)
    const id = await db.training.add({ date: today, kind: 'SKILLS', minutes: sessionMinutes(s), effort: 3, note: s.name, createdAt: Date.now(), of: key(r, n) })
    for (const v of before) await markTried(v.id!)
    return () => db.transaction('rw', db.training, db.saves, async () => { await db.training.delete(id); for (const v of before) await db.saves.update(v.id!, { tried: v.tried }) })
  })
}

/* ───────────── the weekly suggestion ───────────── */

/** What RANGE last offered. `said` = your answer. */
export interface Offer { at: number; kind: 'routine' | 'drill'; save?: number; said?: 'yes' | 'no' }

/** Makes this week's suggestion if one is due. Run when Today or You opens. */
export async function makeOffer(now = Date.now()) {
  const last = await getKV<Offer | null>('drillOffer', null)
  if (last && now - last.at < WEEK) return
  const all = await drills(), fresh = all.filter((s) => since(s) > (last?.at ?? 0))
  if (!fresh.length) return
  const have = await currentRoutine()
  if (!have && all.length >= ENOUGH) return void await setKV('drillOffer', { at: now, kind: 'routine' } satisfies Offer)
  const inIt = new Set(have?.sessions.flatMap((s) => s.drills.map((d) => d.save)))
  const one = fresh.find((s) => !s.tried.length && !inIt.has(s.id!))
  if (one) await setKV('drillOffer', { at: now, kind: 'drill', save: one.id } satisfies Offer)
}

/** The suggestion waiting for an answer, with what it's about. Nothing once it's answered or a week old. */
export async function openOffer(now = Date.now()) {
  const o = await getKV<Offer | null>('drillOffer', null)
  if (!o || o.said || now - o.at >= WEEK) return null
  if (o.kind === 'routine') { const n = (await drills()).length; return n >= ENOUGH && !await currentRoutine() ? { ...o, count: n } : null }
  const save = o.save === undefined ? undefined : await db.saves.get(o.save)
  return save && !save.tried.length ? { ...o, drill: save } : null
}
/** Your answer. Without one it's open again, for Undo. With a `kind`, only an offer of that kind is answered. */
export const answerOffer = async (said?: 'yes' | 'no', kind?: Offer['kind']) => { const o = await getKV<Offer | null>('drillOffer', null); if (o && (!kind || o.kind === kind)) await setKV('drillOffer', { ...o, said }) }

/** For the assistant: the routine in a line per session. */
export async function routineLines(today = ymd()): Promise<string[]> {
  const r = await currentRoutine()
  if (!r) return []
  const done = await doneThisWeek(r, today), next = nextSession(r, done, today)
  const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  return r.sessions.map((s, i) => `${s.name}${s.day === undefined ? ', no day picked' : ` on ${DAY[s.day]}`}, ${sessionMinutes(s)} min${done.has(i) ? ', done this week' : i === next ? ', next' : ''}: ${s.drills.map((d) => `${d.title} ${d.minutes} min`).join(', then ')}`)
}
