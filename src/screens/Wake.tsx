import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV } from '../db'
import { addDays, hhmm, minutesUntil, shortDate, vibrate, ymd } from '../lib'
import { Label, Mascot, Wordmark } from '../ui/bits'
import { useNow } from './Today'
import { go } from '../App'

export default function Wake() {
  const now = useNow(1000)
  const courtTime = useLiveQuery(() => getKV('courtTime', '06:00'), []) ?? '06:00'
  const week = useLiveQuery(async () => {
    const monday = addDays(now, -((now.getDay() + 6) % 7))
    const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(monday, i)))
    const rows = await db.court.bulkGet(days)
    return days.map((d, i) => ({ d, label: 'MTWTFSS'[i], status: rows[i]?.status }))
  }, [ymd(now)])
  const mins = minutesUntil(courtTime, now)
  const log = async (s: 'went' | 'skipped') => { vibrate(s === 'went' ? [40, 60, 40] : 20); await db.court.put({ date: ymd(now), status: s }); go('today') }
  const today = ymd(now)

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden', maxWidth: 560, margin: '0 auto' }}>
      <div className="grain" />
      <div aria-hidden="true" className="shout" style={{ position: 'absolute', left: -30, top: 150, fontSize: 150, lineHeight: .85, color: 'transparent', WebkitTextStroke: '1px #24262A', whiteSpace: 'nowrap' }}>RUN IT<br />RUN IT</div>
      <div className="between" style={{ padding: 'calc(18px + var(--safe-t)) 22px 0', position: 'relative' }}>
        <Wordmark /><Label>{shortDate(now)}</Label>
      </div>
      <div style={{ position: 'relative', height: 'min(330px,38dvh)', marginTop: 10 }}>
        <div aria-hidden="true" className="sk" style={{ position: 'absolute', left: 40, top: '28%', width: 120, height: 4, background: 'var(--fluoro)' }} />
        <div aria-hidden="true" className="sk" style={{ position: 'absolute', left: 20, top: '46%', width: 90, height: 4, background: '#3A3D42', animationDelay: '.35s' }} />
        <div aria-hidden="true" className="sk" style={{ position: 'absolute', left: 60, top: '64%', width: 110, height: 4, background: 'var(--fluoro)', animationDelay: '.7s' }} />
        <Mascot h={270} running style={{ position: 'absolute', right: 30, top: 10, height: '92%', width: 'auto', aspectRatio: '0.854' }} />
      </div>
      <div style={{ padding: '0 22px', position: 'relative' }}>
        <Label color="var(--fluoro)">{mins > 0 ? `Wake up · court in ${mins} min` : mins > -120 ? 'Court is on now' : 'Court time has passed'}</Label>
        <div className="dot" style={{ fontSize: 96, lineHeight: .9, marginTop: 10 }}>{hhmm(now)}</div>
        <h1 className="shout" style={{ margin: '14px 0 0', fontSize: 30, lineHeight: 1 }}>Get up.<br /><span style={{ color: 'var(--fluoro)' }}>Go run it.</span></h1>
      </div>
      <div className="between" style={{ padding: '22px 22px 0', position: 'relative' }}>
        {(week ?? []).map((w) => (
          <div key={w.d} className="stack" style={{ alignItems: 'center', gap: 6 }}>
            <div style={{ width: 30, height: 30, background: w.status === 'went' ? 'var(--fluoro)' : 'transparent', border: w.status === 'went' ? 0 : w.d === today ? '1.5px dashed var(--fluoro)' : w.status === 'skipped' ? '1.5px solid #5A5D63' : '1.5px solid #3A3D42' }} />
            <span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>{w.label}</span>
          </div>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 24 }} />
      <div className="stack" style={{ padding: '0 22px calc(26px + var(--safe-b))', gap: 10, position: 'relative' }}>
        <button onClick={() => log('went')} className="btn primary cut stamp" style={{ height: 56, fontSize: 17 }}>I'm going</button>
        <button onClick={() => log('skipped')} className="btn" style={{ height: 48, color: 'var(--muted)' }}>Skipping today. That's fine.</button>
        <a href="#/today" className="mono" style={{ textAlign: 'center', fontSize: 11, color: 'var(--dim)', padding: 10 }}>Not now</a>
      </div>
    </div>
  )
}
