import { db, getKitOn, getKV, setKV, type Errand, type Job, type Tag, type Task } from './db'
import { addDays, kes, ymd } from './lib'
import { daysBetween, dueText, parseYmd, weekDays } from './life'
import { DEFAULT_PLAN, envelope, getPlan } from './money'
import { eventsOn, eventTime, type CalCache } from './online'
import { words } from './skills'

/*
  The day: the one thing, one task list, the morning plan, the evening close and the weekly targets.
  Tasks, errands, job deadlines and RANGE Kit steps (while that's switched on) stay in their own tables. Here they read as one list,
  and ticking a line ticks the record it came from.
*/

/** Ten minutes on the one thing is enough for the day to count. */
export const COUNTS_AFTER = 10
/** After this many rollovers RANGE asks whether a task is still worth doing. */
export const ASK_AFTER = 3
export const PLAN_HOUR = 8
export const PLAN_UNTIL = 17
export const CLOSE_HOUR = 20

/* ───────────── the one thing ───────────── */

export type RefKind = 'kit' | 'task' | 'errand' | 'job' | 'idea'
export interface Ref { kind: RefKind; id: number }
/** `auto` = the day RANGE suggested it. A suggestion is looked at again the next day; your own pick stays until it's done. */
export interface Focus { title: string; tag: Tag; ref?: Ref; auto?: string }
export interface FocusDone { title: string; at: number; ventureTaskId?: number; ref?: Ref; prevFocus?: Focus }
export interface FocusRun { startedAt: number; minutes: number; pausedLeft?: number }
export const NO_FOCUS: Focus = { title: '', tag: 'TASK' }

/** Open RANGE Kit steps, or none while it's on hold. */
const openKitSteps = async () => await getKitOn() ? db.ventureTasks.orderBy('order').filter((t) => !t.done).toArray() : []

/** What to suggest next: the nearest job deadline, then a task due today, then an idea you're working on (then RANGE Kit, when it's on). */
export async function nextFocus(today = ymd(), skip?: Ref): Promise<Focus | undefined> {
  const free = (kind: RefKind) => (r: { id?: number }) => !(skip?.kind === kind && skip.id === r.id)
  const as = (kind: RefKind, tag: Tag, r?: { id?: number; title: string }): Focus | undefined => r && { title: r.title, tag, ref: { kind, id: r.id! }, auto: today }
  const jobs = await db.jobs.filter((j) => j.stage < 4 && !!j.due).sortBy('due')
  const job = as('job', 'CLIENT', jobs.find(free('job')))
  if (job) return job
  const tasks = (await db.tasks.filter((t) => !t.done && t.date <= today).toArray()).sort((a, b) => b.date.localeCompare(a.date) || a.createdAt - b.createdAt)
  const task = as('task', 'TASK', tasks.find(free('task')))
  if (task) return task
  const ideas = (await db.ideas.filter((i) => i.status !== 'done' && (i.spotlight || i.status !== 'spark')).toArray()).sort((a, b) => Number(b.spotlight) - Number(a.spotlight) || b.createdAt - a.createdAt)
  return as('idea', 'STUDIO', ideas.find(free('idea'))) ?? as('kit', 'VENTURE', (await openKitSteps()).find(free('kit')))
}

/** What the one thing should be today: what you picked last night, your own pick that's still open, or the next suggestion. */
export async function suggestFocus(today = ymd()): Promise<Focus> {
  const picked = await getKV<(Focus & { date: string }) | null>('focusNext', null)
  if (picked && picked.date <= today && picked.title && !(await refDone(picked.ref))) return { title: picked.title, tag: picked.tag, ref: picked.ref }
  const now = await getKV<Focus>('focus', NO_FOCUS)
  if (now.title && (!now.auto || now.auto === today) && !(await refDone(now.ref))) return now
  return (await nextFocus(today)) ?? NO_FOCUS
}

/** True when the record behind a one thing was finished or deleted somewhere else. */
async function refDone(ref?: Ref) {
  if (!ref) return false
  if (ref.kind === 'kit') return (await db.ventureTasks.get(ref.id))?.done ?? true
  if (ref.kind === 'task') return (await db.tasks.get(ref.id))?.done ?? true
  if (ref.kind === 'errand') return (await db.errands.get(ref.id))?.done ?? true
  if (ref.kind === 'job') return ((await db.jobs.get(ref.id))?.stage ?? 4) >= 4
  return ((await db.ideas.get(ref.id))?.status ?? 'done') === 'done'
}

/** True when the one thing was ticked off or deleted on another screen. A running timer is left alone. */
export async function focusGone() {
  const [f, run] = await Promise.all([getKV<Focus>('focus', NO_FOCUS), getKV<FocusRun | null>('focusRun', null)])
  return !run && !!f.title && refDone(f.ref)
}

export async function setFocus(f: Focus) {
  await setKV('focus', f)
  await setKV('focusNext', null)
}

/** Puts last night's pick (or the next step) in place, so the card is never empty while there's something to do. */
export async function settleFocus(today = ymd()) {
  if (await getKV<FocusRun | null>('focusRun', null)) return
  const now = await getKV<Focus>('focus', NO_FOCUS)
  const f = await suggestFocus(today)
  if (f.title ? f.title !== now.title || f.ref?.id !== now.ref?.id || f.auto !== now.auto : now.title) await setFocus(f)
}

/** One-tap choices for the one thing: open jobs, today's tasks, live ideas, and RANGE Kit steps when it's on. */
export async function focusOptions(today = ymd()): Promise<{ group: string; items: Focus[] }[]> {
  const [kit, tasks, jobs, ideas] = await Promise.all([
    openKitSteps(),
    db.tasks.filter((t) => !t.done && t.date <= today).toArray(),
    db.jobs.filter((j) => j.stage < 4).toArray(),
    db.ideas.filter((i) => i.status !== 'done').toArray(),
  ])
  return [
    { group: 'Jobs', items: jobs.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 4).map((j) => ({ title: j.title, tag: 'CLIENT' as Tag, ref: { kind: 'job' as const, id: j.id! } })) },
    { group: 'Ideas', items: ideas.sort((a, b) => Number(b.spotlight) - Number(a.spotlight) || b.createdAt - a.createdAt).slice(0, 4).map((i) => ({ title: i.title, tag: 'STUDIO' as Tag, ref: { kind: 'idea' as const, id: i.id! } })) },
    { group: 'Today’s tasks', items: tasks.slice(0, 5).map((t) => ({ title: t.title, tag: t.tag, ref: { kind: 'task' as const, id: t.id! } })) },
    { group: 'RANGE Kit', items: kit.slice(0, 3).map((t) => ({ title: t.title, tag: 'VENTURE' as Tag, ref: { kind: 'kit' as const, id: t.id! } })) },
  ].filter((g) => g.items.length)
}

async function setRefDone(ref: Ref, done: boolean) {
  const at = done ? Date.now() : undefined
  if (ref.kind === 'kit') await db.ventureTasks.update(ref.id, { done, doneAt: at })
  if (ref.kind === 'task') await db.tasks.update(ref.id, { done, doneAt: at })
  if (ref.kind === 'errand') await db.errands.update(ref.id, { done, doneAt: at })
  if (ref.kind === 'job') {
    const j = await db.jobs.get(ref.id)
    if (j) await db.jobs.update(ref.id, done ? { stage: 4, prevStage: j.stage < 4 ? j.stage : j.prevStage, doneAt: at } : { stage: j.prevStage ?? 3, prevStage: undefined, doneAt: undefined })
  }
}

/**
 * The one thing is finished: tick the record behind it (or the RANGE Kit step it matches by name),
 * log it, and line up the next suggestion. Returns what changed, for Undo.
 */
export async function finishFocus(focus: Focus): Promise<FocusDone> {
  let ref = focus.ref
  if (!ref) {
    const want = words(focus.title)
    const overlap = (t: string) => [...words(t)].filter((w) => want.has(w)).length
    const match = (await openKitSteps()).map((t) => ({ t, n: overlap(t.title) })).filter((x) => x.n >= Math.min(2, want.size) && x.n > 0).sort((a, b) => b.n - a.n)[0]?.t
    if (match) ref = { kind: 'kit', id: match.id! }
  }
  // An idea stays open: ten minutes on it doesn't finish the board.
  if (ref && ref.kind !== 'idea') await setRefDone(ref, true)
  const entry: FocusDone = { title: focus.title, at: Date.now(), ref, ventureTaskId: ref?.kind === 'kit' ? ref.id : undefined, prevFocus: focus }
  await setKV('focusDoneLog', [...(await getKV<FocusDone[]>('focusDoneLog', [])).slice(-200), entry])
  await setKV('focus', (await nextFocus(ymd(), ref)) ?? NO_FOCUS)
  return entry
}
export async function undoFinish(entry: FocusDone) {
  const ref = entry.ref ?? (entry.ventureTaskId ? { kind: 'kit' as const, id: entry.ventureTaskId } : undefined)
  if (ref && ref.kind !== 'idea') await setRefDone(ref, false)
  await setKV('focusDoneLog', (await getKV<FocusDone[]>('focusDoneLog', [])).filter((d) => d.at !== entry.at))
  if (entry.prevFocus) await setKV('focus', entry.prevFocus)
}

/** Seconds left on a run, and seconds put in so far. */
export function runTime(run: FocusRun | null | undefined, now = Date.now()) {
  if (!run) return { left: 0, spent: 0, running: false }
  const total = run.minutes * 60
  const left = Math.min(total, run.pausedLeft ?? Math.max(0, total - Math.floor((now - run.startedAt) / 1000)))
  return { left, spent: total - left, running: run.pausedLeft === undefined && left > 0 }
}

/** Ends a run and logs it when it lasted long enough to count. Logs once, even if two timers fire. */
export const endRun = (title: string) => db.transaction('rw', db.kv, db.focus, async () => {
  const run = await getKV<FocusRun | null>('focusRun', null)
  if (!run) return 0
  const minutes = Math.floor(runTime(run).spent / 60)
  await setKV('focusRun', null)
  if (minutes < COUNTS_AFTER) return 0
  await db.focus.add({ title, startedAt: run.startedAt, minutes })
  return minutes
})

/* ───────────── the list ───────────── */

export type ItemKind = 'task' | 'errand' | 'job' | 'kit'
export interface DayItem { key: string; kind: ItemKind; id: number; title: string; note: string; hot: boolean; done: boolean; at?: number }

const TAG_NOTE: Partial<Record<Tag, string>> = { VENTURE: 'RANGE Kit', CLIENT: 'Client', STUDIO: 'Studio', LIFE: 'Errand', BODY: 'Training' }
const startOf = (day: string) => parseYmd(day).getTime()
const late = (from: string, today: string) => { const n = daysBetween(from, today); return n === 1 ? 'From yesterday' : `${n} days late` }

/** Today's list: tasks, errands and job deadlines due by today, plus a RANGE Kit step when that's on and it isn't the one thing. */
export async function dayList(today = ymd()): Promise<DayItem[]> {
  const from = startOf(today)
  const doneToday = (r: { done?: boolean; doneAt?: number }) => !!r.doneAt && r.doneAt >= from
  const [tasks, errands, jobs, kit, focus, log, kitOn] = await Promise.all([
    db.tasks.filter((t) => (t.done ? doneToday(t) || t.date === today : t.date <= today)).toArray(),
    db.errands.filter((e) => (e.done ? doneToday(e) : !!e.due && e.due <= today)).toArray(),
    db.jobs.filter((j) => (j.stage >= 4 ? doneToday(j) : !!j.due && j.due <= today)).toArray(),
    db.ventureTasks.orderBy('order').toArray(),
    getKV<Focus>('focus', NO_FOCUS),
    getKV<FocusDone[]>('focusDoneLog', []),
    getKitOn(),
  ])
  // Whatever is on the one-thing card, or was finished from it today, isn't listed twice.
  const onCard = new Set([focus.ref, ...log.filter((d) => d.at >= from).map((d) => d.ref ?? (d.ventureTaskId ? { kind: 'kit' as const, id: d.ventureTaskId } : undefined))].filter((r) => !!r).map((r) => `${r.kind}-${r.id}`))
  const items: DayItem[] = [
    ...jobs.map((j) => ({ key: `job-${j.id}`, kind: 'job' as const, id: j.id!, title: j.title, note: j.stage >= 4 ? 'Delivered' : j.due === today ? 'Job, due today' : `Job, ${dueText(j.due, today)}`, hot: j.stage < 4, done: j.stage >= 4, at: j.doneAt })),
    ...tasks.map((t) => ({ key: `task-${t.id}`, kind: 'task' as const, id: t.id!, title: t.title, note: t.done ? 'Done' : t.date < today ? late(t.date, today) : t.tag === 'VENTURE' && !kitOn ? '' : TAG_NOTE[t.tag] ?? '', hot: false, done: t.done, at: t.doneAt })),
    ...errands.map((e) => { const due = e.firstDue ?? e.due; return { key: `errand-${e.id}`, kind: 'errand' as const, id: e.id!, title: e.title, note: e.done ? 'Done' : due < today ? late(due, today) : 'Errand', hot: false, done: e.done, at: e.doneAt } }),
    ...kit.filter((t) => t.done && doneToday(t)).map((t) => ({ key: `kit-${t.id}`, kind: 'kit' as const, id: t.id!, title: t.title, note: 'RANGE Kit', hot: false, done: true, at: t.doneAt })),
  ]
  const step = kitOn && focus.title && focus.ref?.kind !== 'kit' && focus.tag !== 'VENTURE' ? kit.find((t) => !t.done) : undefined
  if (step) items.push({ key: `kit-${step.id}`, kind: 'kit', id: step.id!, title: step.title, note: 'RANGE Kit', hot: false, done: false })
  return items.filter((i) => !onCard.has(i.key)).sort((a, b) => Number(a.done) - Number(b.done) || Number(b.hot) - Number(a.hot) || (a.at ?? 0) - (b.at ?? 0))
}
export const tickItem = (i: Pick<DayItem, 'kind' | 'id'>, done: boolean) => setRefDone({ kind: i.kind, id: i.id }, done)

/* ───────────── leftovers ───────────── */

export interface Leftover { key: string; kind: 'task' | 'errand'; id: number; title: string; rolls: number }
export type LeftoverChoice = { do: 'today' } | { do: 'delete' } | { do: 'later'; date: string }

const rollsOf = (rolls: number | undefined, date: string, today: string) => (rolls ?? 0) + Math.max(0, daysBetween(date, today))

/** Unfinished tasks and errands from before today, the most rolled-over first. */
export async function leftovers(today = ymd()): Promise<Leftover[]> {
  const [tasks, errands] = await Promise.all([
    db.tasks.filter((t) => !t.done && t.date < today).toArray(),
    db.errands.filter((e) => !e.done && !!e.due && e.due < today).toArray(),
  ])
  return [
    ...tasks.map((t: Task) => ({ key: `task-${t.id}`, kind: 'task' as const, id: t.id!, title: t.title, rolls: rollsOf(t.rolls, t.date, today) })),
    ...errands.map((e: Errand) => ({ key: `errand-${e.id}`, kind: 'errand' as const, id: e.id!, title: e.title, rolls: rollsOf(e.rolls, e.due, today) })),
  ].sort((a, b) => b.rolls - a.rolls)
}

/** Carries out the morning's choices. A task with no choice just comes along to today: nothing is deleted by itself. */
export async function settleLeftovers(list: Leftover[], choices: Record<string, LeftoverChoice | undefined>, today = ymd()) {
  await db.transaction('rw', db.tasks, db.errands, async () => {
    for (const l of list) {
      const c = choices[l.key]
      const table = l.kind === 'task' ? db.tasks : db.errands
      if (c?.do === 'delete') { await table.delete(l.id); continue }
      const date = c?.do === 'later' ? c.date : today
      // Answering the "still want this?" question starts the count again; leaving it unanswered doesn't.
      const rolls = c && l.rolls >= ASK_AFTER ? 0 : l.rolls
      if (l.kind === 'task') await db.tasks.update(l.id, { date, rolls })
      else {
        const e = await db.errands.get(l.id)
        await db.errands.update(l.id, { due: date, rolls, firstDue: c?.do === 'later' ? undefined : e?.firstDue ?? e?.due })
      }
    }
  })
}

/* ───────────── plan and close ───────────── */

export interface DayMark { date: string; at: number; skipped?: boolean }
export const markPlan = (skipped = false, today = ymd()) => setKV('dayPlan', { date: today, at: Date.now(), skipped } satisfies DayMark)
export const markClose = (skipped = false, today = ymd()) => setKV('dayClose', { date: today, at: Date.now(), skipped } satisfies DayMark)

/** The morning plan is due once court is logged, or from 8 AM, until you've done or skipped it. */
export async function planDue(now = new Date()) {
  const today = ymd(now)
  if (now.getHours() >= PLAN_UNTIL) return false
  if ((await getKV<DayMark | null>('dayPlan', null))?.date === today) return false
  return now.getHours() >= PLAN_HOUR || !!(await db.court.get(today))
}
export async function closeDue(now = new Date()) {
  return now.getHours() >= CLOSE_HOUR && (await getKV<DayMark | null>('dayClose', null))?.date !== ymd(now)
}

const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
const lower = (s: string) => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s

/** One or two sentences on what's fixed today: court, the calendar, jobs, bills. */
export async function planLine(now = new Date()): Promise<string> {
  const today = ymd(now), tomorrow = ymd(addDays(now, 1))
  const [court, cal, jobs, bills, unsorted] = await Promise.all([
    db.court.get(today), getKV<CalCache | null>('calendarCache', null),
    db.jobs.filter((j) => j.stage < 4 && !!j.due && j.due <= tomorrow).sortBy('due'),
    db.bills.where('due').belowOrEqual(tomorrow).sortBy('due'), unsortedCount(),
  ])
  const events = cal ? eventsOn(cal.events, today).filter((e) => e.allDay || new Date(e.end) > now) : []
  const out: string[] = []
  if (court) out.push(court.status === 'went' ? 'Court done.' : 'Rest day.')
  if (events.length) out.push(`${events[0].title}${events[0].allDay ? ' all day' : ` at ${eventTime(events[0])}`}${events.length > 1 ? `, then ${events.length - 1} more on the calendar` : ''}.`)
  if (jobs.length) out.push(`${jobs[0].title} is ${jobs[0].due < today ? dueText(jobs[0].due, today) : `due ${dueText(jobs[0].due, today).toLowerCase()}`}.`)
  if (bills.length) out.push(`${bills[0].name}, KES ${kes(bills[0].amount)}, is ${bills[0].due < today ? dueText(bills[0].due, today) : `due ${dueText(bills[0].due, today).toLowerCase()}`}.`)
  if (out.length < 3 && unsorted) out.push(`${unsorted} thing${unsorted > 1 ? 's' : ''} in the inbox to sort.`)
  return out.slice(0, 4).join(' ') || 'Nothing fixed today. Pick one thing and start.'
}

export interface DayDone { line: string; minutes: number; counted: boolean; spentToday: number; open: DayItem[] }
/** What got done today, as a sentence you'd say out loud. */
export async function dayDone(now = new Date()): Promise<DayDone> {
  const today = ymd(now), from = startOf(today)
  const [items, log, court, training, focus, money, plan] = await Promise.all([
    dayList(today), getKV<FocusDone[]>('focusDoneLog', []), db.court.get(today),
    db.training.where('date').equals(today).toArray(), db.focus.where('startedAt').aboveOrEqual(from).toArray(),
    db.money.where('date').aboveOrEqual(weekDays(now)[0]).toArray(), getPlan(),
  ])
  const things = log.filter((d) => d.at >= from).map((d) => d.title)
  const ticked = items.filter((i) => i.done).map((i) => i.title)
  const minutes = focus.reduce((a, f) => a + f.minutes, 0)
  const named = [...new Set([...things, ...ticked])]
  const parts: string[] = []
  if (named.length) parts.push(`Done: ${list(named.slice(0, 3).map((t, i) => i ? lower(t) : t))}${named.length > 3 ? ` and ${named.length - 3} more` : ''}.`)
  if (minutes && !things.length) parts.push(`${minutes} minutes on the one thing, so today counts.`)
  const moved = [court?.status === 'went' && 'court', training.length && `${training.reduce((a, t) => a + t.minutes, 0)} minutes of training`].filter((x): x is string => !!x)
  if (moved.length) parts.push(`You made it to ${list(moved)}.`.replace('made it to court and', 'made it to court and put in').replace(/^You made it to (\d)/, 'You put in $1'))
  const open = items.filter((i) => !i.done)
  if (open.length) parts.push(open.length === 1 ? `${open[0].title} is still open and waits for tomorrow.` : `${open.length} things are still open and wait for tomorrow.`)
  return {
    line: parts.join(' ') || 'Nothing logged today. That happens. Pick tomorrow’s one thing and leave it there.',
    minutes, counted: minutes >= COUNTS_AFTER || things.length > 0, open,
    spentToday: envelope(money, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today).spentToday,
  }
}

/** Days in a range that counted: ten minutes on the one thing, or the one thing finished. */
export async function countedDays(startMs: number, endMs: number) {
  const [focus, log] = await Promise.all([db.focus.where('startedAt').between(startMs, endMs, true, true).toArray(), getKV<FocusDone[]>('focusDoneLog', [])])
  const per = new Map<string, number>()
  for (const f of focus) { const d = ymd(new Date(f.startedAt)); per.set(d, (per.get(d) ?? 0) + f.minutes) }
  const days = new Set([...per].filter(([, m]) => m >= COUNTS_AFTER).map(([d]) => d))
  for (const d of log) if (d.at >= startMs && d.at <= endMs) days.add(ymd(new Date(d.at)))
  return days
}

/** Captures waiting in the inbox. Ideas wait in Ideas instead. */
export const unsortedCount = () => db.captures.filter((c) => !c.filed && c.type !== 'IDEA').count()

/* ───────────── weekly targets ───────────── */

export interface Targets { court: number; training: number; under: number; skips: number }
export const DEFAULT_TARGETS: Targets = { court: 4, training: 5, under: 5, skips: 2 }
export async function getTargets(): Promise<Targets> {
  // The training target was already yours to set in Body, so it keeps its own record.
  return { ...DEFAULT_TARGETS, ...await getKV<Partial<Targets>>('weekTargets', {}), training: await getKV('bodyTarget', DEFAULT_TARGETS.training) }
}
export async function setTarget(k: keyof Targets, n: number) {
  if (k === 'training') return setKV('bodyTarget', n)
  return setKV('weekTargets', { ...await getKV<Partial<Targets>>('weekTargets', {}), [k]: n })
}

export interface TargetRow { key: 'court' | 'training' | 'under'; label: string; done: number; target: number; skipped: number }
export interface WeekTargets { rows: TargetRow[]; skips: number; skipsLeft: number; cap: number }

/**
 * Where the week stands, Monday to Sunday. When a target can no longer be reached with the days left,
 * the missing days come out of your skips, so a missed day doesn't sink the week until the skips run out.
 */
export async function weekTargets(now = new Date()): Promise<WeekTargets> {
  const today = ymd(now), days = weekDays(now), i = days.indexOf(today)
  const [t, court, training, money, plan] = await Promise.all([
    getTargets(), db.court.bulkGet(days), db.training.where('date').between(days[0], days[6], true, true).toArray(),
    db.money.where('date').between(days[0], days[6], true, true).toArray(), getPlan(),
  ])
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const env = envelope(money, cap, today)
  const courtDone = court.filter((c) => c?.status === 'went').length
  // Today's spending is only settled in the evening.
  const settled = now.getHours() >= CLOSE_HOUR ? i + 1 : i
  const under = env.perDay.slice(0, settled).filter((v) => v <= cap).length
  const overToday = env.perDay[i] > cap
  const ahead = 6 - i
  const rows = [
    { key: 'court' as const, label: 'Court', done: courtDone, target: t.court, can: ahead + (court[i] ? 0 : 1) },
    { key: 'training' as const, label: 'Training', done: courtDone + training.length, target: t.training, can: ahead + 1 },
    { key: 'under' as const, label: `Under KES ${kes(cap)}`, done: under, target: t.under, can: ahead + (settled > i || overToday ? 0 : 1) },
  ]
  let left = t.skips
  const out = rows.map(({ can, ...r }) => {
    const skipped = Math.min(left, Math.max(0, r.target - r.done - can))
    left -= skipped
    return { ...r, skipped }
  })
  return { rows: out, skips: t.skips, skipsLeft: left, cap }
}

/* ───────────── moving things ───────────── */

export const nextMonday = (today = ymd()) => ymd(addDays(parseYmd(today), 8 - (parseYmd(today).getDay() || 7)))
export const jobDue = (j: Job, today = ymd()) => j.due ? dueText(j.due, today) : 'No date'
