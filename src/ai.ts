import { db, getKV, PHASES } from './db'
import { ymd, kes } from './lib'
import { eventsOn, eventTime, type CalCache, type FeedCache } from './online'
import { bodyLifeSnapshot, dueText, lifeDue } from './life'

async function snapshot() {
  const today = ymd()
  const [tasks, gates, vt, goals, money, jobs, captures, court, lock, focus] = await Promise.all([
    db.tasks.filter((t) => !t.done).toArray(),
    db.gates.orderBy('order').toArray(),
    db.ventureTasks.orderBy('order').toArray(),
    db.goals.orderBy('order').toArray(),
    db.money.orderBy('date').reverse().limit(40).toArray(),
    db.jobs.toArray(),
    db.captures.orderBy('createdAt').reverse().limit(15).toArray(),
    db.court.orderBy('date').reverse().limit(14).toArray(),
    getKV('monthlyLock', ''),
    getKV<{ title: string }>('focus', { title: '' }),
  ])
  const [cal, feed] = await Promise.all([getKV<CalCache | null>('calendarCache', null), getKV<FeedCache | null>('feedCache', null)])
  const saved = (id: string) => money.filter((m) => m.kind === 'saved' && m.goalId === id).reduce((a, b) => a + b.amount, 0)
  const bodyLife = await bodyLifeSnapshot()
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
    goals: goals.map((g) => `${g.name}: saved KES ${kes(saved(g.id))}${g.target ? ` of ${kes(g.target)}` : ''}`),
    recentMoney: money.map((m) => `${m.date} ${m.kind} KES ${kes(m.amount)} ${m.note}`),
    jobs: jobs.map((j) => `${j.code} ${j.title} (${j.client}) stage ${['brief', 'refs', 'draft', 'revisions', 'delivered'][j.stage]} due ${j.due || 'none'}`),
    recentCaptures: captures.map((c) => `${c.type}: ${c.text || '(voice note)'}${c.filed ? '' : ' [unsorted]'}`),
    courtLast14Days: court.map((c) => `${c.date} ${c.status}`),
    calendarNext7Days: cal ? cal.events.map((e) => `${e.allDay ? e.start : new Date(e.start).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${e.allDay ? ' (all day)' : ''} ${e.title}${e.location ? ` @ ${e.location}` : ''}`) : 'calendar not connected',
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
  if (life.checkins.length) parts.push(`Check in with ${life.checkins[0].name}.`)
  if (unsorted) parts.push(`${unsorted} capture${unsorted > 1 ? 's' : ''} waiting to be sorted.`)
  return parts.join(' ') || 'A clear day. Pick one thing and start.'
}
