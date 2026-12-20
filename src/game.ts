import { db } from './db'
import { addDays, ymd } from './lib'

/*
  RANGE rewards: XP, levels, streaks, daily call sheet and badges.

  Design rules
  - Everything is worked out from what you've logged, never stored. Undo a log and its XP goes
    with it; two devices that sync can never double-count; there's nothing to cheat or corrupt.
  - Reward the habit you want, weighted by how much it moves you: court and focus pay most,
    honest logging (a rest day, money spent) still pays a little so you never hide a bad day.
  - Effort scales a session's XP, but with a ceiling, so a long easy day can't outrun the plan.
  - Soft daily cap: past 300 XP a day, XP counts half. Grinding one day beats nothing; showing up
    every day beats grinding.
  - Streaks are the long game. A day counts when you earn 50 XP. Every 7 days in a row adds
    10% to all XP (up to +50% at five weeks) and earns a rest pass (hold up to 2). A pass covers
    one missed day so one bad day doesn't wipe a month.
  - Levels follow a curve: early levels come in days, level 20 takes about two months of good
    days, level 50 about a year. Every five levels is a crew rank, from Runner to Legend.
*/

export const ACTIVE_MIN = 50
export const DAILY_SOFT_CAP = 300
export const MAX_PASSES = 2

export const XP = {
  court: 40, rest: 10, focusPer30: 30, task: 10, ventureStep: 25,
  sessionBase: 15, habit: 8, sleep: 5, sleepGood: 10,
  capture: 4, captureCap: 5, saved: 20, moneyLog: 3, moneyLogCap: 5,
  errand: 8, checkin: 15, review: { week: 60, month: 120, quarter: 200 } as Record<string, number>,
  board: 15, ref: 3, refCap: 10, shotGot: 8, wrap: 100, oneThing: 20,
  save: 3, saveCap: 10, tried: 15,
  callSheet: 50, bonusQuest: 25,
}

/** What each thing pays, for the rules card. */
export const EARN_TABLE: [string, string][] = [
  ['Court', `${XP.court} XP · rest day logged ${XP.rest}`],
  ['Focus block', `${XP.focusPer30} XP per 30 min`],
  ['Training session', `${XP.sessionBase} + minutes × effort, up to about 65`],
  ['Slate task done', `${XP.task} XP`],
  ['RANGE Kit 90-day step', `${XP.ventureStep} XP`],
  ['Habit ticked', `${XP.habit} XP each`],
  ['Sleep logged', `${XP.sleep} XP · 7h or more ${XP.sleep + XP.sleepGood}`],
  ['Money saved to a goal', `${XP.saved} XP · other money logs ${XP.moneyLog}`],
  ['Capture', `${XP.capture} XP · first ${XP.captureCap} a day`],
  ['Errand · check-in', `${XP.errand} XP · ${XP.checkin} XP`],
  ['Review saved', `week ${XP.review.week} · month ${XP.review.month} · quarter ${XP.review.quarter}`],
  ['One thing marked done', `${XP.oneThing} XP`],
  ['Idea board', `new ${XP.board} · ref ${XP.ref} · shot got ${XP.shotGot} · wrapped ${XP.wrap}`],
  ['Skill library', `save ${XP.save} · each time you try one ${XP.tried}`],
  ['Call sheet', `${XP.callSheet} XP for court + one thing + a clear slate`],
  ['Bonus calls', `${XP.bonusQuest} XP each, two new ones every day`],
]

/* ───────────── levels and ranks ───────────── */

/** Total XP needed to reach a level. Level 1 starts at 0. */
export const levelAt = (l: number) => Math.round(60 * Math.pow(Math.max(0, l - 1), 1.8))
export function levelOf(total: number) {
  let l = 1
  while (levelAt(l + 1) <= total) l++
  const from = levelAt(l), to = levelAt(l + 1)
  return { level: l, into: total - from, span: to - from, pct: (total - from) / (to - from) }
}
export const RANKS = ['Runner', 'PA', 'Grip', 'Gaffer', 'Focus puller', 'Camera op', 'DP', 'Editor', 'Director', 'Showrunner', 'Legend']
export const rankOf = (level: number) => RANKS[Math.min(RANKS.length - 1, Math.floor(level / 5))]
export const nextRankAt = (level: number) => level >= 50 ? null : (Math.floor(level / 5) + 1) * 5

/* ───────────── facts per day ───────────── */

export interface Earn { day: string; xp: number; what: string; at?: number }
interface Facts {
  court?: 'went' | 'skipped'; focus: number; slateTotal: number; slateDone: number; sessions: number
  habits: number; habitCount: number; sleep?: number; captures: number; saves: number; errands: number
  refs: number; shotsGot: number; hasBoard: boolean; tried: number; hasLibrary: boolean
}
const emptyFacts = (): Facts => ({ focus: 0, slateTotal: 0, slateDone: 0, sessions: 0, habits: 0, habitCount: 0, captures: 0, saves: 0, errands: 0, refs: 0, shotsGot: 0, hasBoard: false, tried: 0, hasLibrary: false })

/* ───────────── daily call sheet ───────────── */

export interface Quest { id: string; label: string; done: boolean; xp: number; core?: boolean }
const POOL: { id: string; label: string; ok: (f: Facts) => boolean; when?: (f: Facts) => boolean }[] = [
  { id: 'session', label: 'Log a training session', ok: (f) => f.sessions > 0 },
  { id: 'habits', label: 'Tick every habit', ok: (f) => f.habitCount > 0 && f.habits >= f.habitCount, when: (f) => f.habitCount > 0 },
  { id: 'sleep', label: 'Log 7 hours of sleep or more', ok: (f) => (f.sleep ?? 0) >= 7 },
  { id: 'focus2', label: 'Two focus blocks', ok: (f) => f.focus >= 2 },
  { id: 'capture', label: 'Capture two ideas or notes', ok: (f) => f.captures >= 2 },
  { id: 'save', label: 'Put money toward a goal', ok: (f) => f.saves > 0 },
  { id: 'errand', label: 'Clear an errand', ok: (f) => f.errands > 0 },
  { id: 'refs', label: 'Add 3 refs to an idea board', ok: (f) => f.refs >= 3, when: (f) => f.hasBoard },
  { id: 'shots', label: 'Get 2 shots off a shot list', ok: (f) => f.shotsGot >= 2, when: (f) => f.hasBoard },
  { id: 'practise', label: 'Try a skill from your library', ok: (f) => f.tried > 0, when: (f) => f.hasLibrary },
]
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const ALWAYS = POOL.filter((q) => !q.when)
/**
 * Two bonus calls a day, picked from the date alone so both devices agree and adding a habit or
 * a board never rerolls them. A pick that doesn't apply yet (habits before you have any) is
 * swapped for an always-on call, also chosen by the date.
 */
function bonusFor(day: string, f: Facts) {
  const a = hash(day) % POOL.length
  let b = hash(`${day}~`) % (POOL.length - 1)
  if (b >= a) b++
  const picks = [POOL[a], POOL[b]]
  return picks.map((q, i) => {
    if (!q.when || q.when(f)) return q
    const others = ALWAYS.filter((x) => !picks.includes(x))
    return others[hash(`${day}#${i}`) % others.length]
  })
}
function questsFor(day: string, f: Facts): Quest[] {
  return [
    { id: 'court', label: 'Log court (or the rest day)', done: !!f.court, xp: 0, core: true },
    { id: 'focus', label: 'One focus block', done: f.focus > 0, xp: 0, core: true },
    { id: 'slate', label: 'Clear the slate', done: f.slateTotal > 0 && f.slateDone >= f.slateTotal, xp: 0, core: true },
    ...bonusFor(day, f).map((q) => ({ id: q.id, label: q.label, done: q.ok(f), xp: XP.bonusQuest })),
  ]
}

/* ───────────── badges ───────────── */

export interface Badge { id: string; name: string; how: string; got: boolean; progress?: string }

/* ───────────── the whole state ───────────── */

export interface DayResult { day: string; raw: number; xp: number; active: boolean; pass: boolean; streak: number }
export interface Game {
  total: number; level: number; rank: string; nextRank: number | null; into: number; span: number; pct: number
  streak: number; best: number; passes: number; multiplier: number; todayXP: number; todayActive: boolean
  today: Earn[]; recent: Earn[]; quests: Quest[]; callSheetDone: boolean; badges: Badge[]; days: DayResult[]
}

const dayOf = (t: number) => ymd(new Date(t))

export async function gameState(now = new Date()): Promise<Game> {
  const today = ymd(now)
  const [court, focus, tasks, vtasks, training, habits, habitDays, sleep, captures, money, errands, people, reviews, ideas, items, saves, doneLog] = await Promise.all([
    db.court.toArray(), db.focus.toArray(), db.tasks.toArray(), db.ventureTasks.toArray(), db.training.toArray(),
    db.habits.toArray(), db.habitDays.toArray(), db.sleep.toArray(), db.captures.toArray(), db.money.toArray(),
    db.errands.toArray(), db.people.toArray(), db.kv.where('key').startsWith('review:').toArray(),
    db.ideas.toArray(), db.ideaItems.toArray(), db.saves.toArray(),
    db.kv.get('focusDoneLog').then((r) => (r?.value as { title: string; at: number }[] | undefined) ?? []),
  ])

  const earns: Earn[] = []
  const facts = new Map<string, Facts>()
  const F = (d: string) => { let f = facts.get(d); if (!f) { f = emptyFacts(); facts.set(d, f) } return f }
  const earn = (day: string, xp: number, what: string, at?: number) => { if (day <= today) earns.push({ day, xp: Math.round(xp), what, at }) }
  const counts = new Map<string, number>()
  const capped = (day: string, key: string, cap: number) => { const k = `${day}|${key}`; const n = (counts.get(k) ?? 0) + 1; counts.set(k, n); return n <= cap }

  for (const c of court) {
    F(c.date).court = c.status
    earn(c.date, c.status === 'went' ? XP.court : XP.rest, c.status === 'went' ? 'Court' : 'Rest day logged')
  }
  for (const s of focus) {
    const d = dayOf(s.startedAt); F(d).focus++
    earn(d, Math.max(10, XP.focusPer30 * s.minutes / 30), `Focus · ${s.minutes} min`, s.startedAt)
  }
  // A task belongs to the slate of the day it was finished. Unfinished ones carry over, so they
  // count against today's slate only, the same way Today shows them. Finishing a late task
  // never clears a past day's call sheet.
  for (const t of tasks) {
    if (!t.done) { if (t.date <= today) F(today).slateTotal++; continue }
    const d = t.doneAt ? dayOf(t.doneAt) : t.date
    F(d).slateTotal++; F(d).slateDone++
    earn(d, XP.task, `Slate · ${t.title}`, t.doneAt)
  }
  for (const t of vtasks) if (t.done && t.doneAt) earn(dayOf(t.doneAt), XP.ventureStep, `RANGE Kit · ${t.title}`, t.doneAt)
  for (const s of training) {
    F(s.date).sessions++
    const mult = 0.6 + 0.2 * s.effort
    earn(s.date, XP.sessionBase + Math.min(s.minutes, 90) / 3 * mult, `${s.kind[0]}${s.kind.slice(1).toLowerCase()} · ${s.minutes} min`, s.createdAt)
  }
  for (const h of habitDays) {
    F(h.date).habits++
    earn(h.date, XP.habit, `Habit · ${habits.find((x) => x.id === h.habitId)?.name ?? 'done'}`)
  }
  for (const n of sleep) {
    F(n.date).sleep = n.hours
    earn(n.date, XP.sleep + (n.hours >= 7 ? XP.sleepGood : 0), `Sleep · ${n.hours}h`)
  }
  for (const c of captures) {
    const d = dayOf(c.createdAt); F(d).captures++
    if (capped(d, 'cap', XP.captureCap)) earn(d, XP.capture, `Capture · ${c.type.toLowerCase()}`, c.createdAt)
  }
  for (const m of money) {
    if (m.kind === 'saved' && m.amount > 0) { F(m.date).saves++; earn(m.date, XP.saved, 'Saved toward a goal', m.createdAt) }
    else if (m.kind !== 'saved' && capped(m.date, 'money', XP.moneyLogCap)) earn(m.date, XP.moneyLog, `Logged money ${m.kind}`, m.createdAt)
  }
  for (const e of errands) if (e.done && e.doneAt) { const d = dayOf(e.doneAt); F(d).errands++; earn(d, XP.errand, `Errand · ${e.title}`, e.doneAt) }
  for (const p of people) {
    const dates = p.log ?? (p.last >= dayOf(p.createdAt) ? [p.last] : [])
    for (const d of new Set(dates)) earn(d, XP.checkin, `Checked in with ${p.name}`)
  }
  for (const r of reviews) {
    const v = r.value as Record<string, string> | undefined
    const period = r.key.split(':')[1]
    if (v?.savedOn && XP.review[period]) earn(v.savedOn, XP.review[period], `${period[0].toUpperCase()}${period.slice(1)} review`)
  }
  for (const i of ideas) {
    earn(dayOf(i.createdAt), XP.board, `New idea board · ${i.title}`, i.createdAt)
    if (i.status === 'done' && i.doneAt) earn(dayOf(i.doneAt), XP.wrap, `Wrapped · ${i.title}`, i.doneAt)
  }
  for (const it of items) {
    const d = dayOf(it.createdAt)
    if (it.kind === 'REF') { F(d).refs++; if (capped(d, 'ref', XP.refCap)) earn(d, XP.ref, 'Moodboard ref', it.createdAt) }
    if (it.kind === 'SHOT' && it.done && it.doneAt) { const g = dayOf(it.doneAt); F(g).shotsGot++; earn(g, XP.shotGot, `Shot got · ${it.text}`, it.doneAt) }
  }
  for (const sv of saves) {
    const d = dayOf(sv.createdAt)
    if (capped(d, 'save', XP.saveCap)) earn(d, XP.save, 'Saved to the skill library', sv.createdAt)
    for (const t of sv.tried) { const g = dayOf(t); F(g).tried++; earn(g, XP.tried, `Tried · ${sv.title || sv.note || 'a saved skill'}`, t) }
  }
  for (const d of doneLog) { const day = dayOf(d.at); F(day).focus++; earn(day, XP.oneThing, `One thing done · ${d.title}`, d.at) }
  const firstSave = saves.length ? dayOf(Math.min(...saves.map((x) => x.createdAt))) : null
  const firstBoard = ideas.length ? dayOf(Math.min(...ideas.map((i) => i.createdAt))) : null
  const habitFrom = habits.length ? habits.map((h) => dayOf(h.createdAt)).sort() : []

  // Walk every day from the first record to today.
  const byDay = new Map<string, number>()
  for (const e of earns) byDay.set(e.day, (byDay.get(e.day) ?? 0) + e.xp)
  const start = [...byDay.keys(), today].sort()[0]
  const days: DayResult[] = []
  let total = 0, streak = 0, best = 0, passes = 0, callSheets = 0
  let todayQuests: Quest[] = [], todayRaw = 0, mult = 1
  for (let d = new Date(`${start}T12:00:00`), day = start; day <= today; d = addDays(d, 1), day = ymd(d)) {
    const f = F(day)
    f.habitCount = habitFrom.filter((h) => h <= day).length
    f.hasBoard = !!firstBoard && firstBoard <= day
    f.hasLibrary = !!firstSave && firstSave <= day
    const quests = questsFor(day, f)
    let raw = byDay.get(day) ?? 0
    const sheet = quests.filter((q) => q.core).every((q) => q.done)
    if (sheet) { raw += XP.callSheet; callSheets++ }
    raw += quests.filter((q) => !q.core && q.done).length * XP.bonusQuest
    mult = 1 + Math.min(0.5, 0.1 * Math.floor(streak / 7))
    const cappedXp = raw <= DAILY_SOFT_CAP ? raw : DAILY_SOFT_CAP + (raw - DAILY_SOFT_CAP) / 2
    const xp = Math.round(cappedXp * mult)
    total += xp
    const active = raw >= ACTIVE_MIN
    let pass = false
    if (active) {
      streak++
      if (streak % 7 === 0 && passes < MAX_PASSES) passes++
    } else if (day !== today) {
      if (streak > 0 && passes > 0) { passes--; pass = true } else streak = 0
    }
    best = Math.max(best, streak)
    days.push({ day, raw, xp, active, pass, streak })
    if (day === today) { todayQuests = quests; todayRaw = raw }
  }
  const wraps = ideas.filter((i) => i.status === 'done').length

  const lv = levelOf(total)
  const sorted = [...earns].sort((a, b) => (b.day.localeCompare(a.day)) || ((b.at ?? 0) - (a.at ?? 0)))
  const todayList = sorted.filter((e) => e.day === today)
  const courtWent = court.filter((c) => c.status === 'went').length
  const tasksDone = tasks.filter((t) => t.done).length
  const shotsGot = items.filter((i) => i.kind === 'SHOT' && i.done).length
  const weeksHit = (() => {
    // Weeks (Mon–Sun) with 5+ sessions counting court.
    const wk = new Map<string, number>()
    const monday = (s: string) => { const x = new Date(`${s}T12:00:00`); return ymd(addDays(x, -((x.getDay() + 6) % 7))) }
    for (const c of court) if (c.status === 'went') wk.set(monday(c.date), (wk.get(monday(c.date)) ?? 0) + 1)
    for (const t of training) wk.set(monday(t.date), (wk.get(monday(t.date)) ?? 0) + 1)
    return [...wk.values()].filter((n) => n >= 5).length
  })()
  const rested = (() => {
    // Nights in a row: a gap in the log breaks the run like a short night does.
    let run = 0, top = 0, prev = ''
    for (const n of [...sleep].sort((a, b) => a.date.localeCompare(b.date))) {
      const follows = prev && ymd(addDays(new Date(`${prev}T12:00:00`), 1)) === n.date
      run = n.hours >= 7 ? (follows ? run + 1 : 1) : 0
      prev = n.date; top = Math.max(top, run)
    }
    return top
  })()
  const b = (id: string, name: string, how: string, have: number, need: number): Badge => ({ id, name, how, got: have >= need, progress: have >= need ? undefined : `${have} of ${need}` })
  const badges: Badge[] = [
    b('first', 'First light', 'Earn your first XP', total > 0 ? 1 : 0, 1),
    b('court10', 'Court regular', 'Make court 10 times', courtWent, 10),
    b('court50', 'Gym rat', 'Make court 50 times', courtWent, 50),
    b('streak7', 'Week one', 'A 7-day streak', best, 7),
    b('streak30', 'Thirty straight', 'A 30-day streak', best, 30),
    b('streak100', 'Hundred club', 'A 100-day streak', best, 100),
    b('focus25', 'Deep work', '25 focus blocks', focus.length, 25),
    b('slate50', 'Clean slate', 'Finish 50 slate tasks', tasksDone, 50),
    b('sheet10', 'That’s a wrap', 'Complete the call sheet 10 times', callSheets, 10),
    b('week', 'Iron week', 'Hit 5 sessions in a week', weeksHit, 1),
    b('rested', 'Well rested', '7 nights of 7h+ in a row', rested, 7),
    b('board', 'Spark', 'Start your first idea board', ideas.length, 1),
    b('shots25', 'Shot caller', 'Get 25 shots off your lists', shotsGot, 25),
    b('wrap', 'Delivered', 'Wrap an idea board', wraps, 1),
    b('library', 'Student of the game', 'Try 10 skills from your library', saves.reduce((a, x) => a + x.tried.length, 0), 10),
    b('save10', 'Kit builder', 'Save toward a goal 10 times', money.filter((m) => m.kind === 'saved' && m.amount > 0).length, 10),
    b('lv10', 'Grip', 'Reach level 10', lv.level, 10),
    b('lv25', 'Camera op', 'Reach level 25', lv.level, 25),
  ]

  return {
    total, ...lv, rank: rankOf(lv.level), nextRank: nextRankAt(lv.level),
    streak, best, passes, multiplier: mult,
    todayXP: days[days.length - 1]?.xp ?? 0, todayActive: todayRaw >= ACTIVE_MIN,
    today: todayList, recent: sorted.slice(0, 30), quests: todayQuests,
    callSheetDone: todayQuests.filter((q) => q.core).every((q) => q.done),
    badges, days,
  }
}
