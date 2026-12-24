import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV } from '../db'
import { addDays, kes, vibrate, ymd } from '../lib'
import { dayDone, markClose, nextKitFocus, NO_FOCUS, type Focus } from '../day'
import { DEFAULT_PRESETS, getPresets } from '../money'
import { FullHead, LineHead, SwapSheet, WeekTargetsView } from '../ui/day'
import { toast } from '../ui/toast'
import { logPreset, openMoneyLog } from './MoneyLog'

/** One minute at night: what got done, any spends you missed, and tomorrow's one thing. */
export default function EveningClose({ onDone }: { onDone: () => void }) {
  const [now] = useState(() => new Date()), today = ymd(now)
  const done = useLiveQuery(() => dayDone(now), [now])
  const court = useLiveQuery(async () => (await db.court.get(today)) ?? null, [today])
  const presets = useLiveQuery(() => getPresets(), [])
  // Tomorrow starts from what's still open, or the next RANGE Kit step.
  const suggested = useLiveQuery(async () => {
    const f = await getKV<Focus>('focus', NO_FOCUS)
    return f.title ? f : (await nextKitFocus()) ?? NO_FOCUS
  }, [])
  const [picked, setPicked] = useState<Focus | null>(null)
  const [swap, setSwap] = useState(false)
  const next = picked ?? suggested

  const close = async () => {
    vibrate([30, 40, 30])
    if (next?.title) await setKV('focusNext', { title: next.title, tag: next.tag, ref: next.ref, date: ymd(addDays(now, 1)) })
    await markClose(false, today)
    toast('Day closed')
    onDone()
  }
  const day = now.toLocaleDateString('en-GB', { weekday: 'long' })
  return (
    <div className="full rise">
      <FullHead art="/art/review.webp" title={`That’s ${day}`} action={<button className="btn ghost" style={{ height: 44, padding: '0 12px', color: 'var(--bone)' }} onClick={async () => { await markClose(true, today); onDone() }}>Skip</button>} />
      <main className="full-body">
        <p style={{ margin: 0, color: 'var(--muted)' }}>{done?.line ?? ' '}</p>
        {court === null && (
          <section className="stack" style={{ gap: 10 }}>
            <LineHead title="Did you make it to court?" />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => { vibrate(30); db.court.put({ date: today, status: 'went' }) }}>I went</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => db.court.put({ date: today, status: 'skipped' })}>Not today</button>
            </div>
          </section>
        )}
        <section className="stack" style={{ gap: 10 }}>
          <LineHead title="Any spends missing?" note={done && `KES ${kes(done.spentToday)} today`} />
          <div className="chips">
            {(presets ?? DEFAULT_PRESETS).slice(0, 5).map((p) => <button key={p.label} className="chip" style={{ color: 'var(--bone)' }} onClick={() => logPreset(p)}>{p.label}{p.amount ? ` ${kes(p.amount)}` : ''}</button>)}
            <button className="chip" style={{ color: 'var(--bone)' }} onClick={() => openMoneyLog({ mode: 'spend' })}>Something else</button>
          </div>
        </section>
        <section className="stack" style={{ gap: 10 }}>
          <LineHead title="Tomorrow’s one thing" />
          <div className="panel between" style={{ padding: 16 }}>
            <span className="shout" style={{ fontSize: (next?.title.length ?? 0) > 44 ? 17 : 19, lineHeight: 1.12, minWidth: 0, overflowWrap: 'anywhere' }}>{next?.title || 'Nothing picked yet'}</span>
            <button className="btn" style={{ height: 44 }} onClick={() => setSwap(true)}>{next?.title ? 'Swap' : 'Choose'}</button>
          </div>
        </section>
        <WeekTargetsView />
      </main>
      <div className="full-foot"><button className="btn primary lg cut stamp block" onClick={close}>Close the day</button></div>
      {swap && <SwapSheet title="Swap tomorrow’s one thing" current={next?.title ?? ''} onClose={() => setSwap(false)} onPick={setPicked} />}
    </div>
  )
}
