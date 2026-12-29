import Dexie, { type Table } from 'dexie'

export type Tag = 'BODY' | 'VENTURE' | 'CLIENT' | 'LIFE' | 'STUDIO' | 'TASK'
/** `rolls` counts the days a task was carried over; after three, the morning plan asks if you still want it. `jobId` = the job it's a step of. */
export interface Task { id?: number; title: string; tag: Tag; date: string; done: boolean; doneAt?: number; createdAt: number; rolls?: number; jobId?: number }
export type CaptureType = 'IDEA' | 'TASK' | 'SHOT' | 'POSTER' | 'MONEY' | 'NOTE'
export interface Capture { id?: number; text: string; type: CaptureType; audio?: Blob; durationSec?: number; createdAt: number; filed: boolean; filedTo?: string }
export interface FocusSession { id?: number; title: string; startedAt: number; minutes: number }
export interface CourtDay { date: string; status: 'went' | 'skipped' }
export interface Gate { id: string; label: string; value: number; target: number; note: string; order: number }
export interface VentureTask { id?: number; title: string; done: boolean; doneAt?: number; order: number }
export type MoneyKind = 'spent' | 'earned' | 'saved'
/**
 * spent = money out (`category`; `big` keeps it outside the daily cap; `potId` = paid out of a pot; `preset` and `alt`
 * = the one-tap spend it came from and the cheaper option it replaced). earned = money in, with a `source`.
 * saved = moved into the pot `goalId` (negative moves it back out). `code` = the M-Pesa code, so a text logs once.
 */
export interface MoneyEntry { id?: number; kind: MoneyKind; amount: number; note: string; goalId?: string; date: string; createdAt: number; category?: string; big?: boolean; potId?: string; source?: string; payee?: string; code?: string; preset?: string; alt?: number }
/** A pot. `book` keeps RANGE money apart from your own; `step` raises the monthly amount from a month on; `auto` = the target follows your costs. */
export interface Goal { id: string; name: string; target: number | null; note: string; order: number; book?: 'personal' | 'business'; by?: string; monthly?: number; step?: { from: string; monthly: number }; home?: string; rate?: number; auto?: boolean
  /** Place in line: goals with one fill one at a time. `wish` = the target is its wishlist added up. `sell` = what the old one should bring in. */
  queue?: number; wish?: boolean; sell?: number; sellName?: string; boughtAt?: number }
/** A wishlist item. `addedAt` starts the 72-hour cooling-off; buying pays for it out of `potId`. */
export interface BoardItem { id?: number; name: string; status: 'done' | 'next' | 'later'; order: number; price?: number; potId?: string; addedAt?: number; boughtAt?: number }
export interface Job { id?: number; code: string; title: string; client: string; kind: string; stage: number; due: string; notes: string; createdAt: number; fee?: number; paidAt?: number; doneAt?: number; prevStage?: number }
export interface Preset { id?: number; title: string; kind: 'CST' | 'PROMPT' | 'CHEAT'; source: string; body: string }
export interface KV { key: string; value: unknown }
// Body
export type TrainKind = 'GYM' | 'RUN' | 'SKILLS' | 'MOBILITY' | 'GAME' | 'OTHER'
/** `of` = the routine session it was, as `${routineId}|${session}`. */
export interface Training { id?: number; date: string; kind: TrainKind; minutes: number; effort: number; note: string; createdAt: number; of?: string }
/** One session of a routine: saved drills in order. `day` = the weekday you gave it, 0 for Monday. A drill keeps its title in case the save goes. */
export interface RoutineSession { name: string; day?: number; drills: { save: number; title: string; minutes: number }[] }
/** Training sessions built from your saves. The one without `endedAt` is the one you follow; the others stay under Earlier routines. */
export interface Routine { id?: number; title: string; sessions: RoutineSession[]; createdAt: number; endedAt?: number }
export interface Habit { id?: number; name: string; order: number; createdAt: number }
/** One row per habit done on a day. key = `${habitId}|${date}` */
export interface HabitDay { key: string; habitId: number; date: string }
/** Sleep for the night that ended on `date`. */
export interface SleepNight { date: string; hours: number }
// Life
export type Cadence = 'monthly' | 'yearly' | 'once'
/** `ends` = the last payment (a loan); after it the bill drops off. `day` = its real day of the month, kept once a short month moves `due` earlier. */
export interface Bill { id?: number; name: string; amount: number; cadence: Cadence; due: string; logToMoney: boolean; createdAt: number; ends?: string; day?: number }
/** `log` keeps every check-in date; `last` is the latest, for the due date. */
export interface Person { id?: number; name: string; every: number; last: string; note: string; log?: string[]; createdAt: number }
/** `firstDue` keeps the real due date when an overdue errand is carried to today. */
export interface Errand { id?: number; title: string; due: string; done: boolean; doneAt?: number; createdAt: number; rolls?: number; firstDue?: string }
// Idea boards
export type IdeaKind = 'VIDEO' | 'DESIGN' | 'POSTER' | 'PHOTO' | 'OTHER'
export type IdeaStatus = 'spark' | 'develop' | 'shoot' | 'edit' | 'done'
/** One idea grown into a board: brief, moodboard references and a shot list. `spotlight` puts it on Today. */
export interface Idea { id?: number; title: string; kind: IdeaKind; status: IdeaStatus; brief: string; due: string; spotlight: boolean; captureId?: number; doneAt?: number; prep?: string; createdAt: number }
export type IdeaItemKind = 'REF' | 'SHOT'
export type ShotSize = 'WIDE' | 'MED' | 'CU' | 'INSERT' | 'MOVE'
/** A moodboard reference (a link: Instagram, Pinterest, YouTube, TikTok, an image) or a shot on the list. */
export interface IdeaItem { id?: number; ideaId: number; kind: IdeaItemKind; url?: string; text: string; title?: string; size?: ShotSize; done: boolean; doneAt?: number; order: number; createdAt: number }
/**
 * A tutorial, tip or reference saved to learn from: a reel, TikTok, pin or video (or an uploaded
 * file), tagged by skill. `transcript` and `lesson` come from the video's sound (and frames, for an
 * uploaded file). `media` is the uploaded file itself and `poster` a still from it: both stay on
 * this device, out of sync and backups. `autoSkills` are the tags the last transcript added, so a
 * new one can replace them without touching the ones you picked.
 *
 * RANGE fills in the title, skills, steps and board by itself. `mine` lists the ones you've changed, which it then
 * leaves alone. `caption` = the platform's own title, `idea` = the board it fits, `readAt` = when the steps came in,
 * `todo` = how many more times to try reading it, while that's still waiting.
 */
export type SaveField = 'title' | 'skills' | 'lesson' | 'idea'
export interface Save { id?: number; url: string; title: string; caption?: string; author?: string; thumb?: string; note: string; tip?: string; skills: string[]; autoSkills?: string[]; mine?: SaveField[]; idea?: number; readAt?: number; todo?: number; tried: number[]; transcript?: string; lesson?: string; media?: Blob; mediaName?: string; poster?: string; createdAt: number }

/** A change the assistant suggested. Nothing happens until you approve it. */
export type Suggestion = { title: string; state: 'open' | 'done' | 'no' } & (
  | { kind: 'tasks'; tasks: { title: string; date: string }[]; job?: number }
  | { kind: 'idea_draft'; idea: number; brief: string; shots: { size: ShotSize; text: string }[]; saves: number[] }
  // `ids` = the saves it's built from.
  | { kind: 'routine'; ids: number[]; sessions: RoutineSession[] }
  | { kind: 'wishlist_order'; ids: number[] }
  | { kind: 'goal_order'; ids: string[] })
/** Something the assistant asks before it drafts, with answers to tap. `a` = what you answered. */
export interface Question { q: string; options: string[]; a?: string }
/** `web` = what was looked up for this answer, and the pages it came from. */
export interface ChatMessage { who: 'me' | 'range'; text: string; at: number; from?: string[]; suggestions?: Suggestion[]; questions?: Question[]; web?: { asked: string[]; sources: { title: string; url: string }[] } }
/** One conversation with the assistant. It goes 30 days after its last message. `idea` = the board it's about, if one was open. */
export interface Chat { id?: number; createdAt: number; updatedAt: number; messages: ChatMessage[]; idea?: number }

/** Fields that never leave the device: voice notes, uploaded videos and stills taken from them. */
const DEVICE_ONLY = ['audio', 'media', 'poster'] as const
/** Tables that can hold device-only fields. */
const DEVICE_TABLES = new Set(['captures', 'saves'])

/** A copy of a row without its device-only fields, for sync and backups. */
export function stripDeviceOnly<T extends object>(r: T): T {
  const c = { ...r } as Record<string, unknown>
  for (const k of DEVICE_ONLY) delete c[k]
  return c as T
}

/** Puts this device's own files back on a row that came from sync or a backup. */
export function keepDeviceOnly(row: Record<string, unknown>, local: Record<string, unknown> | undefined) {
  if (!local) return row
  for (const k of DEVICE_ONLY) if (local[k] !== undefined) row[k] = local[k]
  return row
}

class RangeDB extends Dexie {
  tasks!: Table<Task, number>
  captures!: Table<Capture, number>
  focus!: Table<FocusSession, number>
  court!: Table<CourtDay, string>
  gates!: Table<Gate, string>
  ventureTasks!: Table<VentureTask, number>
  money!: Table<MoneyEntry, number>
  goals!: Table<Goal, string>
  board!: Table<BoardItem, number>
  jobs!: Table<Job, number>
  presets!: Table<Preset, number>
  kv!: Table<KV, string>
  training!: Table<Training, number>
  habits!: Table<Habit, number>
  habitDays!: Table<HabitDay, string>
  sleep!: Table<SleepNight, string>
  bills!: Table<Bill, number>
  people!: Table<Person, number>
  errands!: Table<Errand, number>
  ideas!: Table<Idea, number>
  ideaItems!: Table<IdeaItem, number>
  saves!: Table<Save, number>
  chats!: Table<Chat, number>
  routines!: Table<Routine, number>
  constructor() {
    super('range')
    this.version(1).stores({
      tasks: '++id, date, done, tag',
      captures: '++id, createdAt, type, filed',
      focus: '++id, startedAt',
      court: 'date',
      gates: 'id, order',
      ventureTasks: '++id, order',
      money: '++id, date, kind, goalId, createdAt',
      goals: 'id, order',
      board: '++id, order',
      jobs: '++id, stage, createdAt',
      presets: '++id, kind',
      kv: 'key',
    })
    // v2: Body and Life
    this.version(2).stores({
      training: '++id, date, kind',
      habits: '++id, order',
      habitDays: 'key, habitId, date',
      sleep: 'date',
      bills: '++id, due',
      people: '++id, last',
      errands: '++id, due, done',
    })
    // v3: idea boards (moodboard + shot list), spotlit on Today
    this.version(3).stores({
      ideas: '++id, status, createdAt',
      ideaItems: '++id, ideaId, kind, createdAt',
    })
    // v4: skill library (saved tutorials and references)
    this.version(4).stores({
      saves: '++id, createdAt',
    })
    // v5: Money overhaul. M-Pesa codes are indexed so a shared text logs once.
    // Goals become pots in two books in repairPots, after the database opens, so that step can never hold up the upgrade.
    this.version(5).stores({
      money: '++id, date, kind, goalId, createdAt, code',
    })
    // v6: conversations with the assistant
    this.version(6).stores({
      chats: '++id, updatedAt',
    })
    // v7: training routines built from saved drills
    this.version(7).stores({
      routines: '++id, createdAt',
    })
  }
}
export const db = new RangeDB()
// A newer RANGE opened in another window or tab: let go of the database so it can upgrade, then reload into it.
db.on('versionchange', () => { db.close(); location.reload() })

/** Conversations go 30 days after their last message. With Sync on, the cloud copy goes with them. */
export const dropOldChats = () => db.chats.where('updatedAt').below(Date.now() - 30 * 86400_000).delete()

export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const r = await db.kv.get(key)
  return (r?.value as T) ?? fallback
}
export const setKV = (key: string, value: unknown) => db.kv.put({ key, value })

/** RANGE Kit is on hold unless you switch it on in Settings. Its records are kept either way. */
export const getKitOn = () => getKV('kitOn', false)

export const PHASES = [
  { n: 1, short: '27 EST', name: 'Establish', year: 2027, goal: 'Prove demand and build trust before owning gear; save the first kit.', gate: '150+ community members, about 76 brokered days with zero unpaid damage, 15+ pre-bookings for January 2028, kit bought.' },
  { n: 2, short: '28 BRAND', name: 'Build the brand', year: 2028, goal: 'Turn the community into paying renters of owned kit.', gate: 'Owned lights average 5+ rental days a month for 3 months; income about 30 to 40% above salary in sight.' },
  { n: 3, short: '29 GROW', name: 'Grow and go full-time', year: 2029, goal: 'Add cameras, get a base, founder full-time once the trigger holds.', gate: 'Trigger met 3 months running; owned gear at 7+ days a month; 3 months of fixed costs in cash.' },
  { n: 4, short: '30 SCALE', name: 'Shop, team and RANGE Suites', year: 2030, goal: 'A shop that runs day to day without the founder at the counter.', gate: 'Suites booked 10+ days per seat a month; margin of safety above 10% for two quarters.' },
  { n: 5, short: '31 LEAD', name: 'Lead in Kenya and East Africa', year: 2031, goal: 'First call for international productions in Kenya.', gate: 'Founder works on the business, not in it.' },
]

/** RANGE Kit base-case kit fund path (KES, saved towards first kit), from the 5-year model. */
export const KIT_PATH = [5000, 2000, 1472, 9418, 25835, 43725, 64560, 95285, 122010, 158625, 191240, 235134]

/** What the old goals become as pots (v5). */
const POT_PATCH: Record<string, Partial<Goal>> = {
  kit: { name: 'Kit fund · first 2-light kit', book: 'business', by: '2027-12-01', monthly: 8000, step: { from: '2027-05', monthly: 15000 }, home: 'Ziidi', note: 'RANGE money. 8,000 a month, 15,000 from May 2027, plus every design gig. Buy in December 2027.' },
  reserve: { book: 'business', home: 'Ziidi', note: '10% of every RANGE Kit commission, kept apart.' },
  laptop: { book: 'personal', note: 'After the kit.' },
  emergency: { book: 'personal', auto: true, home: 'Ziidi', note: 'Three months of bills and everyday spending. The target follows your costs.' },
}
const NEW_POTS: Goal[] = [
  { id: 'bigbuys', name: 'Big buys', target: null, note: 'Appliances and one-offs, kept out of the daily cap.', order: 5, book: 'personal', home: 'Ziidi' },
  { id: 'home', name: 'Home', target: null, note: 'The flat: fridge, L-seat, microwave and the rest of the wishlist.', order: 6, book: 'personal', home: 'Ziidi' },
]

/** Turns pre-v5 goals into pots. */
async function patchPots(goals: Table<Goal, string>, board: Table<BoardItem, number>) {
  for (const [id, patch] of Object.entries(POT_PATCH)) {
    const g = await goals.get(id)
    // An emergency target you typed yourself stays yours.
    if (g) await goals.update(id, id === 'emergency' && g.target ? { ...patch, auto: false } : patch)
  }
  for (const p of NEW_POTS) if (!(await goals.get(p.id))) await goals.put(p)
  await board.toCollection().modify((b) => { b.potId ??= 'home' })
}

/**
 * At start-up and after a restore: goals from before pots (no goal in a book) become pots.
 * All in one transaction, so it either finishes or changes nothing and tries again next time.
 */
export async function repairPots() {
  await db.transaction('rw', db.goals, db.board, async () => {
    const goals = await db.goals.toArray()
    if (!goals.length || goals.some((g) => g.book)) return
    await patchPots(db.goals, db.board)
  })
}

export async function ensureSeed() {
  if (await db.kv.get('seeded')) return
  await db.transaction('rw', db.tables, async () => {
    await db.gates.bulkPut([
      { id: 'community', label: 'Community', value: 0, target: 150, note: 'Jan: first 10 to 20', order: 1 },
      { id: 'brokered', label: 'Brokered days', value: 0, target: 76, note: 'First bookings in March', order: 2 },
      { id: 'prebook', label: 'Pre-bookings', value: 0, target: 15, note: 'List opens in October', order: 3 },
    ])
    const ninety = [
      'Read the employment contract for side-business clauses',
      'BRS name search, confirm handles, buy rangekit.co.ke',
      'Second SIM, WhatsApp Business, invite 10 to 20 to the community',
      'Start the KES 8,000 standing order on payday',
      'Post 8 pieces in January (origin story)',
      'Register the business name; NCBA account and M-Pesa till',
      'Write rental and consignment agreements; lawyer review',
      'Sign the first consignment partner and weekday operator',
      'List 10 gear owners; onboard 2 to 3 by March',
      'Set up booking, inventory and savings trackers',
    ]
    await db.ventureTasks.bulkAdd(ninety.map((title, i) => ({ title, done: false, order: i })))
    await db.goals.bulkPut([
      { id: 'kit', name: 'Kit fund · first 2-light kit', target: 215000, note: '', order: 1, ...POT_PATCH.kit },
      { id: 'reserve', name: 'Damage reserve', target: null, note: '', order: 2, ...POT_PATCH.reserve },
      { id: 'laptop', name: 'Laptop upgrade', target: null, note: '', order: 3, ...POT_PATCH.laptop },
      { id: 'emergency', name: 'Emergency fund', target: null, note: '', order: 4, ...POT_PATCH.emergency },
      ...NEW_POTS,
    ])
    await db.board.bulkAdd([
      ['Mattress', 'done'], ['Duvet', 'done'], ['Bedsheets', 'next'], ['L-seat', 'next'], ['Fridge', 'next'], ['Microwave', 'next'],
      ['TV', 'later'], ['TV stand', 'later'], ['Carpet', 'later'], ['Sound system', 'later'],
    ].map(([name, status], i) => ({ name, status: status as BoardItem['status'], order: i, potId: 'home' })))
    await db.presets.bulkAdd([
      { kind: 'CST', title: 'Sony A7 III · S-Log3 → Rec.709', source: 'RESOLVE · CST', body: 'Color Space Transform node after your balance node.\nInput color space: Sony S-Gamut3.Cine\nInput gamma: Sony S-Log3\nOutput color space: Rec.709\nOutput gamma: Gamma 2.4\nTone mapping: Luminance mapping' },
      { kind: 'CST', title: 'Sony A7 III · HLG → Rec.709', source: 'RESOLVE · CST', body: 'Input color space: Rec.2020\nInput gamma: Rec.2100 HLG\nOutput color space: Rec.709\nOutput gamma: Gamma 2.4\nTone mapping: Luminance mapping' },
      { kind: 'CST', title: 'DJI Pocket 3 · D-Log M → Rec.709', source: 'RESOLVE · LUT', body: "Apply DJI's official D-Log M to Rec.709 LUT on a node after your balance node.\nExpose for the LUT: check skin and highlights after conversion, not before." },
      { kind: 'PROMPT', title: 'Identity preservation', source: 'PROMPT · HIGGSFIELD', body: 'Keep the subject exactly as in the reference: face, skin texture, hair, body proportions, clothing, logos and text. Change only: [THE REQUESTED CHANGE]. Do not alter composition, pose or framing unless asked.' },
      { kind: 'PROMPT', title: 'Athlete cutout engine', source: 'PROMPT · POSTER', body: 'Extract the athlete from the background as a clean transparent PNG. Preserve hair edges, jersey numbers, logos and fingers. No smoothing, no reshaping, no added detail.' },
      { kind: 'PROMPT', title: 'Poster background engine', source: 'PROMPT · POSTER', body: 'Build a background for a sports poster: [TEAM] colours, [MOOD], grunge texture, light rays from [DIRECTION]. Leave the centre third clear for the cutout. No text, no logos.' },
      { kind: 'CHEAT', title: 'Focal lengths', source: 'CAMERA CHEAT SHEET', body: 'Wide: 16 to 24mm (space, establishing)\nMedium: 35 to 50mm (people in context)\nClose-up: 85mm+ (faces, detail)' },
    ])
    await db.kv.bulkPut([
      { key: 'monthlyLock', value: 'Start the RANGE Kit community' },
      { key: 'focus', value: { title: 'BRS name search + handles', tag: 'VENTURE' } },
      { key: 'courtTime', value: '06:00' },
      { key: 'wakeTime', value: '05:40' },
      { key: 'focusMinutes', value: 30 },
      { key: 'model', value: 'gemini-flash-latest' },
      { key: 'seeded', value: true },
    ])
  })
}

export async function exportAll() {
  const out: Record<string, unknown[]> = {}
  for (const t of db.tables) {
    // Conversations last 30 days, so they don't go into a file that lasts longer.
    if (t.name === 'chats') continue
    const rows = await t.toArray()
    out[t.name] = rows.map((r) => {
      const c = stripDeviceOnly(r as Record<string, unknown>)
      if (t.name === 'kv' && (c.key === 'geminiKey' || c.key === 'calendarUrl')) return null
      return c
    }).filter(Boolean)
  }
  return { app: 'RANGE', version: 1, exportedAt: new Date().toISOString(), data: out }
}

export async function importAll(json: { app?: string; data?: Record<string, unknown[]> }) {
  if (json.app !== 'RANGE' || !json.data) throw new Error('Not a RANGE backup file')
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      const rows = json.data![t.name]
      if (!rows) continue
      // Device-only secrets survive a restore.
      const keep = t.name === 'kv' ? (await t.bulkGet(['geminiKey', 'calendarUrl'])).filter(Boolean) : []
      // So do voice notes and uploaded videos, on the rows they belong to (same id, same moment made).
      const local = new Map<unknown, Record<string, unknown>>()
      if (DEVICE_TABLES.has(t.name)) {
        for (const r of (await t.toArray()) as Record<string, unknown>[]) if (DEVICE_ONLY.some((k) => r[k] !== undefined)) local.set(r.id, r)
      }
      const restored = local.size
        ? (rows as Record<string, unknown>[]).map((r) => { const l = local.get(r.id); return l && l.createdAt === r.createdAt ? keepDeviceOnly({ ...r }, l) : r })
        : rows
      await t.clear()
      await t.bulkPut(restored as never[])
      if (keep.length) await t.bulkPut(keep as never[])
    }
  })
  await repairPots()
}
