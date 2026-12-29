import { snapshot, type Refs } from './ai'
import { db, type Chat, type ChatMessage, type IdeaItem, type Question, type Save, type Suggestion } from './db'
import { SIZES } from './ideas'
import { ymd } from './lib'
import { parseYmd } from './life'
import { queueOf } from './money'
import { nameShield } from './names'
import { drillName, ENOUGH, isDrill, sessionMinutes, startRoutine } from './routine'
import { identity } from './sync'

/*
  The assistant behind the floating button. It sends your records and the conversation to RANGE's own server
  (api/ask.ts), which asks Claude. Check-in names go out as "Person 1". Anything it wants to change comes back
  as a suggestion, and only `approve` below ever writes one to your records.
*/

/** A conversation picks up where it left off for this long; after that the button opens a new one. */
const SAME_CHAT_MS = 6 * 3600_000
/** Older turns stay in the conversation on screen but aren't sent again. */
const TURNS = 16

/** Opens the assistant from anywhere, with a question already asked if there is one. */
export const openAssistant = (question = '') => dispatchEvent(new CustomEvent('range:ask', { detail: question }))

/* ───────────── talking to the server ───────────── */

export interface Usage { usedKes: number; limitKes: number }

export async function call(init: RequestInit = {}) {
  if (!navigator.onLine) throw new Error('OFFLINE')
  const me = await identity()
  if (!me) throw new Error('SIGN_IN')
  const res = await fetch('/api/ask', { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${me.token}`, 'x-range-key': me.key } })
    .catch(() => { throw new Error('NO_REPLY') })
  const j = await res.json().catch(() => null) as Record<string, unknown> | null
  if (!res.ok || !j) throw new Error(typeof j?.code === 'string' ? j.code : 'NO_REPLY')
  return j
}

export const getUsage = async () => await call() as unknown as Usage

const nextMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) }

export function assistantError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  switch (m) {
    case 'OFFLINE': return 'You’re offline. The assistant needs a connection; everything else in RANGE still works.'
    case 'SIGN_IN': return 'Sign in to Sync in Settings first. That’s how the assistant knows it’s you.'
    case 'NOT_SET_UP': return 'The assistant isn’t set up yet. The steps are in Settings, under Assistant.'
    case 'NOT_OWNER': return 'This account isn’t the one the assistant is set up for. Check RANGE_OWNER in Settings, under Assistant.'
    case 'LIMIT': return `This month’s KES 650 is used up, so the assistant is paused until ${nextMonth()}. Everything else in RANGE still works.`
    case 'BAD_KEY': return 'Claude refused the key. Check ANTHROPIC_API_KEY in your Vercel settings.'
    case 'NO_CREDIT': return 'Your Claude API credit has run out, so it can’t answer until there’s more.'
    case 'LEDGER': return 'RANGE couldn’t check this month’s total in your Supabase project, so it didn’t ask. Try again in a minute.'
    case 'REFUSED': return 'Claude wouldn’t answer that one. Try putting it another way.'
    case 'TOO_LONG': return 'That’s too much to send at once. Start a new chat and try again.'
    case 'NO_SEARCH': return 'Web search is switched off for your Claude key, so it couldn’t look that up. Turn it on in the Claude Console, under Settings, then Capabilities.'
    case 'NO_ANSWER': return 'The answer came back broken. Try again.'
    case 'BUSY': return 'Claude is busy right now. Try again in a minute.'
    default: return 'No answer came back. Check your connection and try again.'
  }
}

/* ───────────── asking ───────────── */

interface Turn { role: 'user' | 'assistant'; text: string }
export interface Answer { text: string; from: string[]; suggestions: Suggestion[]; questions: Question[]; web?: ChatMessage['web']; boxes: Record<string, string> }

const line = (v: unknown, show: (t: string) => string, max: number) => typeof v === 'string' ? show(v).replace(/\s+/g, ' ').trim().slice(0, max) : ''
const items = (v: unknown) => Array.isArray(v) ? v as Record<string, unknown>[] : []
/** The record behind a ref such as "i2", from the list that letter stands for. */
const pick = <T,>(ref: unknown, letter: string, list: T[]): T | undefined => typeof ref === 'string' && new RegExp(`^${letter}\\d+$`).test(ref) ? list[Number(ref.slice(1)) - 1] : undefined

/** What the server sent, checked against your records. Anything that doesn't fit them is dropped. Exported for tests. */
export function readSuggestions(raw: unknown, refs: Partial<{ [K in keyof Refs]: (K extends 'saves' ? Save : { id?: Refs[K][number]['id'] })[] }>, show: (t: string) => string, today = ymd()): Suggestion[] {
  const out: Suggestion[] = []
  for (const s of Array.isArray(raw) ? raw.slice(0, 3) as Record<string, unknown>[] : []) {
    const title = typeof s?.title === 'string' ? show(s.title).trim().slice(0, 120) : ''
    if (!title) continue
    if (s.kind === 'tasks' && Array.isArray(s.tasks)) {
      const tasks = (s.tasks as Record<string, unknown>[]).slice(0, 12).flatMap((t) => {
        const name = typeof t?.title === 'string' ? show(t.title).trim().slice(0, 200) : ''
        const date = typeof t?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && ymd(parseYmd(t.date)) === t.date && t.date >= today ? t.date : today
        return name ? [{ title: name, date }] : []
      })
      const job = pick(s.job, 'j', refs.jobs ?? [])?.id as number | undefined
      if (tasks.length) out.push({ kind: 'tasks', title, tasks, ...(job !== undefined && { job }), state: 'open' })
    }
    if (s.kind === 'idea_draft') {
      const idea = pick(s.idea, 'i', refs.ideas ?? [])?.id as number | undefined
      const brief = typeof s.brief === 'string' ? plain(show(s.brief)).slice(0, 3000) : ''
      const shots = items(s.shots).slice(0, 14).flatMap((x) => { const text = line(x?.text, show, 240), size = SIZES.find(([k]) => k === x?.size)?.[0] ?? 'MED'; return text ? [{ size, text }] : [] })
      // A board holds links, so only saves that have one can go on it.
      const saves = [...new Set((Array.isArray(s.saves) ? s.saves : []).flatMap((r) => { const v = pick(r, 's', refs.saves ?? []); return v?.url ? [v.id as number] : [] }))].slice(0, 4)
      if (idea !== undefined && (brief || shots.length)) out.push({ kind: 'idea_draft', title, idea, brief, shots, saves, state: 'open' })
    }
    if (s.kind === 'routine') {
      const saves = refs.saves ?? []
      // Only drills from the library that have steps, whatever came back.
      const sessions = items(s.sessions).slice(0, 6).flatMap((x) => {
        const drills = items(x?.drills).slice(0, 5).flatMap((d) => {
          const v = pick(d?.save, 's', saves), min = Math.round(Number(d?.minutes))
          return v && isDrill(v) ? [{ save: v.id!, title: drillName(v), minutes: min > 0 ? Math.min(45, Math.max(2, min)) : 10 }] : []
        })
        return drills.length ? [{ name: line(x?.name, show, 40) || 'Session', drills }] : []
      })
      if (sessions.length && saves.filter(isDrill).length >= ENOUGH) out.push({ kind: 'routine', title, ids: [...new Set(sessions.flatMap((x) => x.drills.map((d) => d.save)))], sessions, state: 'open' })
    }
    if ((s.kind === 'wishlist_order' || s.kind === 'goal_order') && Array.isArray(s.refs)) {
      const all = (s.kind === 'goal_order' ? refs.goals : refs.wishes) ?? [], letter = s.kind === 'goal_order' ? 'g' : 'w'
      const picked = [...new Set((s.refs as unknown[]).map((r) => typeof r === 'string' && r.startsWith(letter) ? Number(r.slice(1)) - 1 : -1))].filter((i) => all[i])
      // Any left out keep their place at the end, so nothing falls off the list.
      const order = [...picked, ...all.map((_, i) => i).filter((i) => !picked.includes(i))]
      if (!picked.length || order.every((n, i) => n === i)) continue
      if (s.kind === 'goal_order') out.push({ kind: 'goal_order', title, ids: order.map((i) => all[i].id as string), state: 'open' })
      else out.push({ kind: 'wishlist_order', title, ids: order.map((i) => all[i].id as number), state: 'open' })
    }
  }
  return out
}

const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s+/gm, '').trim()

/** Up to three questions with answers to tap. Exported for tests. */
export const readQuestions = (raw: unknown, show: (t: string) => string): Question[] => items(raw).slice(0, 3).flatMap((x) => {
  const q = line(x?.question, show, 160)
  return q ? [{ q, options: [...new Set((Array.isArray(x.options) ? x.options : []).map((o) => line(o, show, 60)).filter(Boolean))].slice(0, 4) }] : []
})

/** What was looked up and where it came from. Only ordinary web addresses are kept. */
function readWeb(raw: unknown): ChatMessage['web'] {
  const w = raw as { asked?: unknown; sources?: unknown } | null | undefined
  const asked = Array.isArray(w?.asked) ? w.asked.map((q) => line(q, (t) => t, 120)).filter(Boolean) : []
  const sources = items(w?.sources).slice(0, 5).flatMap((s) => typeof s?.url === 'string' && /^https?:\/\//.test(s.url) && URL.canParse(s.url) ? [{ url: s.url, title: line(s.title, (t) => t, 120) || new URL(s.url).hostname }] : [])
  return asked.length ? { asked, sources } : undefined
}

async function ask(turns: Turn[], about: string, o: { review?: boolean; idea?: number } = {}): Promise<Answer> {
  const [{ records, refs }, names] = await Promise.all([snapshot(o.idea), nameShield()])
  const j = await call({ method: 'POST', body: JSON.stringify({
    records: names.hide(JSON.stringify(records)), turns: turns.map((t) => ({ ...t, text: names.hide(t.text) })), about: names.hide(about), review: !!o.review,
  }) })
  return {
    text: typeof j.answer === 'string' ? plain(names.show(j.answer)) : '',
    from: Array.isArray(j.from) ? j.from.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 5) : [],
    suggestions: readSuggestions(j.suggestions, refs, names.show),
    questions: readQuestions(j.questions, names.show),
    web: readWeb(j.web),
    boxes: Object.fromEntries(items(j.boxes).flatMap((b) => { const t = typeof b?.text === 'string' ? plain(names.show(b.text)).slice(0, 1200) : ''; return typeof b?.key === 'string' && t ? [[b.key, t]] : [] })),
  }
}

const nowLine = () => new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A first draft of a week, month or quarter in Review: a few lines to read, and text for each of the boxes named. */
export async function draftReview(request: string, boxes: [key: string, question: string][]) {
  const a = await ask([{ role: 'user', text: `${request}\nBoxes to fill: ${boxes.map(([k, q]) => `${k} = "${q}"`).join('; ')}` }], `Now: ${nowLine()}`, { review: true })
  return { text: a.text, boxes: a.boxes }
}

/* ───────────── conversations ───────────── */

const DID = { open: 'not answered yet', done: 'approved', no: 'turned down' }
/** What a suggestion held, so "make the third shot wider" has something to go on. */
const held = (s: Suggestion) => s.kind === 'tasks' ? ` ${s.tasks.map((t) => `${t.date} ${t.title}`).join('; ')}.`
  : s.kind === 'idea_draft' ? ` Brief: ${s.brief} Shots: ${s.shots.map((x) => `${x.size} ${x.text}`).join('; ') || 'none'}.`
  : s.kind === 'routine' ? ` ${s.sessions.map((x) => `${x.name}, ${sessionMinutes(x)} min: ${x.drills.map((d) => `${d.title} ${d.minutes} min`).join(', ')}`).join('; ')}.` : ''
const asTurn = (m: ChatMessage): Turn => ({
  role: m.who === 'me' ? 'user' : 'assistant',
  text: [m.text,
    ...(m.questions ?? []).map((q) => `[Asked: ${q.q}${q.options.length ? ` (${q.options.join(' / ')})` : ''} ${q.a ? `Answered: ${q.a}` : 'Skipped'}]`),
    ...(m.suggestions ?? []).map((s) => `[Suggested: ${s.title}.${held(s)} ${DID[s.state]}]`),
    ...(m.web ? [`[Looked up: ${m.web.asked.join('; ')}]`] : [])].filter(Boolean).join('\n'),
})

/** Conversations being answered now, so a closed panel or a second tap doesn't ask twice. */
const waiting = new Set<number>()
const faults = new Map<number, string>()
const listeners = new Set<() => void>()
let version = 0
const changed = () => { version++; listeners.forEach((f) => f()) }
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const getVersion = () => version
export const isWaiting = (id?: number) => id !== undefined && waiting.has(id)
export const faultOf = (id?: number) => id === undefined ? undefined : faults.get(id)

export const recentChat = async () => {
  const c = await db.chats.orderBy('updatedAt').last()
  return c && Date.now() - c.updatedAt < SAME_CHAT_MS ? c.id : undefined
}

const push = (id: number, m: ChatMessage, idea?: number | null) => db.transaction('rw', db.chats, async () => {
  const c = await db.chats.get(id)
  if (!c) return false
  // A new draft for a board, or a new routine, takes over from the one before it, so only one can be added.
  const draftOf = (s: Suggestion) => s.kind === 'idea_draft' ? `board ${s.idea}` : s.kind === 'routine' ? s.kind : ''
  const drafts = new Set((m.suggestions ?? []).map(draftOf).filter(Boolean))
  const before = drafts.size ? c.messages.map((x) => x.suggestions ? { ...x, suggestions: x.suggestions.map((s) => s.state === 'open' && drafts.has(draftOf(s)) ? { ...s, state: 'no' as const } : s) } : x) : c.messages
  await db.chats.update(id, { messages: [...before, m], updatedAt: m.at, ...(idea !== undefined && { idea: idea ?? undefined }) })
  return true
})

/** Adds your question to a conversation (a new one without an id) and returns the conversation's id. The answer follows by itself. `idea` = the board that's open; null lets go of the one the chat was about. */
export async function send(text: string, where: string, chatId?: number, idea?: number | null): Promise<number> {
  const m: ChatMessage = { who: 'me', text: text.trim().slice(0, 4000), at: Date.now() }
  if (chatId !== undefined && waiting.has(chatId)) return chatId
  let id = chatId
  if (id === undefined || !(await push(id, m, idea))) id = await db.chats.add({ createdAt: m.at, updatedAt: m.at, messages: [m], ...(idea != null && { idea }) })
  void answer(id, where)
  return id
}

/** Questions the assistant asked that are waiting for you: the ones on its last message, until they're answered or skipped. */
export const openQuestions = (c?: Chat) => { const m = c?.messages.at(-1); return m?.who === 'range' && m.questions?.some((q) => q.a === undefined) ? m.questions : undefined }

/** Answers question `n`, the one showing. The next one follows, and after the last the answers go off together. `null` skips the rest. */
export async function reply(id: number, n: number, text: string | null, where: string) {
  const mine = await db.transaction('rw', db.chats, async () => {
    const c = await db.chats.get(id), qs = openQuestions(c)
    if (!c || !qs) return
    // A double tap can't answer the next question too.
    if (qs.findIndex((q) => q.a === undefined) !== n) return
    const next = text === null ? qs : qs.map((q, i) => i === n ? { ...q, a: text.trim().slice(0, 500) } : q)
    await db.chats.update(id, { messages: [...c.messages.slice(0, -1), { ...c.messages.at(-1)!, questions: next }] })
    if (text !== null && next.some((q) => q.a === undefined)) return
    return [...next.flatMap((q) => q.a ? [q.a] : []), ...(text === null ? ['Skip the questions and draft it now'] : [])].join('\n')
  })
  if (mine) await send(mine, where, id)
}

/** Answers the last question in a conversation. Also what Try again does. */
export async function answer(id: number, where: string) {
  if (waiting.has(id)) return
  waiting.add(id); faults.delete(id); changed()
  try {
    const c = await db.chats.get(id)
    if (!c || c.messages.at(-1)?.who !== 'me') return
    let turns = c.messages.map(asTurn).filter((t) => t.text).slice(-TURNS)
    while (turns[0]?.role === 'assistant') turns = turns.slice(1)
    const a = await ask(turns, `Now: ${nowLine()}. The person has this screen open: ${where}`, { idea: c.idea })
    if (!a.text && !a.suggestions.length && !a.questions.length) throw new Error('NO_ANSWER')
    await push(id, { who: 'range', text: a.text, at: Date.now(), from: a.from.length ? a.from : undefined, suggestions: a.suggestions.length ? a.suggestions : undefined, questions: a.questions.length ? a.questions : undefined, web: a.web })
  } catch (e) { faults.set(id, assistantError(e)) } finally { waiting.delete(id); changed() }
}

/* ───────────── approving ───────────── */

export async function setSuggestion(chat: Chat, message: number, index: number, state: Suggestion['state']) {
  await db.transaction('rw', db.chats, async () => {
    const c = await db.chats.get(chat.id!)
    if (!c) return
    const messages = c.messages.map((m, i) => i === message ? { ...m, suggestions: m.suggestions?.map((s, k) => k === index ? { ...s, state } : s) } : m)
    await db.chats.update(chat.id!, { messages })
  })
}

/** Puts an approved suggestion into your records. Returns the way back. */
export async function approve(s: Suggestion): Promise<() => Promise<unknown>> {
  if (s.kind === 'tasks') {
    const createdAt = Date.now()
    const ids = await db.transaction('rw', db.tasks, async () => {
      const made: number[] = []
      for (const t of s.tasks) made.push(await db.tasks.add({ title: t.title, tag: 'TASK', date: t.date < ymd() ? ymd() : t.date, done: false, createdAt, ...(s.job !== undefined && { jobId: s.job }) }))
      return made
    })
    return () => db.tasks.bulkDelete(ids)
  }
  if (s.kind === 'idea_draft') return addToBoard(s)
  if (s.kind === 'routine') return startRoutine(s.title, s.sessions)
  if (s.kind === 'goal_order') {
    return db.transaction('rw', db.goals, async () => {
      // Read again: goals bought or added since keep a place, after the ones named.
      const now = queueOf(await db.goals.toArray())
      const next = arrange(now, s.ids, (g) => g.id)
      for (const [i, g] of next.entries()) await db.goals.update(g.id, { queue: i + 1 })
      return () => db.transaction('rw', db.goals, async () => { for (const g of now) await db.goals.update(g.id, { queue: g.queue }) })
    })
  }
  if (s.kind !== 'wishlist_order') throw new Error('UNKNOWN')
  return db.transaction('rw', db.board, async () => {
    const now = (await db.board.toArray()).filter((b) => b.status === 'next').sort((a, b) => a.order - b.order)
    const next = arrange(now, s.ids, (w) => w.id!)
    const slots = now.map((w) => w.order), start = Math.min(...slots)
    const clear = new Set(slots).size === slots.length
    for (const [i, w] of next.entries()) await db.board.update(w.id!, { order: clear ? slots[i] : start + i })
    return () => db.transaction('rw', db.board, async () => { for (const w of now) await db.board.update(w.id!, { order: w.order }) })
  })
}

/** The new brief on top, with what was there kept underneath. */
export const mergeBrief = (old: string, draft: string) => !draft.trim() || old.includes(draft.trim()) ? old : !old.trim() || draft.includes(old.trim()) ? draft : `${draft}\n\nEarlier notes\n${old}`

/** An approved draft goes onto its board: the brief, any shots it doesn't have yet, and the saves as moodboard links. */
const addToBoard = (s: Extract<Suggestion, { kind: 'idea_draft' }>) => db.transaction('rw', db.ideas, db.ideaItems, db.saves, async () => {
  const idea = await db.ideas.get(s.idea)
  if (!idea) throw new Error('GONE')
  const on = await db.ideaItems.where('ideaId').equals(s.idea).toArray()
  const has = new Set(on.map((x) => (x.kind === 'SHOT' ? x.text : x.url ?? '').toLowerCase()))
  const saves = (await db.saves.bulkGet(s.saves)).filter((v) => !!v?.url && !has.has(v.url.toLowerCase()))
  let order = on.reduce((m, x) => Math.max(m, x.order), -1) + 1
  const base = { ideaId: s.idea, done: false, createdAt: Date.now() }
  const rows: IdeaItem[] = [
    ...s.shots.filter((x) => !has.has(x.text.toLowerCase())).map((x) => ({ ...base, kind: 'SHOT' as const, size: x.size, text: x.text, order: order++ })),
    ...saves.map((v) => ({ ...base, kind: 'REF' as const, url: v!.url, title: v!.title || undefined, text: v!.tip || v!.note, order: order++ })),
  ]
  const ids: number[] = []
  for (const r of rows) ids.push(await db.ideaItems.add(r))
  const brief = mergeBrief(idea.brief, s.brief)
  await db.ideas.update(s.idea, { brief })
  return () => db.transaction('rw', db.ideas, db.ideaItems, async () => {
    await db.ideaItems.bulkDelete(ids)
    // Leaves the brief alone if you've already changed it since.
    if ((await db.ideas.get(s.idea))?.brief === brief) await db.ideas.update(s.idea, { brief: idea.brief })
  })
})

function arrange<T, K>(now: T[], ids: K[], key: (t: T) => K): T[] {
  const named = ids.flatMap((id) => now.filter((t) => key(t) === id))
  return [...named, ...now.filter((t) => !named.includes(t))]
}
