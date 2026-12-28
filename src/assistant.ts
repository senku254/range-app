import { snapshot } from './ai'
import { db, type Chat, type ChatMessage, type Suggestion } from './db'
import { ymd } from './lib'
import { orderRefs, queueOf } from './money'
import { nameShield } from './names'
import { identity } from './sync'

/*
  The assistant behind the floating button. It sends your records and the conversation to RANGE's own server
  (api/ask.ts), which asks Claude. Check-in names go out as "Person 1". Anything it wants to change comes back
  as a suggestion, and only `approve` below ever writes one to your records.
*/

const KEEP_DAYS = 30
/** A conversation picks up where it left off for this long; after that the button opens a new one. */
const SAME_CHAT_MS = 6 * 3600_000
/** Older turns stay in the conversation on screen but aren't sent again. */
const TURNS = 16

/** Opens the assistant from anywhere, with a question already asked if there is one. */
export const openAssistant = (question = '') => dispatchEvent(new CustomEvent('range:ask', { detail: question }))

/* ───────────── talking to the server ───────────── */

export interface Usage { usedKes: number; limitKes: number }

async function call(init: RequestInit = {}) {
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
    case 'NO_ANSWER': return 'The answer came back broken. Try again.'
    case 'BUSY': return 'Claude is busy right now. Try again in a minute.'
    default: return 'No answer came back. Check your connection and try again.'
  }
}

/* ───────────── asking ───────────── */

interface Turn { role: 'user' | 'assistant'; text: string }
export interface Answer { text: string; from: string[]; suggestions: Suggestion[] }

/** What the server sent, checked against your records. Anything that doesn't fit them is dropped. Exported for tests. */
export function readSuggestions(raw: unknown, refs: { goals: { id: string }[]; wishes: { id?: number }[] }, show: (t: string) => string, today = ymd()): Suggestion[] {
  const out: Suggestion[] = []
  for (const s of Array.isArray(raw) ? raw.slice(0, 3) as Record<string, unknown>[] : []) {
    const title = typeof s?.title === 'string' ? show(s.title).trim().slice(0, 120) : ''
    if (!title) continue
    if (s.kind === 'tasks' && Array.isArray(s.tasks)) {
      const tasks = (s.tasks as Record<string, unknown>[]).slice(0, 12).flatMap((t) => {
        const name = typeof t?.title === 'string' ? show(t.title).trim().slice(0, 200) : ''
        const date = typeof t?.date === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(t.date) && t.date >= today ? t.date : today
        return name ? [{ title: name, date }] : []
      })
      if (tasks.length) out.push({ kind: 'tasks', title, tasks, state: 'open' })
    }
    if ((s.kind === 'wishlist_order' || s.kind === 'goal_order') && Array.isArray(s.refs)) {
      const all = s.kind === 'goal_order' ? refs.goals : refs.wishes, letter = s.kind === 'goal_order' ? 'g' : 'w'
      const picked = [...new Set((s.refs as unknown[]).map((r) => typeof r === 'string' && r.startsWith(letter) ? Number(r.slice(1)) - 1 : -1))].filter((i) => all[i])
      // Any left out keep their place at the end, so nothing falls off the list.
      const order = [...picked, ...all.map((_, i) => i).filter((i) => !picked.includes(i))]
      if (!picked.length || order.every((n, i) => n === i)) continue
      if (s.kind === 'goal_order') out.push({ kind: 'goal_order', title, ids: order.map((i) => refs.goals[i].id), state: 'open' })
      else out.push({ kind: 'wishlist_order', title, ids: order.map((i) => refs.wishes[i].id!), state: 'open' })
    }
  }
  return out
}

const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s+/gm, '').trim()

async function ask(turns: Turn[], about: string, review = false): Promise<Answer> {
  const [records, refs, names] = await Promise.all([snapshot(), orderRefs(), nameShield()])
  const j = await call({ method: 'POST', body: JSON.stringify({
    records: names.hide(JSON.stringify(records)), turns: turns.map((t) => ({ ...t, text: names.hide(t.text) })), about: names.hide(about), review,
  }) })
  return {
    text: typeof j.answer === 'string' ? plain(names.show(j.answer)) : '',
    from: Array.isArray(j.from) ? j.from.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 5) : [],
    suggestions: readSuggestions(j.suggestions, refs, names.show),
  }
}

const nowLine = () => new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A first draft of a week, month or quarter in Review. */
export const draftReview = async (request: string) => (await ask([{ role: 'user', text: request }], `Now: ${nowLine()}`, true)).text

/* ───────────── conversations ───────────── */

const DID = { open: 'not answered yet', done: 'approved', no: 'turned down' }
const asTurn = (m: ChatMessage): Turn => ({
  role: m.who === 'me' ? 'user' : 'assistant',
  text: [m.text, ...(m.suggestions ?? []).map((s) => `[Suggested: ${s.title}. ${DID[s.state]}]`)].filter(Boolean).join('\n'),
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

const push = (id: number, m: ChatMessage) => db.transaction('rw', db.chats, async () => {
  const c = await db.chats.get(id)
  if (c) await db.chats.update(id, { messages: [...c.messages, m], updatedAt: m.at })
  return !!c
})

/** Adds your question to a conversation (a new one without an id) and returns the conversation's id. The answer follows by itself. */
export async function send(text: string, where: string, chatId?: number): Promise<number> {
  const m: ChatMessage = { who: 'me', text: text.trim().slice(0, 4000), at: Date.now() }
  if (chatId !== undefined && waiting.has(chatId)) return chatId
  let id = chatId
  if (id === undefined || !(await push(id, m))) id = await db.chats.add({ createdAt: m.at, updatedAt: m.at, messages: [m] })
  void answer(id, where)
  return id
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
    const a = await ask(turns, `Now: ${nowLine()}. The person has this screen open: ${where}`)
    await push(id, { who: 'range', text: a.text, at: Date.now(), from: a.from.length ? a.from : undefined, suggestions: a.suggestions.length ? a.suggestions : undefined })
  } catch (e) { faults.set(id, assistantError(e)) } finally { waiting.delete(id); changed() }
}

/** Conversations go 30 days after their last message, here and in your cloud copy. */
export const dropOldChats = () => db.chats.where('updatedAt').below(Date.now() - KEEP_DAYS * 86400_000).delete()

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
      for (const t of s.tasks) made.push(await db.tasks.add({ title: t.title, tag: 'TASK', date: t.date < ymd() ? ymd() : t.date, done: false, createdAt }))
      return made
    })
    return () => db.tasks.bulkDelete(ids)
  }
  if (s.kind === 'goal_order') {
    return db.transaction('rw', db.goals, async () => {
      // Read again: goals bought or added since keep a place, after the ones named.
      const now = queueOf(await db.goals.toArray())
      const next = arrange(now, s.ids, (g) => g.id)
      for (const [i, g] of next.entries()) await db.goals.update(g.id, { queue: i + 1 })
      return () => db.transaction('rw', db.goals, async () => { for (const g of now) await db.goals.update(g.id, { queue: g.queue }) })
    })
  }
  return db.transaction('rw', db.board, async () => {
    const now = (await db.board.toArray()).filter((b) => b.status === 'next').sort((a, b) => a.order - b.order)
    const next = arrange(now, s.ids, (w) => w.id!)
    const slots = now.map((w) => w.order), start = Math.min(...slots)
    const clear = new Set(slots).size === slots.length
    for (const [i, w] of next.entries()) await db.board.update(w.id!, { order: clear ? slots[i] : start + i })
    return () => db.transaction('rw', db.board, async () => { for (const w of now) await db.board.update(w.id!, { order: w.order }) })
  })
}

function arrange<T, K>(now: T[], ids: K[], key: (t: T) => K): T[] {
  const named = ids.flatMap((id) => now.filter((t) => key(t) === id))
  return [...named, ...now.filter((t) => !named.includes(t))]
}
