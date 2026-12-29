import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, getKV, setKV, KIT_PATH } from '../db'
import { addDays, kes, monthName, ymd } from '../lib'
import { assistantError, draftReview } from '../assistant'
import { currentGoal, DEFAULT_PLAN, getPlan, goalToSave, isEveryday, periodMoney, periodMoneyFacts, potBalance, potStatus, potTarget, type PeriodMoney } from '../money'
import { countedDays, setFocus, type FocusDone } from '../day'
import { parseYmd } from '../life'
import { Icon, Seg } from '../ui/bits'
import { PageHero, PageTabs, Section } from '../ui/layout'
import { MonthGoal, WeekTargetsView } from '../ui/day'

type Period = 'week' | 'month' | 'quarter'

type Prompt = [key: string, question: string]
const KPIS: Prompt = ['kpis', 'Community, bookings and savings: on plan or behind?']
const GATES: Prompt = ['gates', 'Which gates are closer, which are stalled?']
// The kit questions only show while RANGE Kit is on. `past` holds questions that were dropped to keep this short:
// they only show for a period where you already answered them.
const cadence = (kitOn: boolean): Record<Period, { sub: string; prompts: Prompt[]; past: Prompt[] }> => ({
  week: {
    sub: 'Five minutes: what moved, and next week’s one thing.',
    prompts: [['moved', 'What moved forward?'], ['next', 'Next week’s one thing']], past: [['stuck', 'What got stuck, and why?']],
  },
  month: {
    sub: 'The plan, the savings and one goal for next month.',
    prompts: [kitOn ? KPIS : ['goals', 'Goals and spending: on plan or behind?'], ['next', 'Next month’s goal']], past: [['stock', 'Stock-outs or gear you had to turn down'], ...(kitOn ? [] : [KPIS])],
  },
  quarter: {
    sub: kitOn ? 'The gates, and what to buy next.' : 'What moved, and what to buy next.',
    prompts: [kitOn ? GATES : ['progress', 'Which goals moved, which stalled?'], ['buy', 'Buying list for next quarter']], past: [['pricing', 'Pricing: anything to change?'], ...(kitOn ? [] : [GATES])],
  },
})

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

async function stats(from: string, to: string, startMs: number, endMs: number, prev: { from: string; to: string }, word: string) {
  const [court, focus, tasks, training, money, jobs, gates, vt, allMoney, pots, bills, counted, kitOn, board] = await Promise.all([
    db.court.where('date').between(from, to, true, true).toArray(),
    db.focus.where('startedAt').between(startMs, endMs, true, true).toArray(),
    db.tasks.where('date').between(from, to, true, true).toArray(),
    db.training.where('date').between(from, to, true, true).toArray(),
    db.money.where('date').between(from, to, true, true).toArray(),
    db.jobs.toArray(),
    db.gates.orderBy('order').toArray(),
    db.ventureTasks.toArray(),
    db.money.toArray(),
    db.goals.orderBy('order').toArray(),
    db.bills.toArray(),
    countedDays(startMs, endMs),
    getKitOn(), db.board.toArray(),
  ])
  const [log, ticked, shots] = await Promise.all([getKV<FocusDone[]>('focusDoneLog', []),
    // By the day it was finished, not the day it was planned for.
    db.tasks.filter((t) => t.done && (t.doneAt ? t.doneAt >= startMs && t.doneAt <= endMs : t.date >= from && t.date <= to)).toArray(),
    db.ideaItems.filter((x) => x.kind === 'SHOT' && !!x.doneAt && x.doneAt >= startMs && x.doneAt <= endMs).toArray()])
  const inside = (at?: number) => !!at && at >= startMs && at <= endMs
  const sum = (k: string) => money.filter((m) => m.kind === k).reduce((a, b) => a + b.amount, 0)
  const cap = (await getPlan())?.dailyCap ?? DEFAULT_PLAN.dailyCap
  // The money side: this period against the one before, habits, pots and tips.
  const pm = periodMoney(allMoney, { from, to, prevFrom: prev.from, prevTo: prev.to, cap, word })
  const kit = pots.find((p) => p.id === 'kit')
  const kitPace = kit ? `KES ${kes(potBalance(allMoney, 'kit'))} of ${kes(potTarget(kit, bills, cap) ?? 0)}. ${potStatus(kit, potBalance(allMoney, 'kit'), potTarget(kit, bills, cap)).text}` : 'No kit fund pot.'
  const goal = currentGoal(pots, allMoney, board), toSave = goal ? goalToSave(goal, board) : null
  const goalPace = kitOn ? `Kit fund: ${kitPace}` : goal ? `${goal.name}: KES ${kes(potBalance(allMoney, goal.id))}${toSave ? ` of ${kes(toSave)}` : ' so far'}.` : 'No goal set.'
  const potNames = Object.fromEntries(pots.map((p) => [p.id, p.name]))
  const days = Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86400000) + 1
  // Days so far, so a week that's still running isn't marked down for days that haven't happened.
  const soFar = Math.min(days, Math.max(1, Math.round((parseYmd(to < ymd() ? to : ymd()).getTime() - parseYmd(from).getTime()) / 86400000) + 1))
  return {
    courtWent: court.filter((c) => c.status === 'went').length,
    soFar,
    focusCount: focus.length,
    focusMin: focus.reduce((a, b) => a + b.minutes, 0),
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    counted: counted.size,
    training: training.length,
    saved: sum('saved'), spent: sum('spent'), earned: sum('earned'),
    everyday: money.filter(isEveryday).reduce((a, b) => a + b.amount, 0), capTotal: cap * days,
    // By name, so a draft can say what was finished and not only how many.
    finished: [...new Set([...jobs.filter((j) => inside(j.doneAt)).map((j) => `${j.title} (delivered)`), ...ticked.map((t) => t.title), ...log.filter((d) => inside(d.at)).map((d) => d.title)])].slice(0, 25),
    shotsGot: shots.length, shotNames: shots.map((x) => x.text.trim()).filter(Boolean).slice(0, 12),
    jobsOpen: jobs.filter((j) => j.stage < 4).length,
    gates,
    next90: { done: vt.filter((t) => t.done).length, total: vt.length },
    pm, goalPace, potNames, kitOn,
  }
}

export default function Review() {
  const [period, setPeriod] = useState<Period>(() => (new Date().getDate() <= 3 ? 'month' : 'week'))
  const [offset, setOffset] = useState(0)
  const r = range(period, offset)
  const p = range(period, offset - 1)
  const from = ymd(r.start), to = ymd(r.end)
  const s = useLiveQuery(() => stats(from, to, r.start.getTime(), addDays(r.end, 1).getTime() - 1, { from: ymd(p.start), to: ymd(p.end) }, period), [from, to, period])
  const notes = useLiveQuery(() => getKV<Record<string, string>>(`review:${r.key}`, {}), [r.key])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [ai, setAi] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [filled, setFilled] = useState(0)
  useEffect(() => { setDraft(notes ?? {}); setSaved(false); setAi(''); setFilled(0) }, [notes, r.key])
  const kitOn = useLiveQuery(() => getKitOn(), []) ?? false
  const c = cadence(kitOn)[period]
  const boxes = [...c.prompts, ...c.past.filter(([k]) => notes?.[k])]

  const save = async () => {
    await setKV(`review:${r.key}`, { ...draft, savedOn: draft.savedOn || ymd() })
    // The forward-looking answer becomes the next focus or lock, so the review feeds Today.
    if (period === 'week' && draft.next?.trim()) await setFocus({ title: draft.next.trim(), tag: 'TASK' })
    if (period === 'month' && draft.next?.trim()) await setKV('monthlyLock', draft.next.trim())
    setSaved(true)
  }
  const writeWithAI = async () => {
    if (!s) return
    setAiBusy(true); setAi('')
    try {
      const facts = `Period ${r.label}. Court ${s.courtWent} of ${s.soFar} days. Other training ${s.training} sessions. Days that counted (10+ minutes on the one thing, or it got finished) ${s.counted} of ${s.soFar}. Focus ${s.focusCount} blocks, ${s.focusMin} min. Tasks ${s.tasksDone}/${s.tasksTotal} done. Moved to goals KES ${kes(s.saved)}, spent ${kes(s.spent)} (everyday ${kes(s.everyday)} against a ${kes(s.capTotal)} cap), earned ${kes(s.earned)}. Jobs open ${s.jobsOpen}.`
      const money = period === 'quarter' ? '' : ` ${periodMoneyFacts(s.pm, (id) => s.potNames[id] ?? id, s.goalPace, period)}`
      const ask = period === 'quarter'
        ? `Draft my ${period} review. "answer": 2 short lines, what slipped and one pattern you notice.`
        : `Draft my ${period} review. "answer": 3 short lines, what slipped, one pattern you notice, and one money tip for next ${period} drawn from the money numbers (name the habit and roughly what changing it saves in KES).`
      const d = await draftReview(`${ask} Base it on these period numbers and the records. Name the actual jobs, tasks, shots and buys. The "next" box, if there is one, is a single specific thing under 60 characters that starts with a verb, because it goes on Today. Finished in this period: ${s.finished.join('; ') || 'nothing logged'}.${s.shotsGot ? ` ${s.shotsGot} shots got${s.shotNames.length ? `: ${s.shotNames.join('; ')}` : ''}.` : ''} ${facts}${money}`, boxes)
      // Only empty boxes are filled: what you've written yourself stays.
      const empty = boxes.filter(([k]) => !draft[k]?.trim() && d.boxes[k])
      setDraft((now) => ({ ...now, ...Object.fromEntries(empty.filter(([k]) => !now[k]?.trim()).map(([k]) => [k, d.boxes[k]])) }))
      setAi(d.text); setFilled(empty.length); setSaved(false)
    } catch (e) { setAi(assistantError(e)) } finally { setAiBusy(false) }
  }

  const planMonth = kitOn && period === 'month' && r.start.getFullYear() === 2027 ? KIT_PATH[r.start.getMonth()] - (r.start.getMonth() ? KIT_PATH[r.start.getMonth() - 1] : 0) : null

  return (
    <>
      <PageHero art="review" title="Look back" sub={c.sub} />
      <PageTabs tabs={[['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter']] as const} value={period} onChange={(p) => { setPeriod(p); setOffset(0) }} label="Review period" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        <div className="between card" style={{ padding: '8px 8px', marginBottom: 'var(--s5)', maxWidth: 560 }}>
          <button className="iconbtn" aria-label="Previous" onClick={() => setOffset(offset - 1)} style={{ transform: 'scaleX(-1)' }}><Icon name="arrow" size={18} /></button>
          <div style={{ fontSize: 17, fontWeight: 650 }}>{r.label}</div>
          <button className="iconbtn" aria-label="Next" disabled={offset >= 0} onClick={() => setOffset(offset + 1)} style={{ opacity: offset >= 0 ? .3 : 1 }}><Icon name="arrow" size={18} /></button>
        </div>
        <div className="grid-12">
          <Section className={period === 'week' && offset === 0 ? 'c7' : 'c12'} title="The numbers">
            {s && (
              <div className="items">
                <Line label="Days that counted" value={`${s.counted} of ${s.soFar}`} note="Ten minutes on the one thing, or finished it" />
                <Line label="Tasks done" value={`${s.tasksDone} of ${s.tasksTotal}`} />
                <Line label="Court and training" value={`${s.courtWent} and ${s.training}`} />
                <Line label="Everyday spending" value={`KES ${kes(s.everyday)}`} note={`of a ${kes(s.capTotal)} cap`} hot={s.everyday > s.capTotal} />
                <Line label="Saved" value={`KES ${kes(s.saved)}`} note={planMonth ? `plan ${kes(planMonth)}` : undefined} />
                {s.earned > 0 && <Line label="Earned" value={`KES ${kes(s.earned)}`} />}
              </div>
            )}
          </Section>
          {period === 'week' && offset === 0 && <div className="c5"><WeekTargetsView /></div>}
          {period === 'month' && offset === 0 && <Section className="c12" title="This month’s goal"><MonthGoal /></Section>}

          {s && s.kitOn && period !== 'week' && (
            <Section className="c5" label={`${s.next90.done} of ${s.next90.total} steps done`} title="RANGE Kit gates">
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

          <Section className="c7" title="Your notes"
            action={<button className="btn sm" onClick={writeWithAI} disabled={aiBusy}><Icon name="spark" size={16} color="var(--ochre)" />{aiBusy ? 'Writing…' : 'Draft with AI'}</button>}>
            <div className="card stack" style={{ gap: 18 }}>
              {ai && <div style={{ fontSize: 16, lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--muted)' }}>{ai}</div>}
              {!!filled && !saved && <p className="small" role="status" style={{ margin: 0 }}>Drafted from your numbers. Change anything you like, then save it.</p>}
              {boxes.map(([k, q]) => (
                <label key={k} className="field">
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{q}</span>
                  <textarea className="input" rows={k === 'next' ? 2 : 3} value={draft[k] ?? ''} onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setSaved(false) }} style={{ width: '100%', resize: 'vertical', lineHeight: 1.5 }} />
                </label>
              ))}
              <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
                <button className="btn primary cut stamp" onClick={save}>{saved ? 'Saved' : 'Save review'}</button>
                {period === 'week' && <span className="small">Next week’s one thing goes straight onto Today.</span>}
                {period === 'month' && <span className="small">Next month’s goal shows on Today.</span>}
              </div>
            </div>
          </Section>
          {s && period !== 'quarter' && (
            <details className="c12 fold">
              <summary>Money in detail<span className="small">Where it went, habits and tips</span></summary>
              <div className="grid-12"><MoneyReview pm={s.pm} goalPace={s.goalPace} names={s.potNames} word={period} /></div>
            </details>
          )}
        </div>
      </div>
    </>
  )
}

const Line = ({ label, value, note, hot }: { label: string; value: string; note?: string; hot?: boolean }) => (
  <div className="item"><span className="t">{label}{note && <span className="small" style={{ display: 'block' }}>{note}</span>}</span><span className="num" style={{ fontWeight: 700, color: hot ? '#FF9A52' : undefined }}>{value}</span></div>
)

/** The money side of the week or month: where it went against last time, habits, goals and tips. */
function MoneyReview({ pm, goalPace, names, word }: { pm: PeriodMoney; goalPace: string; names: Record<string, string>; word: Period }) {
  const into = pm.intoPots.reduce((a, b) => a + b.amount, 0)
  const top = pm.cats.slice(0, 7)
  const max = Math.max(1, ...top.map((c) => Math.max(c.amount, c.prev)))
  return (
    <>
      <Section className="c7" label={`Last ${word} in grey`} title="Where it went">
        <div className="card rows">
          {top.map((c) => {
            const d = c.amount - c.prev
            return (
              <div key={c.cat} className="kv" style={{ display: 'block' }}>
                <div className="between" style={{ gap: 10 }}>
                  <span style={{ fontSize: 16 }}>{c.cat}</span>
                  <span className="row" style={{ gap: 10, alignItems: 'baseline' }}>
                    {c.prev > 0 && d !== 0 && <span className="small" style={{ color: d > 0 ? 'var(--orange)' : 'var(--dim)' }}>{d > 0 ? '+' : '−'}{kes(Math.abs(d))}</span>}
                    <span className="mono">{kes(c.amount)}</span>
                  </span>
                </div>
                <div style={{ position: 'relative', height: 6, marginTop: 8, background: 'var(--line)' }}>
                  <div style={{ position: 'absolute', inset: 0, width: `${c.prev / max * 100}%`, background: '#62666D' }} />
                  <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${c.amount / max * 100}%`, background: 'var(--bone)', opacity: .85, height: 3 }} />
                </div>
              </div>
            )
          })}
          {!top.length && <p className="empty">Nothing logged this {word} yet.</p>}
        </div>
      </Section>

      <Section className="c5" label="Money" title="Tendencies">
        <div className="card rows">
          <div className="kv"><span style={{ fontSize: 16 }}>Days under the cap</span><span className="mono" style={{ color: pm.over ? 'var(--orange)' : 'var(--bone)' }}>{pm.under} of {pm.days}</span></div>
          {!!pm.heaviest?.amount && <div className="kv"><span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>Heaviest day</span><span className="small">{parseYmd(pm.heaviest.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}{pm.heaviest.top ? ` · mostly ${pm.heaviest.top.toLowerCase()}` : ''}</span></span><span className="mono">{kes(pm.heaviest.amount)}</span></div>}
          {pm.habits.slice(0, 4).map((h) => (
            <div key={h.key} className="kv"><span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>{h.key} <span className="small">× {h.n}</span></span>{h.extra > 0 && <span className="small" style={{ color: 'var(--orange)' }}>KES {kes(h.extra)} more than the cheaper option</span>}</span><span className="mono">{kes(h.total)}</span></div>
          ))}
          {pm.fees > 0 && <div className="kv"><span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>Fees</span>{pm.fulizaFees > 0 && <span className="small">KES {kes(pm.fulizaFees)} of it Fuliza</span>}</span><span className="mono">{kes(pm.fees)}</span></div>}
          <div className="kv"><span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>Into goals</span><span className="small">{pm.intoPots.length ? pm.intoPots.map((p) => `${names[p.goalId] ?? p.goalId} ${kes(p.amount)}`).join(' · ') : 'Nothing moved yet'}{pm.sweep ? ` · Sunday leftovers ${kes(pm.sweep)}` : ''}</span></span><span className="mono">{kes(into)}</span></div>
          <div className="kv" style={{ display: 'block' }}><div style={{ fontSize: 16 }}>Current goal</div><div className="small" style={{ marginTop: 2 }}>{goalPace}</div></div>
        </div>
      </Section>

      <Section className="c12" label={`From your own numbers`} title={`Tips for next ${word}`}>
        <div className="card">
          {pm.tips.length ? (
            <ol style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 10 }}>
              {pm.tips.map((t) => <li key={t} style={{ fontSize: 16, lineHeight: 1.5 }}>{t}</li>)}
            </ol>
          ) : <p className="empty">Log a few days of spending and tips show up here: what the Uber bodas cost over the matatu, snacks, fees and where you went over the cap.</p>}
        </div>
      </Section>
    </>
  )
}
