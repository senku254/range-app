import { db, getKV, PHASES } from './db'
import { ymd, kes } from './lib'
import { eventsOn, eventTime, type CalCache, type FeedCache } from './online'
import { bodyLifeSnapshot, dueText, lifeDue } from './life'
import { DEFAULT_PLAN, envelope, getFuliza, getPlan, moneySnapshot } from './money'

async function snapshot() {
  const today = ymd()
  const [tasks, gates, vt, moneyFacts, money, jobs, captures, court, lock, focus] = await Promise.all([
    db.tasks.filter((t) => !t.done).toArray(),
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
  const [cal, feed] = await Promise.all([getKV<CalCache | null>('calendarCache', null), getKV<FeedCache | null>('feedCache', null)])
  const bodyLife = await bodyLifeSnapshot()
  const [ideas, saves] = await Promise.all([db.ideas.filter((i) => i.status !== 'done').toArray(), db.saves.orderBy('createdAt').reverse().limit(60).toArray()])
  return {
    ...bodyLife,
    today,
    monthlyLock: lock,
    oneFocus: focus.title,
    openTasks: tasks.map((t) => ({ title: t.title, tag: t.tag, date: t.date })),
    rangeKit: {
      phase: PHASES[0],
      gates: gates.map((g) => `${g.label}: ${g.value}/${g.target}`),
      next90Days: vt.map((t) => `${t.done ? '[x]' : '[ ]'} ${t.title}`),
    },
    money: moneyFacts,
    recentMoney: money.map((m) => `${m.date} ${m.kind === 'saved' ? (m.amount < 0 ? 'out of pot' : 'into pot') : m.kind} KES ${kes(Math.abs(m.amount))}${m.category ? ` [${m.category}${m.big ? ', big one-off' : ''}]` : ''}${m.source ? ` [${m.source}]` : ''} ${m.note}`),
    jobs: jobs.map((j) => `${j.code} ${j.title} (${j.client}) stage ${['brief', 'refs', 'draft', 'revisions', 'delivered'][j.stage]} due ${j.due || 'none'}`),
    recentCaptures: captures.map((c) => `${c.type}: ${c.text || '(voice note)'}${c.filed ? '' : ' [unsorted]'}`),
    courtLast14Days: court.map((c) => `${c.date} ${c.status}`),
    calendarNext7Days: cal ? cal.events.map((e) => `${e.allDay ? e.start : new Date(e.start).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${e.allDay ? ' (all day)' : ''} ${e.title}${e.location ? ` @ ${e.location}` : ''}`) : 'calendar not connected',
    ideaBoards: ideas.map((i) => `${i.spotlight ? '[SPOTLIGHT] ' : ''}${i.title} (${i.kind.toLowerCase()}, ${i.status}${i.due ? `, for ${i.due}` : ''})${i.brief ? `: ${i.brief.slice(0, 160)}` : ''}`),
    skillLibrary: saves.map((s) => `${s.title || s.note} [${s.skills.join(', ')}]${s.tip ? ` tip: ${s.tip}` : ''}${s.note && s.title ? ` note: ${s.note}` : ''}${s.lesson ? ` lesson: ${s.lesson.replace(/\s+/g, ' ').slice(0, 400)}` : ''}${s.tried.length ? ` (tried ${s.tried.length}x)` : ''}`),
    interestHeadlines: (feed?.items ?? []).slice(0, 10).map((i) => `[${i.topic}] ${i.title}`),
  }
}

const SYSTEM = `You are RANGE, the personal operating system of a Nairobi filmmaker, poster designer and founder of RANGE Kit (camera, lighting and grip rental, launching 2027).
Rules: Use only the records provided as facts. Never invent amounts, dates, bookings or progress. If the records don't say, say so plainly.
Be direct and brief: short sentences, no motivational filler, no emoji. Money is in KES.
End every answer with one line starting "FROM:" naming the record groups you used (for example: FROM: SLATE · RANGE KIT GATES · BODY · LIFE).`

type Part = { text: string } | { inlineData: { mimeType: string; data: string } }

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

export async function askRange(question: string, mode: 'ask' | 'brief' = 'ask'): Promise<string> {
  const data = await snapshot()
  const prompt = mode === 'brief'
    ? 'Write the morning briefing: 3 short sentences max. Start with what matters most today, including fixed calendar events, name the one focus, mention anything due soon and unsorted captures if any. Then the FROM line.'
    : question
  const out = await gemini([{ text: `RECORDS (JSON):\n${JSON.stringify(data)}\n\nREQUEST: ${prompt}` }], SYSTEM)
  return out || 'No answer came back.'
}

const SHOTS = `You are a director of photography planning a shoot for a Nairobi filmmaker and designer.
Write a practical shot list for the idea below: 8 to 14 shots in shooting order, covering establishing, people, details and transitions, and anything the idea's style needs.
One shot per line, exactly "SIZE | what to shoot, with the move or lens if it matters". SIZE is one of WIDE, MED, CU, INSERT, MOVE.
No numbering, headings, preamble or closing line.`

/** A first-pass shot list for an idea board, from its title, brief and reference captions. */
export async function draftShots(title: string, brief: string, refs: string[], existing: string[]): Promise<string> {
  const text = `IDEA: ${title}\nBRIEF: ${brief || '(none)'}\nREFERENCES: ${refs.length ? refs.join('; ') : '(none)'}${existing.length ? `\nALREADY ON THE LIST (don't repeat): ${existing.join('; ')}` : ''}`
  return gemini([{ text }], SHOTS)
}

/** Skill tags and a one-line takeaway for a saved tutorial or reference. */
export async function classifySave(title: string, note: string, url: string): Promise<{ skills: string[]; tip: string }> {
  const { SKILLS } = await import('./skills')
  const out = await gemini([{ text: `A filmmaker and designer saved this link to learn from.
LINK: ${url}
PLATFORM TITLE: ${title || '(none)'}
THEIR NOTE: ${note || '(none)'}
Skills to choose from (ids): ${SKILLS.map((s) => `${s.id} = ${s.label}`).join('; ')}.
Return JSON only: {"skills": [1 to 3 ids that fit], "tip": "one short line, under 90 characters, on what to take from it or practise, in plain words; empty if you can't tell"}` }])
  const j = JSON.parse(out.replace(/^```(?:json)?|```$/gm, '').trim()) as { skills?: unknown; tip?: unknown }
  const ids = new Set(SKILLS.map((s) => s.id))
  return {
    skills: Array.isArray(j.skills) ? j.skills.filter((x): x is string => typeof x === 'string' && ids.has(x)).slice(0, 3) : [],
    tip: typeof j.tip === 'string' ? j.tip.slice(0, 120) : '',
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
  return gemini([{ text }], PREP)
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
export async function learnFromMedia(o: { audio?: Blob; frames?: string[]; title: string; note: string; truncatedAt?: number }): Promise<Learned> {
  const { SKILLS } = await import('./skills')
  const prompt = LEARN.replace('{IDS}', SKILLS.map((s) => `${s.id} (${s.label})`).join(', '))
  const about = o.audio
    ? o.truncatedAt ? `\n(The sound is the first ${Math.round(o.truncatedAt / 60)} minutes only.)` : ''
    : `\n(There's no sound with this one, only the stills: write "(no speech)" under TRANSCRIPT and take the lesson from what's on screen.)`
  const parts: Part[] = [{ text: `${prompt}\n\nTITLE: ${o.title || '(none)'}\nTHEIR NOTE: ${o.note || '(none)'}${about}` }]
  if (o.audio) {
    if (o.audio.size > 18 * 1024 * 1024) throw new Error('TOO_LONG')
    parts.push({ inlineData: { mimeType: (o.audio.type || 'audio/webm').split(';')[0], data: await toBase64(o.audio) } })
  }
  for (const f of o.frames ?? []) parts.push({ inlineData: { mimeType: 'image/jpeg', data: f } })
  return parseLearned(await gemini(parts), SKILLS.map((s) => s.id))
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

/** Turns a recorded voice note into text with Gemini. Clips stay well under the 20 MB inline limit. */
export async function transcribe(audio: Blob): Promise<string> {
  if (audio.size > 18 * 1024 * 1024) throw new Error('TOO_LONG')
  const mimeType = (audio.type || 'audio/webm').split(';')[0]
  return gemini([{ text: TRANSCRIBE }, { inlineData: { mimeType, data: await toBase64(audio) } }])
}

export const aiErrorText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  if (m === 'NO_KEY') return 'Add your Gemini key in Settings to turn on Ask RANGE.'
  if (m === 'OFFLINE') return "You're offline. Ask RANGE needs a connection; everything else works."
  if (m === 'BAD_KEY') return 'Gemini refused the key or model. Check them in Settings.'
  if (m === 'LIMIT') return "You've hit the free daily limit. Try again later."
  if (m === 'TOO_LONG') return 'That recording is too long to transcribe. Keep voice notes under about 15 minutes.'
  return `Something went wrong: ${m}`
}

/** Offline briefing built from local records, used when AI is off or unreachable. */
export async function localBriefing(): Promise<string> {
  const today = ymd()
  const [court, focus, tasks, unsorted, jobs, courtTime] = await Promise.all([
    db.court.get(today), getKV<{ title: string }>('focus', { title: '' }),
    db.tasks.where('date').belowOrEqual(today).filter((t) => !t.done).toArray(),
    db.captures.filter((c) => !c.filed).count(), db.jobs.filter((j) => j.stage < 4 && !!j.due).toArray(),
    getKV('courtTime', '06:00'),
  ])
  const parts: string[] = []
  if (!court && new Date().getHours() < 9) parts.push(`Court at ${courtTime}.`)
  const cal = await getKV<CalCache | null>('calendarCache', null)
  const now = new Date()
  const left = cal ? eventsOn(cal.events, today).filter((e) => !e.allDay && new Date(e.start) > now) : []
  if (left.length) parts.push(`${left[0].title} at ${eventTime(left[0])}${left.length > 1 ? `, then ${left.length - 1} more on the calendar` : ''}.`)
  if (focus.title) parts.push(`Thirty minutes on ${focus.title} before you open Resolve.`)
  const soon = jobs.sort((a, b) => a.due.localeCompare(b.due))[0]
  if (soon) parts.push(`${soon.title} is due ${soon.due}.`)
  else if (tasks.length) parts.push(`${tasks.length} open on the slate.`)
  const life = await lifeDue(today)
  const bill = life.bills.find((b) => b.due <= ymd(new Date(Date.now() + 2 * 86400000)))
  if (bill) parts.push(`${bill.name} (KES ${kes(bill.amount)}) is due ${bill.due < today ? 'and late' : dueText(bill.due, today).toLowerCase()}.`)
  const plan = await getPlan()
  if (plan) {
    const env = envelope(await db.money.where('date').aboveOrEqual(ymd(new Date(Date.now() - 8 * 86400000))).toArray(), plan.dailyCap ?? DEFAULT_PLAN.dailyCap, today)
    parts.push(env.safe >= 0 ? `KES ${kes(env.safe)} safe to spend today, ${kes(Math.max(0, env.left))} left this week.` : `Over today's money by KES ${kes(-env.safe)}: keep tomorrow light.`)
  }
  const fz = await getFuliza()
  if (fz.owed) parts.push(`Fuliza: KES ${kes(fz.owed)} owed. Clear it first.`)
  if (life.checkins.length) parts.push(`Check in with ${life.checkins[0].name}.`)
  if (unsorted) parts.push(`${unsorted} capture${unsorted > 1 ? 's' : ''} waiting to be sorted.`)
  return parts.join(' ') || 'A clear day. Pick one thing and start.'
}
