import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV, type Tag } from '../db'
import { addDays, hhmm, kes, monthName, notify, vibrate, ymd } from '../lib'
import { askRange, localBriefing } from '../ai'
import { eventTime, eventsOn, refreshCalendar, refreshFeeds, DEFAULT_TOPICS, timeAgo, type CalCache, type FeedCache, type CalEvent } from '../online'
import { Check, Icon, Label, Mascot, Seg, TAG_COLOR } from '../ui/bits'
import { Art, Pill, Tilt, useParallax } from '../ui/depth'
import { bodyWeek, dueText, lifeDue } from '../life'
import { addRefs, STATUS_LABEL } from '../ideas'
import { findLinks } from '../embed'
import { RefStrip } from './Ideas'
import { PractiseCard } from './Skills'
import { Flame, LevelCard, useGame, XPBar } from '../ui/reward'
import { DEFAULT_PLAN, DEFAULT_PRESETS, envTone, envelope, getFuliza, getPlan, getPresets, inPaydayWindow, potBalance, type Preset } from '../money'
import { logPreset, openMoneyLog } from './MoneyLog'
import { useToast } from '../ui/layout'
import type { Game } from '../game'
import type { Idea, IdeaItem } from '../db'

interface FocusRun { startedAt: number; minutes: number; pausedLeft?: number }
export interface FocusDone { title: string; at: number; ventureTaskId?: number; prevFocus?: { title: string; tag: Tag } }

/**
 * The one thing is finished: tick the matching RANGE Kit 90-day step, log it, and move the
 * focus on to the next open step (for RANGE Kit focuses). Returns what changed, for Undo.
 */
async function finishFocus(focus: { title: string; tag: Tag }): Promise<{ entry: FocusDone; next?: string }> {
  const { words } = await import('../skills')
  const want = words(focus.title)
  const steps = await db.ventureTasks.orderBy('order').toArray()
  const overlap = (t: string) => [...words(t)].filter((w) => want.has(w)).length
  const match = steps.filter((t) => !t.done).map((t) => ({ t, n: overlap(t.title) })).filter((x) => x.n >= Math.min(2, want.size)).sort((a, b) => b.n - a.n)[0]?.t
  if (match) await db.ventureTasks.update(match.id!, { done: true, doneAt: Date.now() })
  const entry: FocusDone = { title: focus.title, at: Date.now(), ventureTaskId: match?.id, prevFocus: focus }
  await setKV('focusDoneLog', [...(await getKV<FocusDone[]>('focusDoneLog', [])).slice(-200), entry])
  await setKV('focusRun', null)
  const next = focus.tag === 'VENTURE' ? steps.find((t) => !t.done && t.id !== match?.id)?.title : undefined
  await setKV('focus', { title: next ?? '', tag: focus.tag })
  return { entry, next }
}
async function undoFinish(entry: FocusDone) {
  if (entry.ventureTaskId) await db.ventureTasks.update(entry.ventureTaskId, { done: false, doneAt: undefined })
  await setKV('focusDoneLog', (await getKV<FocusDone[]>('focusDoneLog', [])).filter((d) => d.at !== entry.at))
  if (entry.prevFocus) await setKV('focus', entry.prevFocus)
}
type StepState = 'next' | 'done' | 'live' | 'open' | 'later'

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t) }, [ms])
  return now
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function Today({ desktop }: { desktop: boolean; onCapture: () => void }) {
  const now = useNow(1000)
  const today = ymd(now)
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const court = useLiveQuery(() => db.court.get(today), [today])
  const courtAll = useLiveQuery(() => db.court.orderBy('date').reverse().limit(60).toArray(), [])
  const tasks = useLiveQuery(() => db.tasks.filter((t) => t.date === today || (!t.done && t.date < today)).toArray(), [today])
  const focusToday = useLiveQuery(() => db.focus.where('startedAt').aboveOrEqual(dayStart).count(), [dayStart])
  const doneLog = useLiveQuery(() => getKV<FocusDone[]>('focusDoneLog', []), [])
  const markedToday = (doneLog ?? []).filter((d) => d.at >= dayStart)
  const lock = useLiveQuery(() => getKV('monthlyLock', ''), [])
  const focus = useLiveQuery(() => getKV<{ title: string; tag: Tag }>('focus', { title: '', tag: 'VENTURE' }), [])
  const run = useLiveQuery(() => getKV<FocusRun | null>('focusRun', null), [])
  const minutes = useLiveQuery(() => getKV('focusMinutes', 30), [])
  const courtTime = useLiveQuery(() => getKV('courtTime', '06:00'), [])
  const unsorted = useLiveQuery(() => db.captures.filter((c) => !c.filed).count(), [])
  const cal = useLiveQuery(() => getKV<CalCache | null>('calendarCache', null), [])
  const hasCal = useLiveQuery(() => getKV('calendarUrl', '').then(Boolean), [])
  const feed = useLiveQuery(() => getKV<FeedCache | null>('feedCache', null), [])
  const body = useLiveQuery(() => bodyWeek(now), [today])
  const life = useLiveQuery(() => lifeDue(today), [today])
  const spot = useLiveQuery(() => db.ideas.filter((i) => i.spotlight && i.status !== 'done').toArray(), [])
  const spotItems = useLiveQuery(() => spot?.length ? db.ideaItems.where('ideaId').anyOf(spot.map((i) => i.id!)).sortBy('order') : [], [spot?.map((i) => i.id).join()])
  const rewardsOn = useLiveQuery(() => getKV('rewardsOn', false), [])
  const game = useGame(!!rewardsOn)
  useEffect(() => {
    refreshCalendar()
    getKV('interests', DEFAULT_TOPICS).then((t) => refreshFeeds(t))
  }, [])
  const reviewDue = now.getDate() <= 3 ? `Close out ${monthName(addDays(now, -now.getDate()))}` : now.getDay() === 0 || now.getDay() === 1 ? 'Look back at the week' : null
  const briefing = useBriefing(today, tasks?.length, court?.status, unsorted, cal?.fetchedAt, life?.bills.length, life?.checkins.length)

  const streak = (() => {
    if (!courtAll) return 0
    const went = new Set(courtAll.filter((c) => c.status === 'went').map((c) => c.date))
    let d = went.has(today) ? new Date(now) : addDays(now, -1), n = 0
    while (went.has(ymd(d))) { n++; d = addDays(d, -1) }
    return n
  })()

  // focus timer
  const total = (minutes ?? 30) * 60
  const left = run ? (run.pausedLeft ?? Math.max(0, total - Math.floor((now.getTime() - run.startedAt) / 1000))) : total
  const running = !!run && run.pausedLeft === undefined && left > 0
  const paused = !!run && !running && left > 0
  const finished = useRef(false)
  useEffect(() => {
    if (run && run.pausedLeft === undefined && left === 0 && !finished.current) {
      finished.current = true
      db.focus.add({ title: focus?.title ?? '', startedAt: run.startedAt, minutes: minutes ?? 30 })
      setKV('focusRun', null); vibrate([200, 100, 200])
      notify('Focus block done', `${minutes} minutes on ${focus?.title}. Log it and move on.`)
    }
    if (!run) finished.current = false
  }, [left, run, focus, minutes])
  const toggleFocus = () => {
    vibrate(20)
    if (!run) return setKV('focusRun', { startedAt: Date.now(), minutes: minutes ?? 30 })
    if (run.pausedLeft === undefined) return setKV('focusRun', { ...run, pausedLeft: left })
    return setKV('focusRun', { startedAt: Date.now() - (total - run.pausedLeft) * 1000, minutes: run.minutes })
  }
  const mmss = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`

  // The day as a sequence: what's done, what's live, and the one thing to do next.
  const events = cal?.events ?? []
  const todaysEvents = eventsOn(events, today)
  const liveEvent = todaysEvents.find((e) => !e.allDay && new Date(e.start) <= now && new Date(e.end) > now)
  const courtDone = !!court
  const focusDone = (focusToday ?? 0) > 0 || markedToday.length > 0
  const slateDone = !!tasks?.length && tasks.every((t) => t.done)
  const morning = now.getHours() < 11
  const nextKey = !courtDone && morning ? 'court' : !focusDone ? 'focus' : !slateDone ? 'slate' : 'off'
  const st = (key: string, done: boolean, live = false): StepState => done ? 'done' : live ? 'live' : nextKey === key ? 'next' : 'open'
  const states = {
    court: st('court', courtDone),
    focus: st('focus', focusDone, running),
    calendar: (liveEvent ? 'live' : 'open') as StepState,
    slate: st('slate', slateDone),
    off: (nextKey === 'off' ? 'next' : 'later') as StepState,
  }
  const doneCount = [courtDone, focusDone, slateDone].filter(Boolean).length

  const headline = court?.status === 'went' ? ['Court done.', 'Now one thing.']
    : court?.status === 'skipped' ? ['Rest day.', 'Now one thing.']
    : now.getHours() < 9 ? [`Court at ${courtTime ?? '06:00'}.`, 'Then one thing.']
    : [now.getHours() < 12 ? 'Good morning.' : now.getHours() < 17 ? 'Good afternoon.' : 'Good evening.', 'One thing today.']

  const g = (cls: string) => desktop ? cls : ''
  return (
    <div>
      <Hero now={now} running={running} headline={headline} lock={lock ?? ''} briefing={briefing} doneCount={doneCount} nextKey={nextKey} game={game} />

      <div className="page" style={{ paddingTop: 0 }}>
        <div className="grid-12 flow">
          {spot?.map((i) => <Spotlight key={i.id} idea={i} items={(spotItems ?? []).filter((x) => x.ideaId === i.id)} today={today} />)}
          <Step n="01" title="Court" state={states.court} note={courtDone ? (court!.status === 'went' ? 'Went' : 'Rest day') : morning ? `${courtTime ?? '06:00'}` : 'Still loggable'} className={g('c5')}>
            <CourtCard status={court?.status} streak={streak} today={today} courtAll={courtAll ?? []} now={now} />
          </Step>
          <Step n="02" title="One thing" state={states.focus} note={running ? 'In focus' : focusDone ? 'Done today' : `${minutes ?? 30} min`} className={g('c7')}>
            <FocusCard title={focus?.title ?? ''} tag={focus?.tag ?? 'VENTURE'} mmss={mmss} running={running} paused={paused} onToggle={toggleFocus} onReset={() => setKV('focusRun', null)} />
            {markedToday.length > 0 && <div className="small" style={{ marginTop: 10 }}>Done today: <span style={{ color: 'var(--bone)' }}>{markedToday.map((d) => d.title).join(' · ')}</span></div>}
          </Step>
          <Step n="03" title="Calendar" state={states.calendar} note={liveEvent ? 'Now' : `${todaysEvents.length} today`} className={g('c5')}>
            <AgendaCard cal={cal ?? null} connected={!!hasCal} today={today} now={now} />
          </Step>
          <Step n="04" title="The slate" state={states.slate} note={`${tasks?.filter((t) => t.done).length ?? 0} of ${tasks?.length ?? 0}`} className={g('c7')}>
            <Slate tasks={tasks ?? []} today={today} />
          </Step>
          <Step n="05" title="Off the clock" state={states.off} note={nextKey === 'off' ? 'Earned it' : 'After the one thing'} className={g('c7')}>
            <OffClock feed={feed ?? null} />
          </Step>
          <section className={`reveal ${g('c5')}`} style={{ display: 'grid', gap: 'var(--gap)', alignContent: 'start' }}>
            {!desktop && <div className="label" style={{ marginTop: 8 }}>Also today</div>}
            <MoneyCard today={today} />
            {rewardsOn && <LevelCard g={game} />}
            <PractiseCard />
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Tile href="#/review" art="review" title={reviewDue ? 'Review due' : 'Review'} sub={reviewDue ?? 'Week · month · quarter'} hot={!!reviewDue} />
              <Tile href="#/studio" art="notebook" title="Notebook" sub={unsorted ? `${unsorted} to sort` : 'All sorted'} hot={!!unsorted} />
              <Tile href="#/body" art="body" title="Body" sub={body ? `${body.sessions} of ${body.target} this week` : ' '} hot={!!body && body.sessions >= body.target} />
              <Tile href="#/life" art="life" title="Life" sub={lifeLine(life, today)} hot={!!life && (life.overdue.length > 0 || life.checkins.length > 0 || life.bills.some((b) => b.due <= today))} />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

/** An idea you've spotlit: big, at the top of the day, with the next shot and a quick way to add refs. */
function Spotlight({ idea, items, today }: { idea: Idea; items: IdeaItem[]; today: string }) {
  const [link, setLink] = useState('')
  const refs = items.filter((i) => i.kind === 'REF')
  const shots = items.filter((i) => i.kind === 'SHOT')
  const got = shots.filter((s) => s.done).length
  const next = shots.find((s) => !s.done)
  const addLink = async (e: React.FormEvent) => {
    e.preventDefault()
    const links = findLinks(link)
    if (!links.length) return
    await addRefs(idea.id!, links); vibrate([20, 30, 20]); setLink('')
  }
  return (
    <section className="c12 reveal" aria-label={`Spotlight: ${idea.title}`}>
      <Tilt className="spot cut" max={3}>
        <span className="spot-glow" />
        <div className="grid-12" style={{ position: 'relative', alignItems: 'start' }}>
          <div className="c7 stack" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <Pill kind="next">Spotlight</Pill>
              <span className="label">{idea.kind} · {STATUS_LABEL[idea.status]}{idea.due ? ` · ${dueText(idea.due, today)}` : ''}</span>
            </div>
            <a href={`#/ideas/${idea.id}`} className="serif" style={{ fontSize: 'clamp(34px,6vw,52px)', lineHeight: 1, color: 'var(--bone)' }}>{idea.title}</a>
            {idea.brief && <p className="body" style={{ maxWidth: 560 }}>{idea.brief.split('\n')[0]}</p>}
            {refs.length ? <a href={`#/ideas/${idea.id}`} style={{ color: 'inherit' }}><RefStrip refs={refs} max={6} /></a> : null}
            <form onSubmit={addLink} className="row" style={{ gap: 8, maxWidth: 560 }}>
              <input className="input" aria-label="Paste a link to the moodboard" placeholder="Paste an Instagram or Pinterest link" value={link} onChange={(e) => setLink(e.target.value)} style={{ minWidth: 0 }} />
              <button className="btn light" aria-label="Add to moodboard" style={{ width: 52, padding: 0, flexShrink: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
            </form>
          </div>
          <div className="c5 stack" style={{ gap: 12 }}>
            <div className="between" style={{ alignItems: 'flex-end' }}>
              <span className="row" style={{ gap: 8, alignItems: 'baseline' }}><span className="dot" style={{ fontSize: 44, lineHeight: .85, color: 'var(--fluoro)' }}>{got}</span><span className="small">of {shots.length} shots</span></span>
              <span className="small">{refs.length} refs</span>
            </div>
            <Seg pct={shots.length ? got / shots.length * 100 : 0} h={6} />
            {next ? (
              <div className="row" style={{ gap: 12, padding: '12px 0', borderTop: '1px solid var(--line2)', alignItems: 'flex-start' }}>
                <button onClick={() => { vibrate(20); db.ideaItems.update(next.id!, { done: true, doneAt: Date.now() }) }} aria-label={`Got it: ${next.text}`} style={{ border: 0, background: 'transparent', padding: 0, marginTop: 2 }}><Check on={false} /></button>
                <span className="stack" style={{ gap: 3, minWidth: 0 }}>
                  <span className="label">Next shot · {next.size ?? 'MED'}</span>
                  <span style={{ fontSize: 16, lineHeight: 1.35 }}>{next.text}</span>
                </span>
              </div>
            ) : <p className="small" style={{ margin: 0 }}>{shots.length ? 'Every shot is in the bag. Time to cut it.' : 'No shot list yet. Build one on the board, or let AI draft it.'}</p>}
            <a href={`#/ideas/${idea.id}`} className="btn primary cut stamp">Open the board<Icon name="arrow" size={18} color="#0B0B0C" sw={2.4} /></a>
          </div>
        </div>
      </Tilt>
    </section>
  )
}

function lifeLine(life: Awaited<ReturnType<typeof lifeDue>> | undefined, today: string) {
  if (!life) return ' '
  const b = life.bills[0]
  if (b) return `${b.name} · ${dueText(b.due, today).toLowerCase()}`
  if (life.checkins.length) return `Check in with ${life.checkins[0].name}`
  if (life.errands.length) return `${life.errands.length} errand${life.errands.length > 1 ? 's' : ''} due`
  return 'All clear'
}

/* ───────────── hero ───────────── */

function Hero({ now, running, headline, lock, briefing, doneCount, nextKey, game }: { now: Date; running: boolean; headline: string[]; lock: string; briefing: ReturnType<typeof useBriefing>; doneCount: number; nextKey: string; game?: Game }) {
  const ref = useParallax<HTMLElement>()
  const nextLabel: Record<string, string> = { court: 'Log court', focus: 'Start the one thing', slate: 'Clear the slate', off: 'Off the clock' }
  const jump = () => document.getElementById(`step-${nextKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  return (
    <section ref={ref} className="hero" aria-label="Today">
      <div className="layer l-art"><Art name="hero" height="100%" /></div>
      <div className="layer l-type" aria-hidden="true">{DAYS[now.getDay()]}</div>
      <div className="layer l-mascot" aria-hidden="true"><Mascot h={150} running={running} style={{ opacity: .9, filter: 'drop-shadow(0 18px 40px rgba(228,255,26,.18))' }} /></div>
      <div className="layer l-shade" aria-hidden="true" />
      <div className="hero-content">
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="label" style={{ color: 'var(--muted)' }}>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <span className="dot" style={{ fontSize: 16, color: 'var(--fluoro)' }}>{hhmm(now)}</span>
        </div>
        <h1 className="h-display" style={{ marginTop: 14, maxWidth: 760 }}>{headline[0]} <em style={{ color: 'var(--ochre)' }}>{headline[1]}</em></h1>
        <p className="body" style={{ marginTop: 14, maxWidth: 620, fontSize: 17 }}>{briefing.text}</p>
        {briefing.canAI && <button className="btn ghost sm" style={{ padding: 0, marginTop: 6, color: 'var(--ochre)' }} onClick={briefing.refresh} disabled={briefing.loading}>
          <Icon name="spark" size={16} color="var(--ochre)" />{briefing.loading ? 'Writing your briefing…' : briefing.ai ? 'Refresh briefing' : 'Write it with AI'}</button>}
        <div className="row" style={{ marginTop: 22, gap: 12, flexWrap: 'wrap' }}>
          <button className="btn primary cut stamp" onClick={jump}>{nextLabel[nextKey]}<Icon name="arrow" size={18} color="#0B0B0C" sw={2.4} /></button>
          <div className="stack" style={{ gap: 6 }}>
            <span className="label">Call sheet · {doneCount} of 3{doneCount === 3 ? ' · wrapped' : game ? ' · +50 XP' : ''}</span>
            <div className="row" style={{ gap: 4 }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 34, height: 6, background: i < doneCount ? 'var(--fluoro)' : '#2E3036' }} />)}</div>
          </div>
          {game && <a href="#/rewards" className="stack" aria-label={`Level ${game.level}, ${game.streak} day streak`} style={{ gap: 6, color: 'inherit', minWidth: 132 }}>
            <span className="row" style={{ gap: 8 }}><span className="label" style={{ color: 'var(--bone)' }}>LV {game.level} · {game.rank}</span><Flame size={14} color={game.todayActive ? 'var(--orange)' : '#4A4D53'} /><span className="label" style={{ color: 'var(--bone)' }}>{game.streak}</span></span>
            <XPBar pct={game.pct} h={6} />
          </a>}
        </div>
        <LockChip lock={lock} month={monthName(now)} />
      </div>
    </section>
  )
}

function useBriefing(today: string, ...deps: unknown[]) {
  const [text, setText] = useState('')
  const [ai, setAi] = useState(false)
  const [canAI, setCanAI] = useState(false)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    (async () => {
      const key = await getKV('geminiKey', '')
      setCanAI(!!key)
      const cached = await getKV<{ date: string; text: string } | null>('briefing', null)
      if (cached?.date === today) { setText(cached.text); setAi(true); return }
      setText(await localBriefing()); setAi(false)
    })()
  }, [today, ...deps]) // eslint-disable-line
  const refresh = async () => {
    setLoading(true)
    try {
      const t = (await askRange('', 'brief')).replace(/\n?FROM:.*$/s, '').trim()
      await setKV('briefing', { date: today, text: t }); setText(t); setAi(true)
    } catch { setText(await localBriefing()) } finally { setLoading(false) }
  }
  return { text, ai, canAI, loading, refresh }
}

function LockChip({ lock, month }: { lock: string; month: string }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(lock)
  useEffect(() => setV(lock), [lock])
  const save = () => { setKV('monthlyLock', v.trim()); setEdit(false) }
  if (edit) return (
    <form onSubmit={(e) => { e.preventDefault(); save() }} style={{ marginTop: 18, maxWidth: 520 }}>
      <label className="label" htmlFor="lock">{month} lock · one goal for the month</label>
      <input id="lock" className="input" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={save} style={{ marginTop: 8 }} />
    </form>
  )
  return (
    <button onClick={() => setEdit(true)} aria-label="Edit monthly lock" className="row" style={{ marginTop: 18, gap: 12, border: 0, borderLeft: '2px solid var(--fluoro)', padding: '4px 0 4px 12px', background: 'transparent', textAlign: 'left', maxWidth: '100%' }}>
      <span className="stack" style={{ gap: 2 }}>
        <span className="label">{month} lock</span>
        <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--fluoro)' }}>{lock || 'Tap to set one goal for the month'}</span>
      </span>
    </button>
  )
}

/* ───────────── steps ───────────── */

const STATE_PILL: Record<StepState, { kind?: 'next' | 'done' | 'live'; text: string } | null> = {
  next: { kind: 'next', text: 'Next up' }, done: { kind: 'done', text: 'Done' }, live: { kind: 'live', text: 'Live' }, open: null, later: { text: 'Later' },
}
function Step({ n, title, state, note, className = '', children }: { n: string; title: string; state: StepState; note?: string; className?: string; children: ReactNode }) {
  const pill = STATE_PILL[state]
  const id = { Court: 'court', 'One thing': 'focus', Calendar: 'calendar', 'The slate': 'slate', 'Off the clock': 'off' }[title]
  return (
    <section id={id ? `step-${id}` : undefined} className={`step reveal is-${state} ${className}`} style={{ scrollMarginTop: 90 }}>
      <div className="step-head">
        <div className="row" style={{ gap: 12, minWidth: 0 }}>
          <span className="step-num" aria-hidden="true">{state === 'done' ? <Icon name="check" size={16} sw={2.6} /> : n}</span>
          <h2 className="h-section" style={{ whiteSpace: 'nowrap' }}>{title}</h2>
          {note && <span className="small step-note">{note}</span>}
        </div>
        {pill && <Pill kind={pill.kind}>{pill.text}</Pill>}
      </div>
      {children}
    </section>
  )
}

function FocusCard({ title, tag, mmss, running, paused, onToggle, onReset }: { title: string; tag: Tag; mmss: string; running: boolean; paused: boolean; onToggle: () => void; onReset: () => void }) {
  const [edit, setEdit] = useState(false)
  const [done, setDone] = useState<{ entry: FocusDone; next?: string } | null>(null)
  const finish = async () => { vibrate([30, 40, 30]); setDone(await finishFocus({ title, tag })) }
  const [v, setV] = useState(title)
  useEffect(() => setV(title), [title])
  const save = () => { setKV('focus', { title: v.trim(), tag }); setEdit(false) }
  return (
    <Tilt className="cut" style={{ background: 'var(--fluoro)', color: 'var(--carbon)', padding: 'var(--card-pad)', overflow: 'hidden' }} max={7}>
      <div aria-hidden="true" className="shout" style={{ position: 'absolute', right: -8, top: -18, fontSize: 120, lineHeight: 1, color: 'rgba(11,11,12,.05)', pointerEvents: 'none' }}>01</div>
      <div className="between">
        <span className="label" style={{ color: 'rgba(11,11,12,.7)' }}>One focus · {tag === 'VENTURE' ? 'RANGE Kit' : tag.toLowerCase()}</span>
        {!edit && <span className="row" style={{ gap: 14 }}>
          {title && <button onClick={finish} className="label" style={{ border: 0, background: 'transparent', color: '#0B0B0C', textDecoration: 'underline', padding: 0, fontWeight: 700 }}>Mark done</button>}
          <button onClick={() => setEdit(true)} className="label" style={{ border: 0, background: 'transparent', color: 'rgba(11,11,12,.75)', textDecoration: 'underline', padding: 0 }}>Change</button>
        </span>}
      </div>
      {done && (
        <div className="row" style={{ gap: 10, marginTop: 12, padding: '10px 12px', background: 'rgba(11,11,12,.9)', color: 'var(--bone)', position: 'relative', zIndex: 1, flexWrap: 'wrap' }}>
          <Icon name="check" size={16} color="var(--fluoro)" sw={2.6} />
          <span style={{ flex: '1 1 200px', fontSize: 14, lineHeight: 1.4 }}>Done: {done.entry.title}{done.entry.ventureTaskId ? ', ticked in RANGE Kit.' : '.'}{done.next ? ' Next up is below.' : ''}</span>
          <button className="textbtn" style={{ color: 'var(--fluoro)' }} onClick={async () => { await undoFinish(done.entry); setDone(null) }}>Undo</button>
          <button className="textbtn quiet" onClick={() => setDone(null)}>OK</button>
        </div>
      )}
      {edit ? (
        <form onSubmit={(e) => { e.preventDefault(); save() }} style={{ marginTop: 12 }}>
          <label className="label" htmlFor="focus-title" style={{ color: '#0B0B0C' }}>What's the one thing?</label>
          <input id="focus-title" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={save}
            style={{ width: '100%', marginTop: 8, background: 'rgba(0,0,0,.08)', border: '1px solid rgba(0,0,0,.3)', padding: '12px 14px', fontSize: 17, color: '#0B0B0C', outline: 'none' }} />
        </form>
      ) : (
        <div className="shout" style={{ fontSize: 'clamp(26px,6.4vw,34px)', lineHeight: 1.02, marginTop: 12, position: 'relative' }}>{title || 'Set your one focus'}</div>
      )}
      <div className="between" style={{ marginTop: 22, alignItems: 'flex-end', position: 'relative', flexWrap: 'wrap', rowGap: 16 }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="dot" style={{ fontSize: 46, lineHeight: .9 }}>{mmss}</span>
          <span className="row" style={{ gap: 8, fontSize: 14, fontWeight: 600 }}>
            {running && <span className="rec" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', display: 'inline-block' }} />}
            {running ? 'In focus. Phone down.' : paused ? 'Paused' : 'Ready when you are'}
            {paused && <button onClick={onReset} style={{ border: 0, background: 'transparent', textDecoration: 'underline', color: '#0B0B0C', fontSize: 14, padding: 0 }}>Reset</button>}
          </span>
        </div>
        <button onClick={onToggle} className="btn ink stamp" style={{ height: 52, padding: '0 22px', fontSize: 15, flex: '1 0 150px', maxWidth: 220 }}><Icon name={running ? 'pause' : 'play'} size={16} color="var(--fluoro)" sw={2.4} />{running ? 'PAUSE' : paused ? 'RESUME' : 'START'}</button>
      </div>
      {running && <Mascot h={34} color="#0B0B0C" running style={{ position: 'absolute', right: 'var(--card-pad)', top: 52 }} />}
    </Tilt>
  )
}

function CourtCard({ status, streak, today, courtAll, now }: { status?: 'went' | 'skipped'; streak: number; today: string; courtAll: { date: string; status: string }[]; now: Date }) {
  const log = (s: 'went' | 'skipped') => { vibrate(30); db.court.put({ date: today, status: s }) }
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(now, i - 6); return { d, rec: courtAll.find((c) => c.date === ymd(d)) } })
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }}>
      <Art name="court" height={112}>
        <div className="between" style={{ position: 'absolute', left: 'var(--card-pad)', right: 'var(--card-pad)', bottom: 12 }}>
          <span className="row" style={{ gap: 10, alignItems: 'baseline' }}><span className="dot" style={{ fontSize: 44, lineHeight: .9, color: streak ? 'var(--fluoro)' : 'var(--bone)' }}>{String(streak).padStart(2, '0')}</span><span className="label" style={{ color: 'var(--bone)' }}>day streak</span></span>
        </div>
      </Art>
      <div style={{ padding: 'var(--card-pad)', paddingTop: 16 }}>
        <div className="row" style={{ gap: 6, justifyContent: 'space-between' }} aria-label="Last 7 days">
          {week.map(({ d, rec }) => (
            <div key={ymd(d)} className="stack" style={{ alignItems: 'center', gap: 6, flex: 1 }}>
              <span style={{ width: '100%', maxWidth: 30, height: 30, background: rec?.status === 'went' ? 'var(--fluoro)' : 'transparent', border: `1px ${ymd(d) === today ? 'dashed' : 'solid'} ${rec?.status === 'went' ? 'var(--fluoro)' : rec ? '#4A4D53' : 'var(--line)'}` }} />
              <span className="mono" style={{ fontSize: 11, color: ymd(d) === today ? 'var(--bone)' : 'var(--faint)' }}>{'SMTWTFS'[d.getDay()]}</span>
            </div>
          ))}
        </div>
        {status ? (
          <div className="between" style={{ marginTop: 16 }}>
            <span style={{ fontSize: 15 }}>{status === 'went' ? 'Logged. Good run.' : 'Rest day logged.'}</span>
            <button onClick={() => db.court.delete(today)} className="btn ghost sm" style={{ textDecoration: 'underline' }}>Undo</button>
          </div>
        ) : (
          <div className="row" style={{ gap: 10, marginTop: 16 }}>
            <button onClick={() => log('went')} className="btn primary stamp" style={{ flex: 1.3 }}>I went</button>
            <button onClick={() => log('skipped')} className="btn" style={{ flex: 1 }}>Skipped</button>
          </div>
        )}
      </div>
    </Tilt>
  )
}

const TAGS: Tag[] = ['TASK', 'VENTURE', 'CLIENT', 'STUDIO', 'LIFE', 'BODY']
function Slate({ tasks, today }: { tasks: { id?: number; title: string; tag: Tag; done: boolean; date: string }[]; today: string }) {
  const [v, setV] = useState('')
  const [tag, setTag] = useState<Tag>('TASK')
  const add = (e: React.FormEvent) => {
    e.preventDefault(); if (!v.trim()) return
    db.tasks.add({ title: v.trim(), tag, date: today, done: false, createdAt: Date.now() }); setV('')
  }
  const sorted = [...tasks].sort((a, b) => Number(a.done) - Number(b.done))
  return (
    <div className="card cut">
      <div className="stack">
        {sorted.map((t) => (
          <div key={t.id} className="listrow" style={{ padding: '12px 0' }}>
            <button onClick={() => { vibrate(15); db.tasks.update(t.id!, { done: !t.done, doneAt: t.done ? undefined : Date.now() }) }} className="row" style={{ flex: 1, border: 0, background: 'transparent', padding: 0, textAlign: 'left', gap: 14, minHeight: 32 }} aria-pressed={t.done}>
              <Check on={t.done} />
              <span className="stack" style={{ flex: 1, gap: 3, minWidth: 0 }}>
                <span style={{ fontSize: 16, lineHeight: 1.35, color: t.done ? 'var(--faint)' : 'var(--bone)', textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span>
                <span className="mono" style={{ fontSize: 11, letterSpacing: '.1em', color: t.done ? 'var(--faint)' : TAG_COLOR[t.tag] }}>{t.tag}{t.date < today && !t.done && <span style={{ color: 'var(--orange)' }}> · CARRIED OVER</span>}</span>
              </span>
            </button>
            <button onClick={() => db.tasks.delete(t.id!)} aria-label={`Delete ${t.title}`} style={{ border: 0, background: 'transparent', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={16} color="var(--faint)" /></button>
          </div>
        ))}
        {!tasks.length && <p className="body" style={{ padding: '4px 0 8px' }}>Nothing on the slate yet. Add the two or three things that matter today.</p>}
      </div>
      <form onSubmit={add} className="row" style={{ marginTop: 14, gap: 8 }}>
        <label htmlFor="new-task" style={{ position: 'absolute', left: -9999 }}>New task</label>
        <input id="new-task" className="input" placeholder="Add to today's slate" value={v} onChange={(e) => setV(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value as Tag)} className="input" style={{ width: 'auto', fontFamily: 'var(--mono)', fontSize: 13, padding: '13px 10px' }}>
          {TAGS.map((t) => <option key={t}>{t}</option>)}
        </select>
        <button className="btn light" aria-label="Add task" style={{ width: 50, padding: 0, flexShrink: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
      </form>
    </div>
  )
}

function AgendaCard({ cal, connected, today, now }: { cal: CalCache | null; connected: boolean; today: string; now: Date }) {
  const head = (
    <Art name="calendar" height={104}>
      <div className="row" style={{ position: 'absolute', left: 'var(--card-pad)', bottom: 12, gap: 12, alignItems: 'flex-end' }}>
        <span className="dot" style={{ fontSize: 52, lineHeight: .85, color: 'var(--sand2)' }}>{String(now.getDate()).padStart(2, '0')}</span>
        <span className="stack" style={{ gap: 2 }}><span className="label" style={{ color: 'var(--sand)' }}>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</span><span className="label" style={{ color: 'var(--ochre)' }}>{now.toLocaleDateString('en-GB', { month: 'long' })}</span></span>
      </div>
    </Art>
  )
  if (!connected && !cal) return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }}>
      {head}
      <div style={{ padding: 'var(--card-pad)' }}>
        <p className="body">See your Google Calendar here, in the briefing and in Ask RANGE.</p>
        <a href="#/settings" className="btn sm" style={{ marginTop: 14 }}>Connect calendar<Icon name="arrow" size={16} /></a>
      </div>
    </Tilt>
  )
  const events = cal?.events ?? []
  const list = eventsOn(events, today)
  const upcoming = list.filter((e) => e.allDay || new Date(e.end) > now)
  const done = list.length - upcoming.length
  const next = events.find((e) => (e.allDay ? e.start > today : new Date(e.start) > now) && !list.includes(e))
  const dayName = (e: CalEvent) => new Date(e.allDay ? `${e.start}T12:00:00` : e.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }}>
      {head}
      <div style={{ padding: 'var(--card-pad)', paddingTop: 16 }}>
        {upcoming.length ? (
          <div className="stack" style={{ gap: 2 }}>
            {upcoming.slice(0, 4).map((e, i) => {
              const live = !e.allDay && new Date(e.start) <= now
              return (
                <div key={i} className="row" style={{ gap: 14, alignItems: 'flex-start', padding: '8px 0', borderBottom: i < Math.min(4, upcoming.length) - 1 ? '1px solid var(--line2)' : 0 }}>
                  <span className="mono" style={{ fontSize: 14, width: 58, flexShrink: 0, paddingTop: 1, color: live ? 'var(--fluoro)' : 'var(--sand)', fontWeight: 700 }}>{live ? 'NOW' : eventTime(e)}</span>
                  <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 16, lineHeight: 1.3, fontWeight: 550 }}>{e.title}</span>
                    {e.location && <span className="small">{e.location}</span>}
                  </span>
                </div>
              )
            })}
            {upcoming.length > 4 && <span className="small" style={{ marginTop: 6 }}>+{upcoming.length - 4} more today</span>}
          </div>
        ) : (
          <p className="body">{done ? 'Nothing else on the calendar today.' : 'Nothing on the calendar. The day is yours to direct.'}</p>
        )}
        {next && <div className="small" style={{ marginTop: 12 }}>Next: <span style={{ color: 'var(--sand)' }}>{dayName(next)}{next.allDay ? '' : ` · ${eventTime(next)}`} · {next.title}</span></div>}
        <div className="small" style={{ marginTop: 8, color: 'var(--faint)' }}>{cal ? `Updated ${timeAgo(cal.fetchedAt)} ago` : 'Loading…'}</div>
      </div>
    </Tilt>
  )
}

function OffClock({ feed }: { feed: FeedCache | null }) {
  const items = feed?.items.slice(0, 3) ?? []
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }}>
      <a href="#/interests" style={{ color: 'inherit', display: 'block' }}>
        <Art name="interests" height={96}>
          <div style={{ position: 'absolute', left: 'var(--card-pad)', bottom: 12 }}><Label style={{ color: 'var(--bone)' }}>From what you follow</Label></div>
        </Art>
        <div style={{ padding: 'var(--card-pad)', paddingTop: 8 }}>
          {items.map((it) => (
            <div key={it.link} className="row" style={{ gap: 14, padding: '12px 0', borderBottom: '1px solid var(--line2)', alignItems: 'flex-start' }}>
              {it.image && <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} style={{ width: 72, height: 54, objectFit: 'cover', flexShrink: 0 }} />}
              <span className="stack" style={{ gap: 4 }}>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--fluoro)', letterSpacing: '.08em' }}>{it.topic.toUpperCase()} · {it.source} · {timeAgo(it.date)}</span>
                <span style={{ fontSize: 16, lineHeight: 1.35 }}>{it.title}</span>
              </span>
            </div>
          ))}
          {!items.length && <p className="body" style={{ paddingTop: 8 }}>Headlines from what you follow show up here once you're online.</p>}
          <div className="row" style={{ gap: 8, marginTop: 14, color: 'var(--muted)', fontSize: 15 }}>All interests<Icon name="arrow" size={16} /></div>
        </div>
      </a>
    </Tilt>
  )
}

/** Money on Today: what's safe to spend, the week's envelope, one-tap spends and the kit fund. */
function MoneyCard({ today }: { today: string }) {
  const entries = useLiveQuery(() => db.money.toArray(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const presets = useLiveQuery(() => getPresets(), [])
  const fuliza = useLiveQuery(() => getFuliza(), [])
  const paydays = useLiveQuery(() => getKV<string[]>('paydaysDone', []), [])
  const [toast, show] = useToast()
  if (!entries) return <div className="card" style={{ minHeight: 220 }} />
  const env = envelope(entries, plan?.dailyCap ?? DEFAULT_PLAN.dailyCap, today)
  const kit = potBalance(entries, 'kit')
  const payday = plan ? inPaydayWindow(plan.payday) : null
  const over = env.safe < 0
  const tap = async (p: Preset) => { if (await logPreset(p)) show(`${p.label} · KES ${kes(p.amount)} logged`) }
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }} max={3}>
      <a href="#/money" style={{ color: 'inherit', display: 'block' }}>
        <Art name="kit" height={84}>
          <div style={{ position: 'absolute', left: 'var(--card-pad)', bottom: 12 }}><Label style={{ color: 'var(--bone)' }}>Money · safe to spend today</Label></div>
        </Art>
        <div style={{ padding: 'var(--card-pad)', paddingTop: 14, paddingBottom: 0 }}>
          <div className="row" style={{ alignItems: 'baseline', gap: 8 }}><span className="dot" style={{ fontSize: 44, lineHeight: 1, color: over ? 'var(--red)' : 'var(--fluoro)' }}>{over ? `−${kes(-env.safe)}` : kes(env.safe)}</span><span className="small">{over ? 'over today' : 'KES'}</span></div>
          <div style={{ marginTop: 10 }}><Seg pct={env.pct * 100} h={8} color={envTone(env.pct)} /></div>
          <div className="small" style={{ marginTop: 8 }}>{kes(env.spent)} of {kes(env.weekCap)} this week · kit fund {kes(kit)} of 215,000</div>
          {fuliza && fuliza.owed > 0 && <div className="small" style={{ marginTop: 4, color: 'var(--orange)' }}>Fuliza: KES {kes(fuliza.owed)} owed{fuliza.due ? `, due ${dueText(fuliza.due, today).toLowerCase()}` : ''}</div>}
          {payday && paydays && !paydays.includes(payday) && <div className="small" style={{ marginTop: 4, color: 'var(--fluoro)' }}>Payday: split the salary in Money › Plan</div>}
        </div>
      </a>
      <div style={{ padding: 'var(--card-pad)', paddingTop: 12 }}>
        <div className="chips">
          {(presets ?? DEFAULT_PRESETS).slice(0, 3).map((p) => <button key={p.label} className="chip" onClick={() => tap(p)}>{p.label.toUpperCase()}{p.amount ? ` ${kes(p.amount)}` : ''}</button>)}
          <button className="chip on" onClick={() => openMoneyLog({ mode: 'spend' })}>+ SPEND</button>
        </div>
      </div>
      {toast}
    </Tilt>
  )
}

function Tile({ href, art, title, sub, hot }: { href: string; art: string; title: string; sub: string; hot?: boolean }) {
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }}>
      <a href={href} style={{ color: 'inherit', display: 'block' }}>
        <Art name={art} height={72} />
        <div style={{ padding: '14px 16px 18px' }}>
          <div style={{ fontSize: 17, fontWeight: 650 }}>{title}</div>
          <div className="small" style={{ marginTop: 2, color: hot ? 'var(--fluoro)' : undefined }}>{sub}</div>
        </div>
      </a>
    </Tilt>
  )
}
