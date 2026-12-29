import { db, getKV, type Save } from './db'
import { LABEL, parseEmbed, type Embed } from './embed'
import type { Still } from './listen'
import { nameShield } from './names'
import { stepsOf } from './routine'
import { fetchMeta, SKILLS, tagSkills } from './skills'
import { identity } from './sync'

/*
  Reading what you save. A YouTube link or a video's sound goes to Gemini, a web page's address and stills from
  a video go to Claude through RANGE's own server, and Claude then fills in the title, the skill, the steps and
  the idea board it fits. Anything you've changed yourself is left alone.

  It works without either: with only Gemini it reads sound and video as it always has, and with neither it goes
  by the words in the title and your note. A read that was cut short, or saved offline, is picked up later.
*/

/** What there is to read besides the link: a video or sound file, or a recording made while the post played. */
export interface From { file?: Blob; sound?: Blob; stills?: Still[] }
export interface Read { error?: string; note?: string }

/* ───────────── what's being read now, for the cards ───────────── */

export interface ReadState { busy: boolean; text: string; error?: boolean }
const states = new Map<number, ReadState>()
const listeners = new Set<() => void>()
let version = 0
const say = (id: number, s: ReadState | null) => { if (s) states.set(id, s); else states.delete(id); version++; listeners.forEach((f) => f()) }
export const subscribeReads = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const readsVersion = () => version
export const readState = (id: number) => states.get(id)

/** Two at a time, so pasting ten links doesn't run into Gemini's limit per minute. */
let running = 0
const queue: (() => void)[] = []
const turn = () => new Promise<void>((ok) => { if (running < 2) { running++; ok() } else queue.push(() => { running++; ok() }) })
const over = () => { running--; queue.shift()?.() }

/* ───────────── reading ───────────── */

/** Links saved while offline, or cut short by closing RANGE, get this many tries. */
export const TRIES = 3
const LATER = ['OFFLINE', 'NO_REPLY', 'BUSY', 'LEDGER']
/** RANGE's server isn't there to ask, which is fine: Gemini and the words in the title do what they can. */
const NO_CLAUDE = ['SIGN_IN', 'NOT_SET_UP', 'NOT_OWNER']
const codeOf = (e: unknown) => e instanceof TypeError ? 'OFFLINE' : e instanceof Error ? e.message : ''

/** Reads a save and fills it in. Runs in the background after a link is saved; `Read it` and uploads call it too. */
export async function readSave(id: number, from: From = {}): Promise<Read> {
  if (states.get(id)?.busy) return { error: 'RANGE is already reading that one.' }
  const media = !!(from.file || from.sound || from.stills)
  say(id, { busy: true, text: media ? 'Reading the sound and the picture…' : 'Reading it…' })
  await turn()
  try {
    if (!navigator.onLine) {
      // A recording only lives in memory, so it can't wait. Links and files can.
      if (from.sound || from.stills) throw new Error('OFFLINE')
      const note = 'RANGE reads it when you’re back online.'
      await db.saves.update(id, { todo: TRIES }); say(id, { busy: false, text: note })
      return { note }
    }
    const r = await read(id, from)
    const text = r.error ?? [r.filled.length ? `Filled in the ${listed(r.filled)}.` : '', r.note].filter(Boolean).join(' ')
    say(id, text ? { busy: false, text, error: !!r.error } : null)
    return { error: r.error, note: r.error ? undefined : text }
  } catch (e) {
    const { aiErrorText } = await import('./ai')
    const error = aiErrorText(e)
    say(id, { busy: false, text: error, error: true })
    return { error }
  } finally { over() }
}
const listed = (l: string[]) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`

/** Picks up reads that were waiting for a connection, or stopped when RANGE closed. */
export async function resumeReads() {
  if (!navigator.onLine) return
  // A video that's on the other device is read there.
  const waiting = await db.saves.filter((s) => (s.todo ?? 0) > 0 && !(s.mediaName && !s.media)).toArray()
  for (const s of waiting) if (!states.get(s.id!)?.busy) void readSave(s.id!, s.media ? { file: s.media } : {})
}

async function read(id: number, from: From): Promise<Read & { filled: string[] }> {
  let s = await db.saves.get(id)
  if (!s) return { error: 'That save is gone.', filled: [] }
  // Counted before it starts, so a file that brings RANGE down isn't tried for ever.
  if (s.todo) await db.saves.update(id, { todo: s.todo - 1 })
  const ai = await import('./ai')
  const [claude, gemini] = await Promise.all([identity().then(Boolean).catch(() => false), getKV('geminiKey', '').then(Boolean)])
  // `basis` = what the read rests on; it goes again if that couldn't be read.
  const basis: string[] = [], notes: string[] = []
  let again = false

  if (s.url && !s.caption) {
    const m = await fetchMeta(s.url), url = m.url && (parseEmbed(m.url)?.url ?? m.url)
    const found: Partial<Save> = { ...(m.title && { caption: m.title, ...(!s.title && { title: m.title }) }), ...(m.author && { author: m.author }), ...(m.thumb && { thumb: m.thumb }), ...(url && { url }) }
    if (Object.keys(found).length) { await db.saves.update(id, found); s = { ...s, ...found } }
  }
  const e = parseEmbed(s.url)

  // Sound and stills out of a file.
  let sound = from.sound, stills = from.stills ?? [], poster: string | undefined, cut: number | undefined
  if (from.file) {
    const { extractAudio, grabFrames, MAX_DECODE_SEC, MAX_AUDIO_SEC } = await import('./listen')
    const a = await extractAudio(from.file)
    if (!a.ok && a.why === 'long') { await db.saves.update(id, { todo: undefined }); return { filled: [], error: `That file runs ${Math.round((a.seconds ?? 0) / 60)} minutes. RANGE reads files up to ${MAX_DECODE_SEC / 60} minutes on the phone, so trim it to the part you want in your gallery, then upload it again.` } }
    if (from.file.type.startsWith('video') || !a.ok) { const f = await grabFrames(from.file); stills = f.frames; poster = f.poster }
    if (!a.ok && !stills.length) { await db.saves.update(id, { todo: undefined }); return { filled: [], error: 'Couldn’t read that file. Try an MP4 or MOV straight from your phone’s gallery.' } }
    if (a.ok) { sound = a.wav; if (a.truncated) { cut = MAX_AUDIO_SEC; basis.push(`It’s a long one, so the transcript covers the first ${MAX_AUDIO_SEC / 60} minutes.`) } }
    else basis.push('There was no sound in it, so this comes from the picture.')
  } else if (from.stills && !sound) basis.push('No sound came through, so this comes from the picture.')
  if (!from.file && stills.length && !s.thumb) poster = `data:image/jpeg;base64,${stills[Math.min(1, stills.length - 1)].data}`
  const media = !!sound || !!stills.length

  // What Gemini can hear or watch.
  let transcript: string | undefined, watched: Awaited<ReturnType<typeof ai.learnFromYoutube>> | undefined
  const video = !media && e?.platform === 'youtube' ? e.src?.split('/').at(-1) : undefined
  if (video && !gemini) notes.push('Add your free Gemini key in Settings and RANGE can watch YouTube videos too.')
  else if (video) {
    try { watched = await ai.learnFromYoutube(video, s.caption ?? s.title, s.note); if (!watched) notes.push('Gemini couldn’t open the video. It may be private, unlisted or too long.') }
    catch (err) { again = ['LIMIT', 'OFFLINE'].includes(codeOf(err)); notes.push(codeOf(err) === 'LIMIT' ? 'Gemini’s free limit for today is used up, so RANGE watches it next time.' : ai.aiErrorText(err)) }
  }
  if (claude && sound) {
    if (!gemini) notes.push('Add your free Gemini key in Settings and RANGE can use the sound too.')
    else try { transcript = await ai.transcribeVideo(sound) } catch (err) { notes.push(`The sound couldn’t be read. ${ai.aiErrorText(err)}`) }
  }

  // Claude puts it together.
  const page = !media && e?.platform === 'link' ? cleanLink(s.url) : ''
  let filed: Filed | undefined
  if (claude && (s.caption || s.note || media || watched || page)) {
    try {
      filed = await file(s, e, { page, stills, transcript, watched: watched?.lesson })
      if (filed.opened === false) notes.push(s.note ? 'The page wouldn’t open for RANGE, so this comes from your note.' : 'The page wouldn’t open for RANGE. Add a note on what it teaches.')
    } catch (err) {
      const code = codeOf(err)
      if (LATER.includes(code) && !media) again = true
      if (!NO_CLAUDE.includes(code)) { const { assistantError } = await import('./assistant'); notes.push(code === 'LIMIT' ? 'Claude is paused for the month, so this is a simpler read.' : assistantError(err)) }
    }
  }
  // Without Claude, Gemini reads the sound and the stills by itself.
  let quick: { skills: string[]; tip: string } | undefined
  if (!filed && media) {
    try { watched = await ai.learnFromMedia({ audio: sound, frames: stills, title: s.caption ?? s.title, note: s.note, truncatedAt: cut }); if (sound) transcript = watched.transcript }
    catch (err) {
      // With a caption or a note there's still something to go by. A file that's kept is read again later.
      if (!s.caption && !s.note) throw err
      if (from.file && ['LIMIT', 'OFFLINE'].includes(codeOf(err))) again = true
      basis.length = 0
      notes.push(`The video couldn’t be read, so this goes by the words with it. ${ai.aiErrorText(err)}`)
    }
  } else if (!filed && !watched && gemini && (s.caption || s.title || s.note)) quick = await ai.classifySave(s.caption ?? s.title, s.note, s.url).catch(() => undefined)

  // Read again: you may have changed it, or removed it, in the meantime.
  const now = await db.saves.get(id)
  if (!now) return { error: 'That save is gone.', filled: [] }
  const mine = new Set(now.mine), patch: Partial<Save> = { todo: again && now.todo ? now.todo : undefined }, filled: string[] = []
  const title = filed?.title || now.caption
  if (title && !mine.has('title') && title !== now.title) patch.title = title
  if (filed?.title && patch.title) filled.push('title')
  const lesson = (filed && (filed.steps.length > 1 ? filed.steps.map((t, i) => `${i + 1}. ${t}`).join('\n') : filed.steps[0] || filed.gist)) || watched?.lesson || ''
  const picked = filed?.skills.length ? filed.skills : watched?.skills.length ? watched.skills : quick?.skills.length ? quick.skills : tagSkills(`${now.caption ?? now.title} ${now.note} ${lesson}`)
  // A read that worked and found no skill takes back the ones RANGE put there before.
  if ((picked.length || ((filed || watched) && now.autoSkills?.length)) && !mine.has('skills')) {
    // Skills RANGE put there before give way to these; the ones you picked stay.
    const yours = now.skills.filter((k) => !now.autoSkills?.includes(k)), auto = picked.filter((k) => !yours.includes(k))
    patch.skills = [...yours, ...auto]; patch.autoSkills = auto
    if (auto.length) filled.push('skill')
  }
  if (lesson && !mine.has('lesson') && !(stepsOf(now).length && !stepsOf({ lesson }).length)) {
    patch.lesson = lesson
    if (!stepsOf(now).length) patch.readAt = Date.now()
    filled.push(stepsOf({ lesson }).length ? 'steps' : 'lesson')
  }
  const tip = filed?.tip || watched?.tip || quick?.tip
  if (tip) patch.tip = tip
  if (filed?.idea !== undefined && !mine.has('idea') && filed.idea !== now.idea) { patch.idea = filed.idea; filled.push('idea board') }
  if (transcript !== undefined) patch.transcript = transcript
  if (poster) patch.poster = poster
  await db.saves.update(id, patch)
  return { note: [...basis, ...notes].join(' ') || undefined, filled }
}

/** Without the tracking a share button adds: Claude only opens short addresses, and the page is the same. */
export function cleanLink(raw: string) {
  const u = new URL(raw)
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|mc_|fbclid|gclid|igsh|si$|ref$|ref_|share)/i.test(k)) u.searchParams.delete(k)
  u.hash = ''
  return u.toString().length <= 250 ? u.toString() : ''
}

/* ───────────── asking Claude ───────────── */

interface Filed { title: string; steps: string[]; gist: string; tip: string; skills: string[]; idea?: number; opened?: boolean }

const kindOf = (s: Save, e: Embed | null) => e ? e.platform === 'link' ? `Web page on ${e.label}` : e.label : s.mediaName ? 'A video or sound file they uploaded' : 'A save'

async function file(s: Save, e: Embed | null, o: { page: string; stills: Still[]; transcript?: string; watched?: string }): Promise<Filed> {
  const [{ call }, names, open] = await Promise.all([import('./assistant'), nameShield(), db.ideas.filter((i) => i.status !== 'done').toArray()])
  const boards = open.sort((a, b) => b.createdAt - a.createdAt).slice(0, 20)
  const about = names.hide([
    `What it is: ${kindOf(s, e)}`,
    s.caption ? `Title on ${e ? LABEL[e.platform] === 'LINK' ? 'the site' : e.label : 'the file'}: ${s.caption}` : s.title && !s.mine?.includes('title') ? `Called: ${s.title}` : s.title && `They call it: ${s.title}`,
    `Their note: ${s.note || '(none)'}`,
    o.transcript !== undefined && `What’s said in it: ${o.transcript || '(nobody speaks)'}`,
    o.watched && `What the video teaches, from watching it: ${o.watched}`,
    `Their open idea boards: ${boards.map((b, i) => `i${i + 1} ${b.title} (${b.kind.toLowerCase()})${b.brief ? `: ${b.brief.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`).join('; ') || 'none'}`,
  ].filter(Boolean).join('\n\n')).slice(0, 59_000)
  // Vercel turns away anything over 4.5 MB: a video with very detailed stills sends every other one.
  let stills = o.stills
  while (stills.reduce((a, x) => a + x.data.length + 40, about.length) > 4_000_000) stills = stills.filter((_, i) => i % 2 === 0)
  const j = await call({ method: 'POST', body: JSON.stringify({ save: { about, page: o.page, skills: SKILLS.map(({ id, label }) => ({ id, label })), stills } }) })
  const text = (v: unknown, max: number) => typeof v === 'string' ? names.show(v).replace(/\s+/g, ' ').trim().slice(0, max) : ''
  const known = new Set(SKILLS.map((k) => k.id)), ref = typeof j.board === 'string' && /^i\d+$/.test(j.board) ? boards[Number(j.board.slice(1)) - 1] : undefined
  return {
    title: text(j.title, 90), gist: text(j.gist, 500), tip: text(j.tip, 120),
    steps: (Array.isArray(j.steps) ? j.steps : []).map((t) => text(t, 300).replace(/^\d+[.)]\s*/, '')).filter(Boolean).slice(0, 8),
    skills: (Array.isArray(j.skills) ? j.skills : []).filter((k): k is string => typeof k === 'string' && known.has(k)).slice(0, 3),
    idea: ref?.id, opened: typeof j.opened === 'boolean' ? j.opened : undefined,
  }
}
