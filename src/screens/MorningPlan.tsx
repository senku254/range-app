import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV } from '../db'
import { addDays, vibrate, ymd } from '../lib'
import { ASK_AFTER, leftovers, markPlan, nextMonday, NO_FOCUS, planLine, setFocus, settleFocus, settleLeftovers, type Focus, type Leftover, type LeftoverChoice, type RefKind } from '../day'
import { parseYmd } from '../life'
import { refreshCalendar } from '../online'
import { FullHead, LineHead, SwapSheet } from '../ui/day'

/** Why RANGE suggested it, when the pick wasn't yours. */
const WHY: Record<RefKind, string> = { job: 'Nearest job', task: 'On today’s list', idea: 'An idea you’re working on', errand: 'Errand', kit: 'Next RANGE Kit step' }

/** One minute in the morning: what's left over, and the one thing. Nothing changes until you tap Start the day. */
export default function MorningPlan({ onDone }: { onDone: () => void }) {
  const [now] = useState(() => new Date()), today = ymd(now)
  const line = useLiveQuery(() => planLine(), [])
  const left = useLiveQuery(() => leftovers(today), [today])
  const court = useLiveQuery(async () => (await db.court.get(today)) ?? null, [today])
  const focus = useLiveQuery(() => getKV<Focus>('focus', NO_FOCUS), [])
  const [picks, setPicks] = useState<Record<string, LeftoverChoice | undefined>>({})
  const [swap, setSwap] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { settleFocus(today); refreshCalendar() }, [today])

  const start = async () => {
    setBusy(true)
    vibrate([30, 40, 30])
    await settleLeftovers(left ?? [], picks, today)
    await markPlan(false, today)
    onDone()
  }
  const day = now.toLocaleDateString('en-GB', { weekday: 'long' })
  return (
    <div className="full rise">
      <FullHead art="/art/hero.webp" title={`Plan your ${day}`} action={<button className="btn ghost" style={{ height: 44, padding: '0 12px', color: 'var(--bone)' }} onClick={async () => { await markPlan(true, today); onDone() }}>Skip</button>} />
      <main className="full-body">
        <p style={{ margin: 0, color: 'var(--muted)' }}>{line ?? ' '}</p>
        {court === null && (
          <section className="stack" style={{ gap: 10 }}>
            <LineHead title="Court this morning?" />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => { vibrate(30); db.court.put({ date: today, status: 'went' }) }}>I went</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => db.court.put({ date: today, status: 'skipped' })}>Skipped it</button>
            </div>
          </section>
        )}
        {!!left?.length && (
          <section>
            <LineHead title="Left over" note={`${left.length} task${left.length > 1 ? 's' : ''}`} />
            <div className="items">{left.map((l) => <Leftover key={l.key} l={l} today={today} pick={picks[l.key]} onPick={(c) => setPicks({ ...picks, [l.key]: c })} />)}</div>
          </section>
        )}
        <section className="stack" style={{ gap: 10 }}>
          <LineHead title="Your one thing" note={focus?.auto && focus.ref ? WHY[focus.ref.kind] : undefined} />
          <div className="panel between" style={{ padding: 16 }}>
            <span className="shout" style={{ fontSize: (focus?.title.length ?? 0) > 44 ? 17 : 20, lineHeight: 1.12, minWidth: 0, overflowWrap: 'anywhere' }}>{focus?.title || 'Nothing picked yet'}</span>
            <button className="btn" style={{ height: 44 }} onClick={() => setSwap(true)}>{focus?.title ? 'Swap' : 'Choose'}</button>
          </div>
        </section>
      </main>
      <div className="full-foot"><button className="btn primary lg cut stamp block" disabled={busy || !left} onClick={start}>Start the day</button></div>
      {swap && <SwapSheet title="Swap the one thing" current={focus?.title ?? ''} onClose={() => setSwap(false)} onPick={setFocus} />}
    </div>
  )
}

/** One leftover with three ways out. After three rollovers RANGE stops assuming and asks. */
function Leftover({ l, today, pick, onPick }: { l: Leftover; today: string; pick?: LeftoverChoice; onPick: (c: LeftoverChoice) => void }) {
  const ask = l.rolls >= ASK_AFTER
  const on = pick?.do ?? (ask ? undefined : 'today')
  const tomorrow = ymd(addDays(parseYmd(today), 1)), monday = nextMonday(today)
  const btn = (k: LeftoverChoice['do'], label: string) => <button className={`btn${on === k ? ' on' : ''}`} aria-pressed={on === k} onClick={() => { vibrate(10); onPick(k === 'later' ? { do: 'later', date: tomorrow } : { do: k }) }}>{label}</button>
  return (
    <div className="stack" style={{ gap: 8, padding: '10px 0' }} role="group" aria-label={l.title}>
      <div className="line-head"><span style={{ fontSize: 16, fontWeight: 600, color: 'var(--bone)', textAlign: 'left' }}>{l.title}</span><span style={ask ? { color: '#FF9A52' } : undefined}>{l.rolls <= 1 ? 'From yesterday' : `Rolled over ${l.rolls} times`}</span></div>
      <div className="thirds">{btn('today', ask ? 'Do it' : 'Today')}{btn('later', ask ? 'Move' : 'Later')}{btn('delete', 'Delete')}</div>
      {pick?.do === 'later' && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className={`chip${pick.date === tomorrow ? ' on' : ''}`} onClick={() => onPick({ do: 'later', date: tomorrow })}>Tomorrow</button>
          {monday !== tomorrow && <button className={`chip${pick.date === monday ? ' on' : ''}`} onClick={() => onPick({ do: 'later', date: monday })}>Monday</button>}
          <input type="date" className="input" style={{ width: 'auto', flex: 1, minHeight: 44, padding: '0 12px' }} aria-label={`Move ${l.title} to`} min={tomorrow} value={pick.date} onChange={(e) => e.target.value && onPick({ do: 'later', date: e.target.value })} />
        </div>
      )}
      {pick?.do === 'delete' && <span className="small">Goes when you start the day.</span>}
    </div>
  )
}
