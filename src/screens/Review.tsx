import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV, KIT_PATH } from '../db'
import { addDays, kes, monthName, ymd } from '../lib'
import { askRange, aiErrorText } from '../ai'
import { DEFAULT_PLAN, getPlan, isEveryday } from '../money'
import { parseYmd } from '../life'
import { Icon, Seg } from '../ui/bits'
import { PageHero, PageTabs, Section, Stat } from '../ui/layout'

type Period = 'week' | 'month' | 'quarter'

// Mirrors the RANGE Kit plan's review cadence.
const CADENCE: Record<Period, { title: string; checks: string; prompts: [string, string][] }> = {
  week: {
    title: 'The week.',
    checks: 'Bookings · cash',
    prompts: [['moved', 'What moved forward?'], ['stuck', 'What got stuck, and why?'], ['next', "Next week's one thing"]],
  },
  month: {
    title: 'The month.',
    checks: 'KPIs · savings · stock-outs',
    prompts: [['kpis', 'Community, bookings and savings: on plan or behind?'], ['stock', 'Stock-outs or gear you had to turn down'], ['next', "Next month's lock"]],
  },
  quarter: {
    title: 'The quarter.',
    checks: 'Gates · pricing · buying list',
    prompts: [['gates', 'Which gates are closer, which are stalled?'], ['pricing', 'Pricing: anything to change?'], ['buy', 'Buying list for next quarter']],
  },
}

function range(period: Period, offset: number, now = new Date()) {
  if (period === 'week') {
    const monday = addDays(now, -((now.getDay() + 6) % 7) + offset * 7)
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate())
    const end = addDays(start, 6)
    const fmt = (d: Date) => d.toLocaleDateString('en-KE', { day: '2-digit', month: 'short' })
    return { start, end, key: `week:${ymd(start)}`, label: `${fmt(start)} – ${fmt(end)}` }
  }
  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0)
    return { start, end, key: `month:${ymd(start).slice(0, 7)}`, label: `${monthName(start)} ${start.getFullYear()}` }
  }
  const q = Math.floor(now.getMonth() / 3) + offset
  const start = new Date(now.getFullYear(), q * 3, 1)
  const end = new Date(start.getFullYear(), start.getMonth() + 3, 0)
  return { start, end, key: `quarter:${start.getFullYear()}-Q${Math.floor(start.getMonth() / 3) + 1}`, label: `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()}` }
}

async function stats(from: string, to: string, startMs: number, endMs: number) {
  const inR = (d: string) => d >= from && d <= to
  const [court, focus, tasks, caps, money, jobs, gates, vt] = await Promise.all([
    db.court.where('date').between(from, to, true, true).toArray(),
    db.focus.where('startedAt').between(startMs, endMs, true, true).toArray(),
    db.tasks.where('date').between(from, to, true, true).toArray(),
    db.captures.where('createdAt').between(startMs, endMs, true, true).toArray(),
    db.money.where('date').between(from, to, true, true).toArray(),
    db.jobs.toArray(),
    db.gates.orderBy('order').toArray(),
    db.ventureTasks.toArray(),
  ])
  const sum = (k: string) => money.filter((m) => m.kind === k).reduce((a, b) => a + b.amount, 0)
  const cap = (await getPlan())?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const days = Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86400000) + 1
  let weekdays = 0
  for (let d = new Date(startMs); ymd(d) <= to && d.getTime() <= Date.now(); d = addDays(d, 1)) if (d.getDay() % 6 !== 0) weekdays++
  return {
    courtWent: court.filter((c) => c.status === 'went').length,
    weekdays,
    focusCount: focus.length,
    focusMin: focus.reduce((a, b) => a + b.minutes, 0),
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    captures: caps.length,
    unsorted: caps.filter((c) => !c.filed).length,
    saved: sum('saved'), spent: sum('spent'), earned: sum('earned'),
    everyday: money.filter(isEveryday).reduce((a, b) => a + b.amount, 0), capTotal: cap * days,
    jobsOpen: jobs.filter((j) => j.stage < 4).length,
    jobsDue: jobs.filter((j) => j.stage < 4 && j.due && inR(j.due)).length,
    gates,
    next90: { done: vt.filter((t) => t.done).length, total: vt.length },
  }
}

export default function Review() {
  const [period, setPeriod] = useState<Period>(() => (new Date().getDate() <= 3 ? 'month' : 'week'))
  const [offset, setOffset] = useState(0)
  const r = range(period, offset)
  const from = ymd(r.start), to = ymd(r.end)
  const s = useLiveQuery(() => stats(from, to, r.start.getTime(), addDays(r.end, 1).getTime() - 1), [from, to])
  const notes = useLiveQuery(() => getKV<Record<string, string>>(`review:${r.key}`, {}), [r.key])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [ai, setAi] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  useEffect(() => { setDraft(notes ?? {}); setSaved(false); setAi('') }, [notes, r.key])
  const c = CADENCE[period]

  const save = async () => {
    await setKV(`review:${r.key}`, { ...draft, savedOn: draft.savedOn || ymd() })
    // The forward-looking answer becomes the next focus or lock, so the review feeds Today.
    if (period === 'week' && draft.next?.trim()) await setKV('focus', { title: draft.next.trim(), tag: 'VENTURE' })
    if (period === 'month' && draft.next?.trim()) await setKV('monthlyLock', draft.next.trim())
    setSaved(true)
  }
  const writeWithAI = async () => {
    if (!s) return
    setAiBusy(true); setAi('')
    try {
      const facts = `Period ${r.label}. Court ${s.courtWent}/${s.weekdays} weekdays. Focus ${s.focusCount} blocks, ${s.focusMin} min. Slate ${s.tasksDone}/${s.tasksTotal} done. Captures ${s.captures} (${s.unsorted} unsorted). Moved to pots KES ${kes(s.saved)}, spent ${kes(s.spent)} (everyday ${kes(s.everyday)} against a ${kes(s.capTotal)} cap), earned ${kes(s.earned)}. Jobs open ${s.jobsOpen}.`
      setAi(await askRange(`Write my ${period} review in 4 short lines: what went well, what slipped, one pattern you notice, and one concrete thing for next ${period}. Base it on these period numbers and the records. ${facts}`))
    } catch (e) { setAi(aiErrorText(e)) } finally { setAiBusy(false) }
  }

  const planMonth = period === 'month' && r.start.getFullYear() === 2027 ? KIT_PATH[r.start.getMonth()] - (r.start.getMonth() ? KIT_PATH[r.start.getMonth() - 1] : 0) : null

  return (
    <>
      <PageHero art="review" outline={period.toUpperCase()} kicker={<>Review · {c.checks}</>}
        title={<>Look back. <em style={{ color: 'var(--fluoro)' }}>{c.title}</em></>}
        sub={period === 'week' ? "Ten minutes. What moved, what stuck, and next week's one thing." : period === 'month' ? 'Check the plan, the savings and the lock for next month.' : 'Gates, pricing and what to buy next.'} />
      <PageTabs tabs={[['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter']] as const} value={period} onChange={(p) => { setPeriod(p); setOffset(0) }} label="Review period" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        <div className="between card" style={{ padding: '8px 8px', marginBottom: 'var(--s5)', maxWidth: 560 }}>
          <button className="iconbtn" aria-label="Previous" onClick={() => setOffset(offset - 1)} style={{ transform: 'scaleX(-1)' }}><Icon name="arrow" size={18} /></button>
          <div style={{ fontSize: 17, fontWeight: 650 }}>{r.label}{offset === 0 && <span className="pill" style={{ marginLeft: 10, height: 24 }}>Now</span>}</div>
          <button className="iconbtn" aria-label="Next" disabled={offset >= 0} onClick={() => setOffset(offset + 1)} style={{ opacity: offset >= 0 ? .3 : 1 }}><Icon name="arrow" size={18} /></button>
        </div>
        <div className="grid-12">
          <Section className="c12" label="This period" title="The numbers">
            {s && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(46%,190px),1fr))', gap: 'var(--gap)' }}>
                <Stat label="Court" value={`${s.courtWent}`} of={`of ${s.weekdays} weekdays`} pct={s.weekdays ? s.courtWent / s.weekdays : 0} />
                <Stat label="Focus" value={`${s.focusCount}`} of={`blocks · ${Math.round(s.focusMin / 6) / 10} h`} />
                <Stat label="Slate" value={`${s.tasksDone}`} of={`of ${s.tasksTotal} done`} pct={s.tasksTotal ? s.tasksDone / s.tasksTotal : 0} />
                <Stat label="Captures" value={`${s.captures}`} of={s.unsorted ? `${s.unsorted} unsorted` : 'all sorted'} />
                <Stat label="Saved" value={kes(s.saved)} of={planMonth ? `plan ${kes(planMonth)} KES` : 'KES'} pct={planMonth ? s.saved / planMonth : undefined} hi />
                <Stat label="Earned" value={kes(s.earned)} of="KES" />
                <Stat label="Everyday spending" value={kes(s.everyday)} of={`of a ${kes(s.capTotal)} cap · ${kes(s.spent)} spent in all`} pct={s.everyday / s.capTotal} />
                <Stat label="Jobs" value={`${s.jobsOpen}`} of={s.jobsDue ? `open · ${s.jobsDue} due` : 'open'} />
              </div>
            )}
          </Section>

          {s && period !== 'week' && (
            <Section className="c5" label={`Next 90 days · ${s.next90.done} of ${s.next90.total} done`} title="RANGE Kit gates">
              <div className="card">
                {s.gates.map((g, i) => (
                  <div key={g.id} style={{ marginTop: i ? 18 : 0 }}>
                    <div className="between" style={{ fontSize: 16 }}><span>{g.label}</span><span className="mono">{g.value} / {g.target}</span></div>
                    <div style={{ marginTop: 8 }}><Seg pct={g.target ? g.value / g.target * 100 : 0} h={6} /></div>
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section className={period !== 'week' ? 'c7' : 'c8'} label="Three questions" title="Your notes"
            action={<button className="btn sm" onClick={writeWithAI} disabled={aiBusy}><Icon name="spark" size={16} color="var(--ochre)" />{aiBusy ? 'Writing…' : 'Draft with AI'}</button>}>
            <div className="card stack" style={{ gap: 18 }}>
              {ai && <div style={{ fontSize: 16, lineHeight: 1.6, whiteSpace: 'pre-wrap', borderLeft: '3px solid var(--fluoro)', paddingLeft: 16, color: 'var(--muted)' }}>{ai}</div>}
              {c.prompts.map(([k, q]) => (
                <label key={k} className="field">
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{q}</span>
                  <textarea className="input" rows={k === 'next' ? 2 : 3} value={draft[k] ?? ''} onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setSaved(false) }} style={{ width: '100%', resize: 'vertical', lineHeight: 1.5 }} />
                </label>
              ))}
              <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
                <button className="btn primary cut stamp" onClick={save}>{saved ? 'Saved' : 'Save review'}</button>
                {period === 'week' && <span className="small">Next week's one thing becomes your focus on Today.</span>}
                {period === 'month' && <span className="small">Next month's lock goes on Today.</span>}
              </div>
            </div>
          </Section>
        </div>
      </div>
    </>
  )
}

