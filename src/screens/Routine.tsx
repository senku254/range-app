import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { openAssistant } from '../assistant'
import { db, type Routine, type Save } from '../db'
import { addDays, vibrate, ymd } from '../lib'
import { shortDay } from '../life'
import { answerOffer, currentRoutine, doneThisWeek, drillName, drills, ENOUGH, logSession, makeOffer, nextSession, openOffer, resumeRoutine, sessionMinutes, setDay, stepsOf, weekday } from '../routine'
import { Check, Icon } from '../ui/bits'
import { Section } from '../ui/layout'
import { toast } from '../ui/toast'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const BUILD = 'Build me a routine from my saved drills'

/**
 * RANGE's suggestion from what you've saved: a routine once there are five drills, or one new drill to try.
 * Once a week at most, and only after something new was read. Today shows it on the day it's made; You keeps it until you answer.
 */
export function DrillOffer({ today }: { today?: string }) {
  useEffect(() => { void makeOffer() }, [today])
  const o = useLiveQuery(() => openOffer(), [today])
  if (!o || (today && ymd(new Date(o.at)) !== today)) return null
  const name = 'drill' in o ? drillName(o.drill) : ''
  const tomorrow = async () => {
    const id = await db.tasks.add({ title: `Try the drill: ${name}`, tag: 'TASK', date: ymd(addDays(new Date(), 1)), done: false, createdAt: Date.now() })
    await answerOffer('yes'); vibrate([20, 30, 20])
    toast('On tomorrow’s list', async () => { await db.tasks.delete(id); await answerOffer() })
  }
  const no = async () => { await answerOffer('no'); toast('RANGE won’t ask again until you’ve saved more drills', () => answerOffer()) }
  return (
    <section className="panel stack" style={{ padding: 16, gap: 12 }} aria-label="From your saves">
      <span className="stack" style={{ gap: 4 }}>
        <b style={{ fontSize: 17, lineHeight: 1.3 }}>{'count' in o ? `You’ve saved ${o.count} drills with steps` : name}</b>
        <span className="small">{'count' in o ? 'That’s enough for a routine: three short sessions a week, built only from your saves.' : 'A drill you saved and haven’t tried yet.'}</span>
      </span>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {'count' in o ? <button className="btn sm light" onClick={() => openAssistant(BUILD)}>See a routine</button> : <button className="btn sm light" onClick={tomorrow}>Add to tomorrow</button>}
        <button className="btn sm" onClick={no}>Not now</button>
      </div>
    </section>
  )
}

/** You, under Training: the routine you follow, or how far you are from having enough drills for one. */
export function RoutineSection() {
  const today = ymd()
  const all = useLiveQuery(() => drills(), [])
  // null = none; undefined only while loading
  const now = useLiveQuery(async () => (await currentRoutine()) ?? null, [])
  const done = useLiveQuery(async () => now ? await doneThisWeek(now, today) : new Set<number>(), [now, today])
  const before = useLiveQuery(() => db.routines.orderBy('createdAt').reverse().filter((r) => !!r.endedAt).toArray(), [])
  const offer = useLiveQuery(() => openOffer(), [])
  useEffect(() => { void makeOffer() }, [today])
  if (now === undefined || !all || !done || !before) return null
  if (!now && !all.length && !before.length) return null
  const stop = async () => { await db.routines.update(now!.id!, { endedAt: Date.now() }); toast('Stopped. It’s under Earlier routines.', () => db.routines.update(now!.id!, { endedAt: undefined })) }
  const n = all.length
  return (
    <Section title="Your routine" action={now ? <button className="textbtn" onClick={() => openAssistant('Change my training routine')}>Change it</button> : undefined}>
      <div className="stack" style={{ gap: 16 }}>
        {now ? <Sessions r={now} done={done} today={today} saves={all} />
          : offer?.kind !== 'routine' && <div className="card stack" style={{ gap: 12 }}>
              <p className="body" style={{ margin: 0 }}>{n >= ENOUGH ? `You have ${n} drills with steps, enough for three short sessions a week.` : n ? `${n} of ${ENOUGH} drills with steps. At ${ENOUGH}, RANGE can build you a routine from them.` : `Save ${ENOUGH} basketball drills and RANGE can build you a routine from them.`}</p>
              {n >= ENOUGH && <button className="btn sm light" style={{ alignSelf: 'flex-start' }} onClick={() => openAssistant(BUILD)}>Build a routine</button>}
            </div>}
        {offer && <DrillOffer />}
        {(now || !!before.length) && <div className="stack" style={{ gap: 0 }}>
          {now && <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} onClick={stop}>Stop this routine</button>}
          {!!before.length && <Earlier list={before} />}
        </div>}
      </div>
    </Section>
  )
}

function Sessions({ r, done, today, saves }: { r: Routine; done: Set<number>; today: string; saves: Save[] }) {
  const next = nextSession(r, done, today)
  const [open, setOpen] = useState<number | null | undefined>(undefined)
  const shown = open === undefined ? next : open
  const log = async (i: number) => {
    const undo = await logSession(r, i, today)
    vibrate([30, 40, 30]); setOpen(undefined); toast(`${r.sessions[i].name} logged, ${sessionMinutes(r.sessions[i])} min`, undo)
  }
  return (
    <div className="card">
      <b style={{ fontSize: 17, lineHeight: 1.3 }}>{r.title}</b>
      <div className="rows" style={{ marginTop: 6 }}>
        {r.sessions.map((s, i) => {
          const is = done.has(i), on = shown === i
          return (
            <div key={i} style={{ padding: '4px 0' }}>
              <button className="row" aria-expanded={on} onClick={() => setOpen(on ? null : i)} style={{ width: '100%', minHeight: 56, gap: 14, padding: '6px 0', border: 0, background: 'transparent', color: 'inherit', textAlign: 'left' }}>
                <Check on={is} />
                <span className="stack" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <span style={{ fontSize: 16, fontWeight: 600, overflowWrap: 'anywhere' }}>{s.name}</span>
                  <span className="small">{[`${sessionMinutes(s)} min`, s.day === undefined ? '' : s.day === weekday(today) ? 'today' : DAYS[s.day], is ? 'done this week' : i === next ? 'next' : ''].filter(Boolean).join(', ')}</span>
                </span>
                <span aria-hidden="true" style={{ transform: `rotate(${on ? -90 : 90}deg)`, transition: 'transform .2s', display: 'flex' }}><Icon name="arrow" size={16} color="var(--dim)" /></span>
              </button>
              {on && <div className="stack" style={{ gap: 18, padding: '6px 0 16px' }}>
                {s.drills.map((d, k) => <Drill key={k} d={d} save={saves.find((x) => x.id === d.save)} />)}
                <div className="field"><span className="label">Which day?</span>
                  <div className="row" style={{ gap: 4 }} role="group" aria-label={`Day for ${s.name}`}>{DAYS.map((d, k) => <button key={d} className={`chip${s.day === k ? ' on' : ''}`} style={{ flex: 1, minWidth: 0, padding: 0 }} aria-pressed={s.day === k} aria-label={d} onClick={() => { setOpen(i); void setDay(r, i, k) }}>{d.slice(0, 1)}</button>)}</div>
                </div>
                {!is && <button className="btn light" onClick={() => log(i)}>Log it as done</button>}
              </div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Drill({ d, save }: { d: Routine['sessions'][number]['drills'][number]; save?: Save }) {
  const steps = save ? stepsOf(save) : []
  return (
    <div>
      <div className="between" style={{ gap: 12, alignItems: 'baseline' }}><b style={{ fontSize: 16, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{save ? drillName(save) : d.title}</b><span className="small" style={{ flex: 'none' }}>{d.minutes} min</span></div>
      {steps.length ? <ol className="steps">{steps.map((t, i) => <li key={i}>{t}</li>)}</ol> : <p className="small" style={{ margin: '4px 0 0' }}>{save ? 'Its steps were taken off in your library.' : 'No longer in your library.'}</p>}
      {save && <a className="textbtn quiet" href={save.url || '#/studio/skills'} {...(save.url ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{save.url ? 'Watch it' : 'See it in your library'}</a>}
    </div>
  )
}

function Earlier({ list }: { list: Routine[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} aria-expanded={open} onClick={() => setOpen(!open)}>Earlier routines ({list.length})</button>
      {open && <div className="rows">{list.map((r) => (
        <div key={r.id} className="row-item">
          <div style={{ flex: 1, minWidth: 0 }}><div className="t">{r.title}</div><div className="s">{r.sessions.map((s) => s.name).join(', ')}. Stopped {shortDay(ymd(new Date(r.endedAt!)))}</div></div>
          <button className="btn sm" onClick={async () => { await resumeRoutine(r.id!); toast('This is your routine now') }}>Use again</button>
          <button className="iconbtn" aria-label={`Delete the routine ${r.title}`} onClick={async () => { await db.routines.delete(r.id!); toast('Routine deleted', () => db.routines.put(r)) }}><Icon name="trash" size={16} /></button>
        </div>
      ))}</div>}
    </>
  )
}
