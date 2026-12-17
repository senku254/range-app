import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV, type Tag, KIT_PATH } from '../db'
import { addDays, hhmm, kes, longDate, monthName, notify, shortDate, vibrate, ymd } from '../lib'
import { askRange, localBriefing } from '../ai'
import { eventTime, eventsOn, refreshCalendar, refreshFeeds, DEFAULT_TOPICS, timeAgo, type CalCache, type FeedCache, type CalEvent } from '../online'
import { Check, Icon, Label, Mascot, Seg, TAG_COLOR } from '../ui/bits'

interface FocusRun { startedAt: number; minutes: number; pausedLeft?: number }

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export default function Today({ desktop, onCapture }: { desktop: boolean; onCapture: () => void }) {
  const now = useNow(1000)
  const today = ymd(now)
  const court = useLiveQuery(() => db.court.get(today), [today])
  const courtAll = useLiveQuery(() => db.court.orderBy('date').reverse().limit(60).toArray(), [])
  const tasks = useLiveQuery(() => db.tasks.filter((t) => t.date === today || (!t.done && t.date < today)).toArray(), [today])
  const lock = useLiveQuery(() => getKV('monthlyLock', ''), [])
  const focus = useLiveQuery(() => getKV<{ title: string; tag: Tag }>('focus', { title: '', tag: 'VENTURE' }), [])
  const run = useLiveQuery(() => getKV<FocusRun | null>('focusRun', null), [])
  const minutes = useLiveQuery(() => getKV('focusMinutes', 30), [])
  const courtTime = useLiveQuery(() => getKV('courtTime', '06:00'), [])
  const unsorted = useLiveQuery(() => db.captures.filter((c) => !c.filed).count(), [])
  const kitSaved = useLiveQuery(() => db.money.where('goalId').equals('kit').filter((m) => m.kind === 'saved').toArray().then((r) => r.reduce((a, b) => a + b.amount, 0)), [])
  const cal = useLiveQuery(() => getKV<CalCache | null>('calendarCache', null), [])
  const hasCal = useLiveQuery(() => getKV('calendarUrl', '').then(Boolean), [])
  const feed = useLiveQuery(() => getKV<FeedCache | null>('feedCache', null), [])
  useEffect(() => {
    refreshCalendar()
    getKV('interests', DEFAULT_TOPICS).then((t) => refreshFeeds(t))
  }, [])
  // Sunday and Monday prompt the weekly review; the first three days of a month prompt the monthly one.
  const reviewDue = now.getDate() <= 3 ? `Close out ${monthName(addDays(now, -now.getDate()))}` : now.getDay() === 0 || now.getDay() === 1 ? 'Look back at the week' : null
  const briefing = useBriefing(today, tasks?.length, court?.status, unsorted)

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

  const headline = court?.status === 'went' ? ['Court done.', 'Now one thing.']
    : court?.status === 'skipped' ? ['Rest day.', 'Now one thing.']
    : now.getHours() < 9 ? [`Court at ${courtTime ?? '06:00'}.`, 'Then one thing.']
    : [now.getHours() < 12 ? 'Good morning.' : now.getHours() < 17 ? 'Good afternoon.' : 'Good evening.', 'One thing today.']

  const pad = desktop ? '28px 32px' : '20px 22px'
  const kitPct = (kitSaved ?? 0) / 215000 * 100
  const doneCount = tasks?.filter((t) => t.done).length ?? 0

  return (
    <div style={{ padding: pad, display: 'flex', flexDirection: 'column', gap: desktop ? 24 : 20, maxWidth: 1100 }}>
      <div className="between" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ maxWidth: 640 }}>
          <Label>{desktop ? `${longDate(now)} · Nairobi` : `${shortDate(now)} · ${hhmm(now)}`}</Label>
          <LockChip lock={lock ?? ''} month={monthName(now)} />
          <h1 className="serif" style={{ margin: '16px 0 0', fontSize: desktop ? 56 : 38, lineHeight: 1.04, color: 'var(--sand)' }}>
            {headline[0]} <em style={{ color: 'var(--ochre)' }}>{headline[1]}</em>
          </h1>
          <p style={{ margin: '10px 0 0', fontSize: desktop ? 15 : 14, lineHeight: 1.55, color: 'var(--muted)' }}>{briefing.text}</p>
          {briefing.canAI && <button className="btn ghost sm" style={{ padding: 0, marginTop: 4, color: 'var(--ochre)' }} onClick={briefing.refresh} disabled={briefing.loading}>
            <Icon name="spark" size={14} color="var(--ochre)" />{briefing.loading ? 'Writing your briefing…' : briefing.ai ? 'Refresh briefing' : 'Write it with AI'}</button>}
        </div>
        {desktop && <div className="row" style={{ alignItems: 'flex-end', gap: 18 }}>
          <Mascot h={86} running={running} />
          <div className="dot" style={{ fontSize: 64, lineHeight: .85 }}>{hhmm(now)}</div>
        </div>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fit,minmax(260px,1fr))' : '1fr', gap: desktop ? 16 : 12 }}>
        <FocusCard title={focus?.title ?? ''} tag={focus?.tag ?? 'VENTURE'} mmss={mmss} running={running} paused={!!run && !running && left > 0} onToggle={toggleFocus}
          onReset={() => setKV('focusRun', null)} />
        <AgendaCard cal={cal ?? null} connected={!!hasCal} today={today} now={now} />
        <CourtCard status={court?.status} streak={streak} courtTime={courtTime ?? '06:00'} today={today} />
        <div className="card cut">
          <div className="between"><Label>Kit fund · 2-light kit</Label><a href="#/money" className="label" style={{ color: 'var(--fluoro)' }}>OPEN</a></div>
          <div className="row" style={{ alignItems: 'baseline', gap: 6, marginTop: 8 }}><span className="dot" style={{ fontSize: 34, lineHeight: 1 }}>{kes(kitSaved ?? 0)}</span><span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>/ 215,000</span></div>
          <div style={{ marginTop: 12 }}><Seg pct={kitPct} h={8} /></div>
          <div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 8, letterSpacing: '.08em' }}>{now.getFullYear() < 2027 ? `PLAN STARTS JAN 2027: KES ${kes(KIT_PATH[0])}` : `PLAN FOR ${monthName(now).toUpperCase().slice(0, 3)}: KES ${kes(KIT_PATH[now.getMonth()])}`}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: desktop ? 'minmax(0,1.4fr) minmax(0,1fr)' : '1fr', gap: 24 }}>
        <Slate tasks={tasks ?? []} today={today} doneCount={doneCount} />
        <div className="stack" style={{ gap: 12 }}>
          <button onClick={onCapture} className="card cut row" style={{ border: 0, color: 'inherit', textAlign: 'left' }}>
            <Icon name="plus" color="var(--fluoro)" /><div style={{ flex: 1 }}><div style={{ fontSize: 14 }}>Capture</div><div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 3 }}>Idea, shot, poster, money, voice</div></div>
          </button>
          {!!feed?.items.length && (
            <a href="#/interests" className="card cut" style={{ color: 'inherit', display: 'block' }}>
              <div className="between"><Label>Off the clock</Label><Icon name="arrow" size={16} color="var(--dim)" /></div>
              {feed.items.slice(0, 2).map((it) => (
                <div key={it.link} style={{ marginTop: 10 }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--fluoro)', letterSpacing: '.08em' }}>{it.topic.toUpperCase()} · {it.source.toUpperCase()} · {timeAgo(it.date)}</div>
                  <div style={{ fontSize: 14, lineHeight: 1.35, marginTop: 3 }}>{it.title}</div>
                </div>
              ))}
            </a>
          )}
          <a href="#/review" className="card cut row" style={{ color: 'inherit' }}>
            <Icon name="check" color="var(--fluoro)" /><div style={{ flex: 1 }}><div style={{ fontSize: 14 }}>{reviewDue ? 'Review is due' : 'Review'}</div><div style={{ fontSize: 12, color: reviewDue ? 'var(--fluoro)' : 'var(--dim)', marginTop: 3 }}>{reviewDue ?? 'Week, month and quarter'}</div></div><Icon name="arrow" size={16} color="var(--dim)" />
          </a>
          <a href="#/studio" className="card cut row" style={{ color: 'inherit' }}>
            <Icon name="book" color="var(--ochre)" /><div style={{ flex: 1 }}><div style={{ fontSize: 14 }}>Notebook</div><div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 3 }}>{unsorted ? `${unsorted} unsorted` : 'All sorted'}</div></div><Icon name="arrow" size={16} color="var(--dim)" />
          </a>
        </div>
      </div>
    </div>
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
  if (edit) return (
    <form onSubmit={(e) => { e.preventDefault(); setKV('monthlyLock', v.trim()); setEdit(false) }} className="row" style={{ marginTop: 14, gap: 8 }}>
      <label className="label" htmlFor="lock">{month} lock</label>
      <input id="lock" className="input" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { setKV('monthlyLock', v.trim()); setEdit(false) }} style={{ padding: '8px 10px', fontSize: 13 }} />
    </form>
  )
  return (
    <button onClick={() => setEdit(true)} style={{ marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 8, border: '1px solid #2A2C30', padding: '7px 10px', background: 'transparent', maxWidth: '100%' }} aria-label="Edit monthly lock">
      <span className="label">{month} lock</span><span className="mono" style={{ fontSize: 11, color: 'var(--fluoro)', textTransform: 'uppercase', textAlign: 'left' }}>{lock || 'Tap to set one goal'}</span>
    </button>
  )
}

function FocusCard({ title, tag, mmss, running, paused, onToggle, onReset }: { title: string; tag: string; mmss: string; running: boolean; paused: boolean; onToggle: () => void; onReset: () => void }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(title)
  useEffect(() => setV(title), [title])
  return (
    <div className="cut" style={{ background: 'var(--fluoro)', color: 'var(--carbon)', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="between"><Label color="#0B0B0C" style={{ opacity: .7 }}>One focus · {tag === 'VENTURE' ? 'RANGE Kit' : tag}</Label><span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>{running && <span className="rec" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--red)', marginRight: 6 }} />}{mmss}</span></div>
      {edit ? (
        <form onSubmit={(e) => { e.preventDefault(); setKV('focus', { title: v.trim(), tag }); setEdit(false) }}>
          <label className="label" htmlFor="focus-title" style={{ color: '#0B0B0C' }}>What's the one thing?</label>
          <input id="focus-title" autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { setKV('focus', { title: v.trim(), tag }); setEdit(false) }}
            style={{ width: '100%', marginTop: 6, background: 'rgba(0,0,0,.08)', border: '1px solid rgba(0,0,0,.3)', padding: '10px 12px', fontSize: 16, color: '#0B0B0C', outline: 'none' }} />
        </form>
      ) : (
        <button onClick={() => setEdit(true)} className="shout" style={{ fontSize: 22, lineHeight: 1.1, border: 0, background: 'transparent', padding: 0, textAlign: 'left', color: '#0B0B0C' }} aria-label={`Focus: ${title}. Tap to change`}>{title || 'Tap to set your one focus'}</button>
      )}
      <div className="between" style={{ marginTop: 4 }}>
        <div className="row" style={{ gap: 10 }}>
          {running && <Mascot h={30} color="#0B0B0C" running />}
          <span className="mono" style={{ fontSize: 12 }}>{running ? 'In focus' : paused ? 'Paused' : 'Ready when you are'}</span>
          {paused && <button onClick={onReset} className="mono" style={{ fontSize: 11, border: 0, background: 'transparent', textDecoration: 'underline', color: '#0B0B0C' }}>Reset</button>}
        </div>
        <button onClick={onToggle} className="btn ink stamp"><Icon name={running ? 'pause' : 'play'} size={14} color="var(--fluoro)" sw={2.4} />{running ? 'PAUSE' : paused ? 'RESUME' : 'START'}</button>
      </div>
    </div>
  )
}

function CourtCard({ status, streak, courtTime, today }: { status?: 'went' | 'skipped'; streak: number; courtTime: string; today: string }) {
  const log = (s: 'went' | 'skipped') => { vibrate(30); db.court.put({ date: today, status: s }) }
  return (
    <div className="card cut">
      <div className="between"><Label>Court · {courtTime}</Label><Label color={status === 'went' ? 'var(--fluoro)' : undefined}>{status ? status.toUpperCase() : 'NOT LOGGED'}</Label></div>
      <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 8 }}><span className="dot" style={{ fontSize: 34, lineHeight: 1 }}>{String(streak).padStart(2, '0')}</span><span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>DAY STREAK</span></div>
      {status ? (
        <button onClick={() => db.court.delete(today)} className="mono" style={{ marginTop: 10, fontSize: 11, border: 0, background: 'transparent', color: 'var(--dim)', padding: 0, textDecoration: 'underline' }}>Undo today</button>
      ) : (
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button onClick={() => log('went')} className="btn primary sm" style={{ flex: 1 }}>Went</button>
          <button onClick={() => log('skipped')} className="btn sm" style={{ flex: 1 }}>Skipped</button>
        </div>
      )}
    </div>
  )
}

const TAGS: Tag[] = ['TASK', 'VENTURE', 'CLIENT', 'STUDIO', 'LIFE', 'BODY']
function Slate({ tasks, today, doneCount }: { tasks: { id?: number; title: string; tag: Tag; done: boolean; date: string }[]; today: string; doneCount: number }) {
  const [v, setV] = useState('')
  const [tag, setTag] = useState<Tag>('TASK')
  const add = (e: React.FormEvent) => {
    e.preventDefault(); if (!v.trim()) return
    db.tasks.add({ title: v.trim(), tag, date: today, done: false, createdAt: Date.now() }); setV('')
  }
  const sorted = [...tasks].sort((a, b) => Number(a.done) - Number(b.done))
  return (
    <section>
      <div className="between"><Label>The slate</Label><Label>{doneCount} / {tasks.length}</Label></div>
      <div className="stack" style={{ marginTop: 4 }}>
        {sorted.map((t) => (
          <div key={t.id} className="listrow">
            <button onClick={() => { vibrate(15); db.tasks.update(t.id!, { done: !t.done }) }} className="row" style={{ flex: 1, border: 0, background: 'transparent', padding: 0, textAlign: 'left', gap: 14 }} aria-pressed={t.done}>
              <Check on={t.done} />
              <span style={{ flex: 1, fontSize: 14, opacity: t.done ? .45 : 1, textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}{t.date < today && !t.done && <span className="mono" style={{ fontSize: 10, color: 'var(--orange)', marginLeft: 8 }}>CARRIED</span>}</span>
            </button>
            <span className="mono" style={{ fontSize: 10, letterSpacing: '.12em', color: TAG_COLOR[t.tag] }}>{t.tag}</span>
            <button onClick={() => db.tasks.delete(t.id!)} aria-label={`Delete ${t.title}`} style={{ border: 0, background: 'transparent', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={14} color="var(--dim)" /></button>
          </div>
        ))}
        {!tasks.length && <div style={{ padding: '14px 0', color: 'var(--dim)', fontSize: 14 }}>Nothing on the slate yet. Add the few things that matter today.</div>}
      </div>
      <form onSubmit={add} className="row" style={{ marginTop: 10, gap: 8 }}>
        <label htmlFor="new-task" className="label" style={{ position: 'absolute', left: -9999 }}>New task</label>
        <input id="new-task" className="input" placeholder="Add to today's slate" value={v} onChange={(e) => setV(e.target.value)} style={{ flex: 1 }} />
        <select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value as Tag)} className="input" style={{ width: 'auto', fontFamily: 'var(--mono)', fontSize: 11 }}>
          {TAGS.map((t) => <option key={t}>{t}</option>)}
        </select>
        <button className="btn light" aria-label="Add task" style={{ width: 46, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
      </form>
    </section>
  )
}

function AgendaCard({ cal, connected, today, now }: { cal: CalCache | null; connected: boolean; today: string; now: Date }) {
  if (!connected && !cal) return (
    <a href="#/settings" className="card cut" style={{ color: 'inherit', display: 'block' }}>
      <div className="between"><Label>Calendar</Label><span className="label" style={{ color: 'var(--fluoro)' }}>CONNECT</span></div>
      <p style={{ fontSize: 14, color: 'var(--muted)', margin: '10px 0 0', lineHeight: 1.45 }}>Show your Google Calendar here, in the briefing and in Ask RANGE. One link, set up in Settings.</p>
    </a>
  )
  const events = cal?.events ?? []
  const list = eventsOn(events, today)
  const upcoming = list.filter((e) => e.allDay || new Date(e.end) > now)
  const done = list.length - upcoming.length
  const next = events.find((e) => (e.allDay ? e.start > today : new Date(e.start) > now) && !list.includes(e))
  const dayName = (e: CalEvent) => new Date(e.allDay ? `${e.start}T12:00:00` : e.start).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })
  return (
    <div className="card cut">
      <div className="between"><Label>Calendar · today</Label><span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>{cal ? `UPDATED ${timeAgo(cal.fetchedAt).toUpperCase()}` : 'LOADING'}</span></div>
      {upcoming.length ? (
        <div className="stack" style={{ gap: 8, marginTop: 10 }}>
          {upcoming.slice(0, 4).map((e, i) => {
            const live = !e.allDay && new Date(e.start) <= now
            return (
              <div key={i} className="row" style={{ gap: 12, alignItems: 'baseline' }}>
                <span className="mono" style={{ fontSize: 12, width: 52, flexShrink: 0, color: live ? 'var(--fluoro)' : 'var(--sand)' }}>{live ? 'NOW' : eventTime(e)}</span>
                <span style={{ fontSize: 14, lineHeight: 1.3 }}>{e.title}{e.location && <span style={{ color: 'var(--dim)', fontSize: 12 }}> · {e.location}</span>}</span>
              </div>
            )
          })}
          {upcoming.length > 4 && <span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>+{upcoming.length - 4} MORE TODAY</span>}
        </div>
      ) : (
        <p style={{ fontSize: 14, color: 'var(--muted)', margin: '10px 0 0' }}>{done ? 'Nothing else on the calendar today.' : 'Nothing on the calendar today. The day is yours to direct.'}</p>
      )}
      {next && <div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 10, letterSpacing: '.06em' }}>NEXT · {dayName(next).toUpperCase()} {next.allDay ? '' : eventTime(next)} · {next.title.toUpperCase()}</div>}
    </div>
  )
}
