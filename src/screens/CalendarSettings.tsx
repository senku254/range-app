import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV } from '../db'
import { refreshCalendar, timeAgo, type CalCache } from '../online'

const muted = { fontSize: 15, color: 'var(--muted)', margin: 0, lineHeight: 1.55 } as const

export default function CalendarSettings() {
  const hasUrl = useLiveQuery(() => getKV('calendarUrl', '').then(Boolean), [])
  const cal = useLiveQuery(() => getKV<CalCache | null>('calendarCache', null), [])
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const save = async () => {
    const u = url.trim()
    if (!/^https:\/\/calendar\.google\.com\/calendar\/ical\/.+\/basic\.ics$/.test(u)) { setMsg('That doesn’t look like the secret iCal address. It starts with https://calendar.google.com/calendar/ical/ and ends in basic.ics.'); return }
    setBusy(true); setMsg('')
    await setKV('calendarUrl', u)
    const err = await refreshCalendar(true)
    if (err) { await db.kv.delete('calendarUrl'); setMsg(err) } else { setUrl(''); setMsg('Calendar connected.') }
    setBusy(false)
  }

  if (!hasUrl) return (
    <>
      <p style={muted}>On the laptop, open Google Calendar → Settings (gear icon) → click your calendar under “Settings for my calendars” → Integrate calendar → copy <b>Secret address in iCal format</b>. Paste it here. RANGE only reads it, and the link stays on this device.</p>
      <input className="input" type="password" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
      <button className="btn sm" disabled={busy || !url} onClick={save}>{busy ? 'Reading your calendar…' : 'Connect calendar'}</button>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )

  const week = cal?.events.length ?? 0
  return (
    <>
      <div className="between"><span style={{ fontSize: 16 }}>Google Calendar</span><span className="mono" style={{ fontSize: 12, color: 'var(--fluoro)' }}>● ON</span></div>
      <p style={muted}>{cal ? `Read ${timeAgo(cal.fetchedAt)} ago · ${week} event${week === 1 ? '' : 's'} in the next 7 days. Refreshes every 15 minutes while RANGE is open.` : 'Not read yet.'}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" disabled={busy} onClick={async () => { setBusy(true); setMsg((await refreshCalendar(true)) ?? 'Updated.'); setBusy(false) }}>{busy ? 'Reading…' : 'Refresh now'}</button>
        <button className="btn sm ghost" onClick={async () => { await db.kv.bulkDelete(['calendarUrl', 'calendarCache']); setMsg('Calendar disconnected.') }}>Disconnect</button>
      </div>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )
}
