import { db, getKV, type Idea, type IdeaItem, type Save } from './db'
import { parseEmbed, resolveShort } from './embed'
import { readSave, TRIES } from './read'

/*
  The skill library: tutorials and references you save (reels, TikToks, pins, videos),
  tagged by skill, and matched back to what you're about to do: a shoot, an edit, a poster,
  court. What each one teaches is filled in by read.ts, once it's saved.
*/

export const SKILLS: { id: string; label: string; re: RegExp }[] = [
  { id: 'resolve', label: 'Resolve & colour', re: /resolve|davinci|colou?r ?grad|\bgrad(e|ing)\b|\blut\b|\bcst\b|\bnodes?\b|fusion|fairlight|log ?footage|s-?log|d-?log|hlg/i },
  { id: 'edit', label: 'Editing', re: /\bedit(ing|or)?\b|\bcuts?\b|transition|premiere|after ?effects|pacing|[jl]-?cut|sound ?design|capcut|timeline|montage|speed ?ramp|retime/i },
  { id: 'cine', label: 'Cinematography', re: /cinematograph|lighting|\blights?\b|\blens(es)?\b|composition|framing|camera (move|movement)|gimbal|dolly|exposure|\bnd\b|shutter|depth of field|bokeh|anamorphic|\bdp\b|key ?light|practicals?|back ?light|rim ?light|golden hour|blue hour|softbox|\b\d{2,3} ?mm\b/i },
  { id: 'film', label: 'Filmmaking', re: /filmmak|director|directing|story|script|storyboard|\bscenes?\b|blocking|short film|narrative|shot ?list|coverage/i },
  { id: 'video', label: 'Videography', re: /videograph|b-?roll|run and gun|\ba7|fx3|fx30|pocket ?3|\bdji\b|drone|hyperlapse|slow ?mo|phone video|cinematic video|camera settings/i },
  { id: 'design', label: 'Photoshop & design', re: /photoshop|poster|design|typography|retouch|composit|manipulat|graphic|illustrator|figma|mock-?up|brush|cutout|texture/i },
  { id: 'photo', label: 'Photography', re: /photograph|portrait|street photo|lightroom|headshot|\bstills?\b/i },
  { id: 'ball', label: 'Basketball', re: /basketball|\bdrills?\b|ball ?handl|dribbl|shooting form|jump ?shot|lay-?up|crossover|footwork|\bhoops?\b|vertical jump|finishing|free throw|\bnba\b/i },
]
export const SKILL_LABEL = Object.fromEntries(SKILLS.map((s) => [s.id, s.label])) as Record<string, string>

export const tagSkills = (text: string) => SKILLS.filter((s) => s.re.test(text)).map((s) => s.id)

/** Title, author and still from the platform's public oEmbed, through RANGE's helper. */
export async function fetchMeta(url: string): Promise<{ title?: string; author?: string; thumb?: string; url?: string }> {
  if (!navigator.onLine) return {}
  let target = url
  const e = parseEmbed(url)
  if (e?.short) target = (await resolveShort(url)) ?? url
  if (!e || e.platform === 'instagram' || e.platform === 'image' || e.platform === 'link') return target !== url ? { url: target } : {}
  try {
    const r = await fetch(`/api/oembed?url=${encodeURIComponent(target)}`)
    if (!r.ok) return target !== url ? { url: target } : {}
    const j = await r.json() as { title?: string; author?: string; thumb?: string }
    return { ...j, ...(target !== url ? { url: target } : {}) }
  } catch { return {} }
}

/** Saves a link to the library, then reads it in the background. `skills` = ones you picked yourself, which are then left alone. */
export async function saveLink(url: string, note = '', skills?: string[]) {
  const e = parseEmbed(url)
  if (!e) return null
  const existing = await db.saves.filter((s) => s.url === e.url).first()
  if (existing) {
    if (note && !existing.note.includes(note)) await db.saves.update(existing.id!, { note: [existing.note, note].filter(Boolean).join(' · ') })
    return existing.id!
  }
  const guess = tagSkills(note)
  const id = await db.saves.add({ url: e.url, title: '', note, ...(skills?.length ? { skills, mine: ['skills'] } : { skills: guess, autoSkills: guess }), tried: [], todo: TRIES, createdAt: Date.now() })
  void readSave(id)
  return id
}

/* ───────────── matching ───────────── */

const STOP = new Set('the a an and or of to in on for with my your this that it is at by from how what why when i you we our me be are was as into out up just like video reel tips tip tutorial idea new make get using use'.split(' '))
export const words = (t: string) => new Set(t.toLowerCase().replace(/https?:\/\/\S+/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))

export interface Context { skills: string[]; text: string; why: string }
export interface Suggestion { kind: 'save' | 'ref'; id: number; url: string; title: string; note: string; tip?: string; lesson?: string; skills: string[]; why: string; ideaTitle?: string; tried: number }

/** What an idea needs right now, from its kind, stage and words. */
export function ideaContext(idea: Idea): Context {
  const text = `${idea.title} ${idea.brief}`
  const byText = tagSkills(text)
  const stage = idea.status
  const visual = idea.kind === 'VIDEO' || idea.kind === 'PHOTO'
  const skills = stage === 'edit'
    ? (idea.kind === 'POSTER' || idea.kind === 'DESIGN' ? ['design'] : ['edit', 'resolve'])
    : idea.kind === 'POSTER' || idea.kind === 'DESIGN' ? ['design']
    : visual ? (idea.kind === 'PHOTO' ? ['photo', 'cine'] : ['cine', 'video', 'film']) : []
  const why = stage === 'edit' ? 'for the edit' : stage === 'shoot' ? 'for the shoot' : 'for this idea'
  return { skills: [...new Set([...skills, ...byText])], text, why }
}

/**
 * Ranks your saves and the refs on your other boards for a context.
 * Skill match counts most, shared words next; things you haven't tried yet get a nudge.
 */
export async function suggest(ctx: Context, limit = 4, excludeIdea?: number): Promise<Suggestion[]> {
  const [saves, refs, ideas] = await Promise.all([db.saves.toArray(), db.ideaItems.where('kind').equals('REF').toArray(), db.ideas.toArray()])
  const want = words(ctx.text)
  const score = (skills: string[], text: string, tried: number) => {
    const skill = skills.filter((s) => ctx.skills.includes(s)).length
    const shared = [...words(text)].filter((w) => want.has(w)).length
    return skill * 3 + Math.min(shared, 4) * 1.5 + (tried ? 0 : 0.5)
  }
  const out: (Suggestion & { score: number })[] = []
  for (const s of saves) {
    const text = `${s.title} ${s.note} ${s.tip ?? ''} ${s.lesson ?? ''} ${(s.transcript ?? '').slice(0, 3000)}`
    // One that's on the board you're looking at counts most.
    const sc = score(s.skills, text, s.tried.length) + (excludeIdea !== undefined && s.idea === excludeIdea ? 6 : 0)
    if (sc >= 3) out.push({ kind: 'save', id: s.id!, url: s.url, title: s.title || s.note || parseEmbed(s.url)?.label || s.mediaName || 'Saved video', note: s.note, tip: s.tip, lesson: s.lesson, skills: s.skills, why: ctx.why, tried: s.tried.length, score: sc })
  }
  for (const r of refs as IdeaItem[]) {
    if (r.ideaId === excludeIdea || !r.url) continue
    const idea = ideas.find((i) => i.id === r.ideaId)
    const text = `${r.title ?? ''} ${r.text} ${idea?.title ?? ''}`
    const skills = tagSkills(text)
    const sc = score(skills, text, 0) - 0.5
    if (sc >= 3) out.push({ kind: 'ref', id: r.id!, url: r.url, title: r.title || r.text || parseEmbed(r.url)?.label || 'Reference', note: r.text, skills, why: ctx.why, ideaTitle: idea?.title, tried: 0, score: sc })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Today: what you're likely doing, from the spotlit board, the calendar, Studio jobs and court. */
export async function todayContexts(): Promise<Context[]> {
  const out: Context[] = []
  const spot = await db.ideas.filter((i) => i.spotlight && i.status !== 'done').first()
  if (spot) out.push(ideaContext(spot))
  const cal = await getKV<{ events: { title: string; start: string; allDay: boolean }[] } | null>('calendarCache', null)
  const today = new Date().toDateString()
  const events = (cal?.events ?? []).filter((e) => new Date(e.allDay ? `${e.start}T12:00:00` : e.start).toDateString() === today)
  for (const e of events) {
    const sk = tagSkills(e.title)
    if (/shoot|film|record/i.test(e.title)) sk.push('cine', 'video')
    if (/edit|grade|post/i.test(e.title)) sk.push('edit', 'resolve')
    if (sk.length) out.push({ skills: [...new Set(sk)], text: e.title, why: `for ${e.title}` })
  }
  const jobs = await db.jobs.filter((j) => j.stage >= 2 && j.stage < 4).toArray()
  for (const j of jobs.slice(0, 2)) {
    const sk = j.kind === 'POSTER' || j.kind === 'DESIGN' ? ['design'] : ['edit', 'resolve']
    out.push({ skills: sk, text: j.title, why: `for ${j.title}` })
  }
  out.push({ skills: ['ball'], text: 'basketball court drills', why: 'for court' })
  return out
}

/** One or two things to practise today, one per context, no repeats. */
export async function practiseToday(limit = 2): Promise<Suggestion[]> {
  const picked: Suggestion[] = []
  for (const ctx of await todayContexts()) {
    // The same item, or the same link saved twice. Uploaded videos have no link, so they go by id.
    const s = (await suggest(ctx, 3)).find((x) => !picked.some((p) => (p.kind === x.kind && p.id === x.id) || (!!x.url && p.url === x.url)))
    if (s) picked.push(s)
    if (picked.length >= limit) break
  }
  return picked
}

/** What changes on a save when it gets a file. A different video takes the old one's lesson with it, unless you wrote that. */
export const withFile = (s: Save | undefined, f: File): Partial<Save> => ({
  media: f, mediaName: f.name, poster: undefined, todo: 2,
  ...(s?.mediaName && { transcript: undefined, tip: undefined, ...(!s.mine?.includes('lesson') && { lesson: undefined, readAt: undefined }) }),
})

/** Keeps a video (or sound) file in the library, on this device. `readSave` does the rest. */
export async function saveFile(file: File, note = '', skills?: string[], idea?: number) {
  const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
  const guess = tagSkills(`${title} ${note}`)
  return db.saves.add({ url: '', title, note, ...(skills?.length ? { skills } : { skills: guess, autoSkills: guess }), ...(idea !== undefined && { idea }),
    mine: [...(skills?.length ? ['skills' as const] : []), ...(idea !== undefined ? ['idea' as const] : [])], tried: [], media: file, mediaName: file.name, todo: 2, createdAt: Date.now() })
}

export const markTried = async (id: number) => {
  const s = await db.saves.get(id)
  if (s) await db.saves.update(id, { tried: [...s.tried, Date.now()] })
}
