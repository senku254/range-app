import { db, type CaptureType, type TrainKind } from './db'
import { findLinks, parseEmbed } from './embed'
import { createIdea, deleteIdea, ideaFromText } from './ideas'
import { addDays, kes, ymd } from './lib'
import { daysBetween, parseYmd } from './life'
import { forgetPayee, getPayeeCats, guessCategory, parseQuick, rememberPayee, type Category } from './money'
import { saveLink } from './skills'

/*
  Capture reads what you typed or said and works out what it is. One clear thing saves straight away;
  several things, or one RANGE isn't sure about, go to the check screen first. No AI involved, so it works offline.
*/

export type EntryType = 'TASK' | 'MONEY' | 'INCOME' | 'TRAINING' | 'IDEA' | 'SAVE' | 'NOTE'
export interface Entry {
  id: number; type: EntryType; text: string; raw: string; sure: boolean
  date: string; amount: number; minutes: number; train: TrainKind; spotlight: boolean
}
export const ENTRY_LABEL: Record<EntryType, string> = { TASK: 'Task', MONEY: 'Spend', INCOME: 'Money in', TRAINING: 'Training', IDEA: 'Idea', SAVE: 'Skill library', NOTE: 'Inbox' }
export const TRAIN_LABEL: Record<TrainKind, string> = { GYM: 'Gym', RUN: 'Run', SKILLS: 'Ball skills', GAME: 'Pickup game', MOBILITY: 'Mobility', OTHER: 'Training' }

const VERB = /^(?:please\s+)?(call|email|send|buy|book|register|finish|fix|pay|pick up|collect|drop|message|text|whatsapp|reply|order|clean|wash|confirm|ask|check|schedule|submit|renew|apply|update|post|export|upload|write|get|go|meet|return|follow up|prep|prepare|edit|deliver|invoice|print|charge|pack|clear|take|bring|draft|design|review|read|sign|set up|sort|visit|plan)\b/i
const NEED = /\b(remind me|need to|have to|must|to-?do|don['’]?t forget|remember to)\b/i
const IDEA_STRONG = /\bideas?\b|\bwhat if\b|\bconcept\b|mood ?board/i
const IDEA_SOFT = /\b(poster|reel|postcard|shot|lens|dolly|b-?roll|grunge|cutout|film|shoot|visual|brand|grade)\b/i
const INCOME = /\b(received|got paid|paid me|payout|earned|sent me|deposit from|client paid)\b/i
const MONEY = /\b(kes|ksh|bob|spent|paid|bought|m-?pesa|fuliza|lunch|supper|dinner|breakfast|fare|uber|boda|matatu|airtime|bundles?|snacks?|tokens?)\b/i
const TRAIN = /\b(gym|workout|worked out|leg day|cardio|ran|run|running|jog(?:ged|ging)?|mobility|stretch(?:ed|ing)?|pickup game|ball skills|drills?|training|trained)\b/i
const LEARN = /tutorial|tips?\b|how to|drill|resolve|photoshop|lightroom|premiere|settings|lesson|trick/i

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** "tomorrow", "on Friday", "in 3 days", "12 Jan". Returns the day and the text without it. */
export function readDate(text: string, today = ymd()): { date?: string; rest: string } {
  const t0 = parseYmd(today)
  const cut = (m: RegExpMatchArray, date: Date) => ({
    date: ymd(date),
    rest: `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').replace(/[\s,]+$/, '').trim(),
  })
  let m = text.match(/\b(?:by |for )?(today|tonight|tomorrow|tmrw|kesho|yesterday)\b/i)
  if (m) { const w = m[1].toLowerCase(); return cut(m, addDays(t0, w === 'yesterday' ? -1 : /^to(day|night)$/.test(w) ? 0 : 1)) }
  m = text.match(/\b(?:by |for )?next week\b/i)
  if (m) return cut(m, addDays(t0, 8 - (t0.getDay() || 7)))
  m = text.match(/\bin (\d{1,2}) days?\b/i)
  if (m) return cut(m, addDays(t0, Number(m[1])))
  m = text.match(new RegExp(`\\b(?:(?:on|by|this|next|for) )?(${WEEKDAYS.join('|')})\\b`, 'i'))
  if (m) return cut(m, addDays(t0, ((WEEKDAYS.indexOf(m[1].toLowerCase()) - t0.getDay() + 7) % 7) || 7))
  const mon = `(${MONTHS.join('|')})[a-z]*`
  m = text.match(new RegExp(`\\b(?:(?:on|by|for) )?(\\d{1,2})(?:st|nd|rd|th)? ${mon}\\b`, 'i'))
  const n = m ? undefined : text.match(new RegExp(`\\b(?:(?:on|by|for) )?${mon} (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'))
  const hit = m ?? n
  if (hit) {
    const day = Number(m ? hit[1] : hit[2]), month = MONTHS.indexOf((m ? hit[2] : hit[1]).slice(0, 3).toLowerCase())
    const d = new Date(t0.getFullYear(), month, day)
    if (day >= 1 && day <= 31 && d.getMonth() === month) return cut(hit, d < t0 ? new Date(t0.getFullYear() + 1, month, day) : d)
  }
  return { rest: text.trim() }
}

const DURATION = /\b(?:for )?(?:(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)|(half an hour)|(an hour))\b/i
/** "45 minutes", "1.5 hrs", "an hour". */
export function readMinutes(text: string) {
  const m = text.match(DURATION)
  if (!m) return 0
  if (m[3]) return 30
  if (m[4]) return 60
  return Math.min(600, Math.round(Number(m[1]) * (m[2].toLowerCase().startsWith('h') ? 60 : 1)))
}
const trainKind = (t: string): TrainKind => /\b(ran|run|running|jog)/i.test(t) ? 'RUN' : /mobility|stretch/i.test(t) ? 'MOBILITY' : /pickup game/i.test(t) ? 'GAME' : /drill|ball skills/i.test(t) ? 'SKILLS' : /gym|workout|worked out|leg day|cardio/i.test(t) ? 'GYM' : 'OTHER'

const cap = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s
let nextId = 1

/** What one piece of text is, and whether RANGE would bet on it. */
export function readEntry(raw: string, today = ymd()): Entry {
  const text = raw.trim().replace(/^[-*•]\s*/, '')
  const { date, rest } = readDate(text, today)
  const minutes = readMinutes(text)
  const quick = parseQuick(rest)
  const links = findLinks(text)
  const entry = (type: EntryType, sure: boolean, o: Partial<Entry> = {}): Entry => ({
    id: nextId++, type, text, raw: text, sure, date: date ?? today, amount: quick?.amount ?? 0, minutes: minutes || 45, train: trainKind(text), spotlight: false, ...o,
  })
  if (links.length) return LEARN.test(text) ? entry('SAVE', true) : entry('IDEA', IDEA_STRONG.test(text))
  if (INCOME.test(text) && quick) return entry('INCOME', true, { text: quick.note.replace(/^(?:i )?(?:received|got|me|earned|payout)\b\s*/i, '').replace(/^from\s+/i, '') })
  if (IDEA_STRONG.test(text)) return entry('IDEA', true)

  const verb = VERB.test(text) || NEED.test(text)
  const future = !!date && date > today
  // A real amount, not a time, a count or a frame rate: money words, or 20 and up beside something RANGE knows you buy.
  const spend = !!quick && !future && (MONEY.test(rest) && (!minutes || quick.amount >= 50) || quick.amount >= 20 && !minutes && guessCategory(quick.note) !== 'Other')
  const trained = TRAIN.test(text) && !!minutes && !future
  const task = () => entry('TASK', true, { text: cap(rest.replace(/^(?:please\s+)?(?:remind me to|i need to|need to|i have to|have to|remember to|don['’]?t forget to|to-?do:?)\s+/i, '')) || text })
  const found: Entry[] = []
  if (trained) found.push(entry('TRAINING', true, { text: rest }))
  if (spend) found.push(entry('MONEY', true, { text: cap(quick!.note) }))
  if (verb) found.push(task())
  if (found.length === 1) return found[0]
  if (found.length > 1) return { ...(verb ? found[found.length - 1] : found[0]), sure: false }
  if (IDEA_SOFT.test(text)) return entry('IDEA', !date)
  if (date) return task()
  if (/^[\d,. ]+$/.test(text) && quick) return entry('MONEY', false, { text: '' })
  if (TRAIN.test(text)) return entry('TRAINING', false)
  return entry('NOTE', false)
}

/** Can this piece be an entry by itself? Bare words ("and bread") belong to the piece before them. */
const stands = (t: string, today: string) => {
  const e = readEntry(t, today)
  return e.sure && (e.type !== 'IDEA' || IDEA_STRONG.test(t)) && !(e.type === 'TASK' && !VERB.test(t.trim()) && !NEED.test(t))
}

/** Splits "450 lunch, gym 45 minutes, call the gear owner tomorrow" into three, and leaves "call Mum, Dad and Sam" whole. */
export function readCapture(text: string, today = ymd()): Entry[] {
  const all = text.trim()
  if (!all) return []
  if (IDEA_STRONG.test(all.split('\n')[0])) return [readEntry(all, today)]
  if (findLinks(all).length) {
    // Words around a link are a note about it, unless a line is clearly something else.
    const lines = all.split(/\n+/), own = lines.filter((l) => !findLinks(l).length && stands(l, today))
    const about = lines.filter((l) => !own.includes(l)).join('\n')
    return [about, ...own].map((t) => readEntry(t, today))
  }
  const bits = all.split(/(\n+|;\s*|,\s+(?:and |then )?|\s+(?:and then|then|and|also|plus)\s+|\.\s+(?=\S))/i)
  const out = [bits[0]]
  for (let i = 1; i < bits.length; i += 2) {
    const next = bits[i + 1] ?? ''
    if (!next.trim()) continue
    if (stands(next, today) && stands(out[out.length - 1], today)) out.push(next)
    else out[out.length - 1] += bits[i] + next
  }
  return out.map((t) => readEntry(t, today))
}

/** "today", "tomorrow", "yesterday", "Tuesday", "12 Mar". */
export function dayWord(date: string, today = ymd()) {
  const n = daysBetween(today, date)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return parseYmd(date).toLocaleDateString('en-GB', n > 0 && n < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' })
}

/** The same words read as another type, for when RANGE guessed wrong. */
export function retype(e: Entry, type: EntryType, today = ymd()): Entry {
  const quick = parseQuick(e.raw)
  const { rest } = readDate(e.raw, today)
  const text = type === 'MONEY' || type === 'INCOME' ? cap(readDate(quick?.note ?? e.raw, today).rest) : type === 'TASK' ? cap(rest) || e.raw : e.raw
  return { ...e, type, text, amount: quick?.amount ?? e.amount, sure: true }
}

/** Where an entry goes, in words, for the check screen and the "Saved" note. */
export function entryNote(e: Entry, today = ymd(), cats: Record<string, Category> = {}) {
  const when = dayWord(e.date, today)
  switch (e.type) {
    case 'TASK': return `Task for ${when}`
    case 'MONEY': return `Spend, ${guessCategory(e.text, cats).toLowerCase()}, ${when}`
    case 'INCOME': return 'Money in. You pick where it goes next'
    case 'TRAINING': return `Training, ${when}`
    case 'IDEA': return e.spotlight ? 'New board, spotlit on Today' : 'Ideas, to turn into a board'
    case 'SAVE': return 'Skill library'
    case 'NOTE': return 'Inbox, to sort later'
  }
}
export const entryTitle = (e: Entry) => e.type === 'MONEY' ? `${e.text || 'Spend'}, KES ${kes(e.amount)}` : e.type === 'INCOME' ? `KES ${kes(e.amount)} in${e.text ? `, ${e.text}` : ''}` : e.type === 'TRAINING' ? `${TRAIN_LABEL[e.train]}, ${e.minutes} minutes` : e.text

const CAPTURE_TYPE: Record<EntryType, CaptureType> = { TASK: 'TASK', MONEY: 'MONEY', INCOME: 'MONEY', TRAINING: 'NOTE', IDEA: 'IDEA', SAVE: 'NOTE', NOTE: 'NOTE' }

export interface Saved { undo: () => Promise<void>; captureIds: number[] }

/**
 * Saves entries and keeps the words you captured in the history. Money in isn't saved here: it needs a source,
 * so the caller opens the money sheet for it. Returns an undo for everything that was saved.
 */
export async function saveEntries(entries: Entry[], voice?: { audio: Blob; secs: number }): Promise<Saved> {
  const undo: (() => Promise<unknown>)[] = []
  const captureIds: number[] = []
  const keep = async (e: Entry, filedTo?: string) => {
    const audio = voice && !captureIds.length ? { audio: voice.audio, durationSec: voice.secs } : {}
    const id = await db.captures.add({ text: e.type === 'TASK' || e.type === 'IDEA' || e.type === 'NOTE' || e.type === 'SAVE' ? e.text : entryTitle(e), type: CAPTURE_TYPE[e.type], ...audio, createdAt: Date.now(), filed: !!filedTo, filedTo })
    captureIds.push(id)
    undo.push(() => db.captures.delete(id))
    return id
  }
  const undoAll = async () => { for (const u of undo.splice(0).reverse()) await u() }
  const one = async (e: Entry) => {
    if (e.type === 'TASK') {
      await keep(e, 'Tasks')
      const id = await db.tasks.add({ title: e.text, tag: 'TASK', date: e.date, done: false, createdAt: Date.now() })
      undo.push(() => db.tasks.delete(id))
    } else if (e.type === 'MONEY') {
      await keep(e, 'Money')
      const cats = await getPayeeCats(), category = guessCategory(e.text, cats)
      const id = await db.money.add({ kind: 'spent', amount: e.amount, note: e.text, payee: e.text || undefined, category, date: e.date > ymd() ? ymd() : e.date, createdAt: Date.now() })
      undo.push(() => db.money.delete(id))
      await rememberPayee(e.text, category)
      undo.push(() => forgetPayee(e.text, category, cats))
    } else if (e.type === 'TRAINING') {
      await keep(e, 'Training')
      const id = await db.training.add({ date: e.date > ymd() ? ymd() : e.date, kind: e.train, minutes: e.minutes, effort: 3, note: '', createdAt: Date.now() })
      undo.push(() => db.training.delete(id))
    } else if (e.type === 'IDEA') {
      const captureId = await keep(e)
      if (e.spotlight) {
        const id = await createIdea({ ...ideaFromText(e.text || 'Voice idea'), spotlight: true, captureId })
        // Undone before the capture itself, which deleteIdea hands back to the inbox.
        undo.push(() => deleteIdea(id))
      }
    } else if (e.type === 'SAVE') {
      await keep(e, 'Skill library')
      const links = findLinks(e.text), note = links.reduce((t, l) => t.replace(l, ''), e.text).trim()
      for (const l of links) {
        const url = parseEmbed(l)?.url, before = await db.saves.filter((s) => s.url === url).first()
        const id = await saveLink(l, note)
        if (!id) continue
        const added = (await db.saves.get(id))?.note
        undo.push(async () => {
          if (!before) return db.saves.delete(id)
          // Left alone if you've edited the note since.
          if ((await db.saves.get(id))?.note === added) await db.saves.update(id, { note: before.note })
        })
      }
    } else if (e.type === 'NOTE') await keep(e)
  }
  // All or nothing: if one can't be saved, the ones before it are taken back so you can try again.
  try { for (const e of entries) await one(e) } catch (err) { await undoAll().catch(() => {}); throw err }
  return { captureIds, undo: undoAll }
}
