import { clashes } from './clash'
import { db, getKitOn, getKV, PHASES, type BoardItem, type Goal, type Idea, type Job, type Save } from './db'
import { addDays, ymd, kes } from './lib'
import { eventDay, type CalCache, type FeedCache } from './online'
import { bodyLifeSnapshot, lifeDue } from './life'
import { getFuliza, moneySnapshot, orderRefs } from './money'
import { nameShield } from './names'
import { planLine } from './day'
import { bodyPatterns } from './patterns'
import { drills, routineLines } from './routine'
import { ideaContext, SKILLS, suggest } from './skills'
import type { Still } from './listen'

const STAGE = ['brief', 'refs', 'draft', 'revisions', 'delivered']
const one = (t: string) => t.replace(/\s+/g, ' ').trim()

/** The records a suggestion can point at. In what's sent they're called w1, g1, i1, j1 and s1, counting from the first of each list. */
export interface Refs { goals: Goal[]; wishes: BoardItem[]; ideas: Idea[]; jobs: Job[]; saves: Save[] }

/** Everything Ask RANGE can see, and what its refs stand for. It goes to Claude through RANGE's own server, never to Gemini. */
export async function snapshot(boardId?: number) {
  const today = ymd()
  const [tasks, gates, vt, moneyFacts, money, allJobs, captures, court, lock, focus] = await Promise.all([
    db.tasks.toArray(),
    db.gates.orderBy('order').toArray(),
    db.ventureTasks.orderBy('order').toArray(),
    moneySnapshot(),
    db.money.orderBy('date').reverse().limit(40).toArray(),
    db.jobs.toArray(),
    db.captures.orderBy('createdAt').reverse().limit(15).toArray(),
    db.court.orderBy('date').reverse().limit(14).toArray(),
    getKV('monthlyLock', ''),
    getKV<{ title: string }>('focus', { title: '' }),
  ])
  const kitOn = await getKitOn()
  const [cal, feed] = await Promise.all([getKV<CalCache | null>('calendarCache', null), getKV<FeedCache | null>('feedCache', null)])
  const [bodyLife, patterns, clash, order, board, ball, routine] = await Promise.all([bodyLifeSnapshot(), bodyPatterns(today), clashes(today), orderRefs(), boardId ? db.ideas.get(boardId) : undefined, drills(), routineLines(today)])
  const [shots, ideas, recent, items, near] = await Promise.all([
    db.ideaItems.where('kind').equals('SHOT').toArray(),
    db.ideas.filter((i) => i.status !== 'done' || i.id === boardId).toArray(),
    db.saves.orderBy('createdAt').reverse().limit(60).toArray(),
    board ? db.ideaItems.where('ideaId').equals(board.id!).sortBy('order') : [],
    board ? suggest(ideaContext(board), 6, board.id) : [],
  ])
  // Saves that fit the open board, and drills with steps, go along even when they're older than the last sixty.
  const also = [...near.filter((n) => n.kind === 'save').map((n) => n.id), ...ball.slice(0, 40).map((s) => s.id!)]
  const older = await db.saves.bulkGet([...new Set(also)].filter((id) => !recent.some((s) => s.id === id)))
  const saves = [...recent, ...older.filter((s): s is Save => !!s)]
  const jobs = allJobs.filter((j) => j.stage < 4).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
  // Each job and board leads with the next thing to do on it, the way Money leads with the next thing to buy.
  const nextStep = (id: number) => { const of = tasks.filter((t) => t.jobId === id), t = of.filter((x) => !x.done).sort((a, b) => a.date.localeCompare(b.date) || a.id! - b.id!)[0]; return t ? `, next step: ${t.title} on ${t.date}` : of.length ? ', every step done' : ', not broken into steps' }
  const nextShot = (id: number) => { const of = shots.filter((x) => x.ideaId === id), x = of.filter((y) => !y.done).sort((a, b) => a.order - b.order)[0]; return x ? `, next shot: ${x.text}` : of.length ? ', every shot got' : ', no shots yet' }
  const soon = ymd(addDays(new Date(), 21))
  const refs: Refs = { ...order, ideas, jobs, saves }
  const records = {
    ...bodyLife,
    today,
    monthlyLock: lock,
    oneFocus: focus.title,
    openTasks: tasks.filter((t) => !t.done).map((t) => ({ title: t.title, tag: t.tag, date: t.date, ...(t.jobId && { stepOf: allJobs.find((j) => j.id === t.jobId)?.title }) })),
    ...(kitOn && { rangeKit: {
      phase: PHASES[0],
      gates: gates.map((g) => `${g.label}: ${g.value}/${g.target}`),
      next90Days: vt.map((t) => `${t.done ? '[x]' : '[ ]'} ${t.title}`),
    } }),
    money: moneyFacts,
    recentMoney: money.map((m) => `${m.date} ${m.kind === 'saved' ? (m.amount < 0 ? 'out of a goal' : 'into a goal') : m.kind} KES ${kes(Math.abs(m.amount))}${m.category ? ` [${m.category}${m.big ? ', big one-off' : ''}]` : ''}${m.source ? ` [${m.source}]` : ''} ${m.note}`),
    jobs: jobs.map((j, i) => `j${i + 1} ${j.title} (${j.client}, ${j.kind.toLowerCase()}) stage ${STAGE[j.stage]}, due ${j.due || 'none'}${nextStep(j.id!)}${j.notes ? `. Notes: ${one(j.notes).slice(0, 300)}` : ''}`),
    deliveredJobs: allJobs.filter((j) => j.stage >= 4).slice(-10).map((j) => j.title),
    deadlineClashes: clash.map((c) => `${c.title}: ${c.text}`),
    recentCaptures: captures.map((c) => `${c.type}: ${c.text || '(voice note)'}${c.filed ? '' : ' [unsorted]'}`),
    courtLast14Days: court.map((c) => `${c.date} ${c.status}`),
    calendarNext3Weeks: cal ? cal.events.filter((e) => eventDay(e) <= soon).slice(0, 80).map((e) => `${e.allDay ? e.start : new Date(e.start).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${e.allDay ? ' (all day)' : ''} ${e.title}${e.location ? ` @ ${e.location}` : ''}`) : 'calendar not connected',
    bodyPatterns: patterns,
    ideaBoards: ideas.map((i, n) => `i${n + 1} ${i.spotlight ? '[SPOTLIGHT] ' : ''}${i.title} (${i.kind.toLowerCase()}, ${i.status}${i.due ? `, for ${i.due}` : ''}${nextShot(i.id!)})${i.brief ? `: ${i.brief.slice(0, 160)}` : ''}`),
    ...(board && { openBoard: {
      ref: `i${ideas.findIndex((i) => i.id === board.id) + 1}`, title: board.title, kind: board.kind.toLowerCase(), stage: board.status, forDate: board.due || 'none', brief: board.brief.slice(0, 3000) || '(empty)',
      shots: items.filter((x) => x.kind === 'SHOT').map((x) => `${x.size ?? 'MED'} ${x.text}${x.done ? ' (got it)' : ''}`),
      moodboard: [...items.filter((x) => x.kind === 'REF').map((x) => [x.title, x.text].filter(Boolean).join(': ') || x.url || ''), ...saves.filter((s) => s.idea === board.id).map((s) => `${s.title || s.note} (from the library)`)].slice(0, 30),
      savesThatMayHelp: near.filter((n) => n.kind === 'save').map((n) => `s${saves.findIndex((s) => s.id === n.id) + 1}`),
    } }),
    skillLibrary: saves.map((s, i) => `s${i + 1} ${s.title || s.note} [${s.skills.join(', ')}]${s.tip ? ` tip: ${s.tip}` : ''}${s.note && s.title ? ` note: ${s.note}` : ''}${s.lesson ? ` lesson: ${one(s.lesson).slice(0, 400)}` : ''}${s.tried.length ? ` (tried ${s.tried.length}x)` : ''}${s.lesson ? '' : ' (not read)'}`),
    drillsWithSteps: ball.slice(0, 40).map((b) => `s${saves.findIndex((s) => s.id === b.id) + 1} ${b.title || b.note}`),
    routine: routine.length ? routine : 'none yet',
    interestHeadlines: (feed?.items ?? []).slice(0, 10).map((i) => `[${i.topic}] ${i.title}`),
  }
  return { records, refs }
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } } | { fileData: { fileUri: string }; videoMetadata?: { startOffset: string; endOffset: string } }

async function gemini(parts: Part[], system?: string): Promise<string> {
  const key = await getKV<string>('geminiKey', '')
  if (!key) throw new Error('NO_KEY')
  if (!navigator.onLine) throw new Error('OFFLINE')
  const model = await getKV<string>('model', 'gemini-flash-latest')
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: [{ role: 'user', parts }],
    }),
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(res.status === 400 || res.status === 403 ? 'BAD_KEY' : res.status === 429 ? 'LIMIT' : `HTTP_${res.status}: ${t.slice(0, 120)}`)
  }
  const j = await res.json()
  return (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim()
}

/** Checks the Gemini key without sending any of your records. */
export async function testGemini() { await gemini([{ text: 'Reply with the single word: ready' }]) }

/** For prompts built from saved ideas and links: the same name swap as Ask RANGE. Sound and stills go as they are. */
async function askWithoutNames(text: string, system?: string, more: Part[] = []) {
  const names = await nameShield(), sent = names.hide(text)
  const out = await gemini([{ text: sent }, ...more], system)
  // Only when something was swapped, so a "person 1" in someone's own words stays as it is.
  return sent === text ? out : names.show(out)
}

const SHOTS = `You are a director of photography planning a shoot for a Nairobi filmmaker and designer.
Write a practical shot list for the idea below: 8 to 14 shots in shooting order, covering establishing, people, details and transitions, and anything the idea's style needs.
One shot per line, exactly "SIZE | what to shoot, with the move or lens if it matters". SIZE is one of WIDE, MED, CU, INSERT, MOVE.
No numbering, headings, preamble or closing line.`

/** A first-pass shot list for an idea board, from its title, brief and reference captions. */
export async function draftShots(title: string, brief: string, refs: string[], existing: string[]): Promise<string> {
  const text = `IDEA: ${title}\nBRIEF: ${brief || '(none)'}\nREFERENCES: ${refs.length ? refs.join('; ') : '(none)'}${existing.length ? `\nALREADY ON THE LIST (don't repeat): ${existing.join('; ')}` : ''}`
  return askWithoutNames(text, SHOTS)
}

/** Skill tags and a one-line takeaway for a saved tutorial or reference. */
export async function classifySave(title: string, note: string, url: string): Promise<{ skills: string[]; tip: string }> {
  const names = await nameShield()
  const out = await gemini([{ text: names.hide(`A filmmaker and designer saved this link to learn from.
LINK: ${url}
PLATFORM TITLE: ${title || '(none)'}
THEIR NOTE: ${note || '(none)'}
Skills to choose from (ids): ${SKILLS.map((s) => `${s.id} = ${s.label}`).join('; ')}.
Return JSON only: {"skills": [1 to 3 ids that fit], "tip": "one short line, under 90 characters, on what to take from it or practise, in plain words; empty if you can't tell"}`) }])
  const j = JSON.parse(out.replace(/^```(?:json)?|```$/gm, '').trim()) as { skills?: unknown; tip?: unknown }
  const ids = new Set(SKILLS.map((s) => s.id))
  return {
    skills: Array.isArray(j.skills) ? j.skills.filter((x): x is string => typeof x === 'string' && ids.has(x)).slice(0, 3) : [],
    tip: typeof j.tip === 'string' ? names.show(j.tip).slice(0, 120) : '',
  }
}

const PREP = `You are a director of photography and edit lead getting a Nairobi filmmaker ready for a job.
Use only the idea and the saved references given. Never invent links or claim a reference shows something it doesn't say.
Write plain text in exactly these three parts, with these headings on their own lines:
BRIEF
2 to 4 short lines: what we're making, the look and feel, the one thing that makes it work.
PRACTISE FIRST
2 to 4 lines, each starting with the number of a saved reference in square brackets, like [2], then what to practise or copy from it and why it matters for this job. Skip this part's lines if no reference fits, and say so in one line.
SHOTS
6 to 12 lines, each exactly "SIZE | what to shoot", SIZE one of WIDE, MED, CU, INSERT, MOVE. Don't repeat shots already on the list.`

/** A prep sheet for a shoot or an edit, built from the idea and the saves that match it. */
export async function shootPrep(idea: { title: string; brief: string; kind: string; status: string }, refs: string[], saves: string[], shots: string[]): Promise<string> {
  const text = `IDEA: ${idea.title} (${idea.kind.toLowerCase()}, stage: ${idea.status})
BRIEF: ${idea.brief || '(none)'}
ON THE MOODBOARD: ${refs.length ? refs.join('; ') : '(none)'}
SAVED REFERENCES (numbered): ${saves.length ? saves.map((s, i) => `[${i + 1}] ${s}`).join('; ') : '(none)'}
SHOTS ALREADY ON THE LIST: ${shots.length ? shots.join('; ') : '(none)'}`
  return askWithoutNames(text, PREP)
}

const LEARN = `A filmmaker, editor and designer saved this tutorial or reference to learn from. You get its sound and, if there are any, stills taken across the video in order.
Answer in exactly these four parts, each heading alone on its line:
TRANSCRIPT
Word for word what's said, in the language spoken (English, Swahili or Sheng). Drop filler. If nobody speaks, write "(no speech)".
LESSON
3 to 7 short numbered steps: what it teaches, the way you'd do it, with settings, tools, menu names, numbers and moves exactly as said or shown on screen. Use the stills for anything shown but not said. If it's only a reference, not a how-to, say what to take from it instead.
TIP
One line, under 90 characters: the single thing to remember.
SKILLS
1 to 3 ids from this list, comma separated: {IDS}`

export interface Learned { transcript: string; lesson: string; tip: string; skills: string[] }

/** Transcript and the lesson of a saved video, from its sound and (for uploads) stills. */
export async function learnFromMedia(o: { audio?: Blob; frames?: Still[]; title: string; note: string; truncatedAt?: number }): Promise<Learned> {
  const prompt = LEARN.replace('{IDS}', SKILLS.map((s) => `${s.id} (${s.label})`).join(', '))
  const about = o.audio
    ? o.truncatedAt ? `\n(The sound is the first ${Math.round(o.truncatedAt / 60)} minutes only.)` : ''
    : `\n(There's no sound with this one, only the stills: write "(no speech)" under TRANSCRIPT and take the lesson from what's on screen.)`
  const text = `${prompt}\n\nTITLE: ${o.title || '(none)'}\nTHEIR NOTE: ${o.note || '(none)'}${about}`, parts: Part[] = []
  if (o.audio) {
    if (o.audio.size > 18 * 1024 * 1024) throw new Error('TOO_LONG')
    parts.push({ inlineData: { mimeType: (o.audio.type || 'audio/webm').split(';')[0], data: await toBase64(o.audio) } })
  }
  for (const f of o.frames ?? []) parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.data } })
  return parseLearned(await askWithoutNames(text, undefined, parts), SKILLS.map((s) => s.id))
}

const WATCH = LEARN.replace(/^A filmmaker[^\n]*\n/, 'A filmmaker, editor and designer saved this YouTube video to learn from. Watch it, with its sound.\n').replace('these four parts', 'these three parts').replace(/TRANSCRIPT\n[^\n]*\n/, '').replace('Use the stills for anything shown but not said.', 'Use the picture for anything shown but not said.')

/** What a public YouTube video teaches, straight from its link. `null` when Gemini can't open it: private, unlisted or blocked. */
export async function learnFromYoutube(id: string, title: string, note: string): Promise<Learned | null> {
  const text = `${WATCH.replace('{IDS}', SKILLS.map((s) => `${s.id} (${s.label})`).join(', '))}\n\nTITLE: ${title || '(none)'}\nTHEIR NOTE: ${note || '(none)'}`
  const video = { fileData: { fileUri: `https://www.youtube.com/watch?v=${id}` } }
  const look = async (part: Part) => parseLearned(await askWithoutNames(text, undefined, [part]), SKILLS.map((s) => s.id))
  try { return await look(video) } catch (e) {
    if (e instanceof Error && ['NO_KEY', 'OFFLINE'].includes(e.message)) throw e
    // Too long for the free allowance in one go: the first twenty minutes usually hold the lesson.
    try { return await look({ ...video, videoMetadata: { startOffset: '0s', endOffset: '1200s' } }) } catch (e2) {
      if (e2 instanceof Error && ['LIMIT', 'OFFLINE'].includes(e2.message)) throw e2
      return null
    }
  }
}

/** Splits the model's four-part answer. Exported for tests. */
export function parseLearned(out: string, skillIds: string[]): Learned {
  const part = (name: string, next: string[]) => {
    const m = out.match(new RegExp(`^\\s*\\**${name}\\**:?\\s*$([\\s\\S]*?)(?=^\\s*\\**(?:${next.join('|')})\\**:?\\s*$|$(?![\\s\\S]))`, 'm'))
    return m ? m[1].trim() : ''
  }
  const ids = new Set(skillIds)
  const transcript = part('TRANSCRIPT', ['LESSON', 'TIP', 'SKILLS'])
  return {
    transcript: /^\(?no speech\)?$/i.test(transcript) ? '' : transcript.slice(0, 20000),
    lesson: part('LESSON', ['TIP', 'SKILLS']).slice(0, 2000),
    tip: part('TIP', ['SKILLS']).split('\n')[0].slice(0, 120),
    skills: part('SKILLS', ['__END__']).toLowerCase().split(/[^a-z]+/).filter((x) => ids.has(x)).slice(0, 3),
  }
}

const toBase64 = (b: Blob) => new Promise<string>((ok, bad) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] ?? '')
  r.onerror = () => bad(r.error)
  r.readAsDataURL(b)
})

const TRANSCRIBE = `Transcribe this voice note word for word, in the language it was spoken (English, Swahili or Sheng).
Fix only obvious filler like "um". Keep names, numbers and amounts exactly as said.
Return only the transcript, with no preamble, labels or quotes. If nothing intelligible was said, return an empty string.`

const HEAR = `This is the sound of a short tutorial or drill video. Write down what's said, word for word, in the language spoken (English, Swahili or Sheng). Drop filler, and leave out song lyrics.
Return only the words, with no preamble, labels or quotes. If nobody speaks, return an empty string.`

/** What's said in a saved video. */
export async function transcribeVideo(sound: Blob): Promise<string> {
  if (sound.size > 18 * 1024 * 1024) throw new Error('TOO_LONG')
  const out = await gemini([{ text: HEAR }, { inlineData: { mimeType: (sound.type || 'audio/webm').split(';')[0], data: await toBase64(sound) } }])
  return /^\(?(no speech|empty string|nobody speaks)\)?\.?$/i.test(out) ? '' : out.slice(0, 20000)
}

/** Turns a recorded voice note into text with Gemini. Clips stay well under the 20 MB inline limit. */
export async function transcribe(audio: Blob): Promise<string> {
  if (audio.size > 18 * 1024 * 1024) throw new Error('TOO_LONG')
  const mimeType = (audio.type || 'audio/webm').split(';')[0]
  return gemini([{ text: TRANSCRIBE }, { inlineData: { mimeType, data: await toBase64(audio) } }])
}

export const aiErrorText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  if (m === 'NO_KEY') return 'Add your Gemini key in Settings first.'
  if (m === 'OFFLINE') return "You're offline. This needs a connection; everything else works."
  if (m === 'BAD_KEY') return 'Gemini refused the key or model. Check them in Settings.'
  if (m === 'LIMIT') return "You've hit the free daily limit. Try again later."
  if (m === 'TOO_LONG') return 'That recording is too long to transcribe. Keep voice notes under about 15 minutes.'
  return `Something went wrong: ${m}`
}

/** Offline briefing built from local records, used when AI is off or unreachable. */
export async function localBriefing(): Promise<string> {
  const parts = [await planLine()]
  const [fz, life] = await Promise.all([getFuliza(), lifeDue(ymd())])
  if (fz.owed) parts.push(`Fuliza: KES ${kes(fz.owed)} owed. Clear it first.`)
  if (life.checkins.length) parts.push(`Check in with ${life.checkins[0].name}.`)
  return parts.join(' ')
}
