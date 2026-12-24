import { useCallback, useEffect, useState } from 'react'
import setupSql from '../../supabase/reminders.sql?raw'
import { reminderInfo, sendTest, sqlEditorUrl, turnOff, turnOn, type ReminderInfo } from '../reminders'
import { useReturns } from '../ui/hooks'

const muted = { fontSize: 15, color: 'var(--muted)', margin: 0, lineHeight: 1.55 } as const

/** Reminders with RANGE closed: 8 AM, 8 PM and the day before a bill. Set up once, then turned on per device. */
export default function ReminderSettings() {
  const [info, setInfo] = useState<ReminderInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const returns = useReturns()
  const load = useCallback(() => reminderInfo().then(setInfo).catch(() => setInfo({ state: 'unknown' })), [])
  useEffect(() => { load() }, [load, returns])
  const run = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true); setMsg('')
    try { await f(); setMsg(done) } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    await load(); setBusy(false)
  }
  const copy = () => run(() => navigator.clipboard.writeText(setupSql.replace('https://YOUR-RANGE-LINK', location.origin)), 'Copied. Now open the SQL editor, paste and press Run.')
  const note = msg && <div role="status" style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>
  const what = <p style={muted}>8 AM to plan the day, 8 PM to close it, and the day before a bill is due. Each one is skipped if you’ve already done it. They arrive with RANGE closed.</p>

  // The setup changes now and then. Running the newer text over the old one is safe.
  const again = (
    <details>
      <summary className="small" style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 4 }}>Run the setup again</summary>
      <p style={{ ...muted, marginBottom: 10 }}>Do this if reminders stop or won’t turn on. It replaces the older setup and keeps your devices.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={copy}>Copy the setup text</button>
        <a className="btn sm" href={sqlEditorUrl()} target="_blank" rel="noopener noreferrer">Open the SQL editor</a>
      </div>
    </details>
  )

  if (!info) return <p style={muted}>Checking…</p>
  if (info.state === 'unsupported') return <>{what}<p style={muted}>This browser can’t receive them. Use Chrome, and install RANGE to your home screen first.</p></>
  if (info.state === 'no-sync') return <>{what}<p style={muted}>They run from the same Supabase project as Sync, so set up Sync below first.</p></>
  if (info.state === 'unknown') return <>{what}<p style={muted}>RANGE couldn’t reach your Supabase project. Check your connection and try again.</p><button className="btn sm" onClick={load}>Try again</button></>
  if (info.state === 'no-setup') return (
    <>
      {what}
      <p style={muted}>One setup, about a minute, best done on the laptop: copy the setup text, open your Supabase SQL editor, paste it and press Run. Then come back here.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm light" onClick={copy}>Copy the setup text</button>
        <a className="btn sm" href={sqlEditorUrl()} target="_blank" rel="noopener noreferrer">Open the SQL editor</a>
        <button className="btn sm ghost" disabled={busy} onClick={() => run(async () => {}, '')}>I’ve run it</button>
      </div>
      {note}
    </>
  )
  if (info.state === 'blocked') return <>{what}<p style={muted}>Notifications are blocked for RANGE on this device. Allow them in the browser’s site settings, then come back.</p></>
  if (info.state === 'off') return <>{what}<button className="btn light sm" disabled={busy} onClick={() => run(turnOn, 'On for this device. Do the same on your other one.')}>{busy ? 'Turning on…' : 'Turn on for this device'}</button>{note}{again}</>
  return (
    <>
      <div className="between"><span style={{ fontSize: 16 }}>On for this device</span><button className="btn sm" disabled={busy} onClick={() => run(turnOff, 'Off for this device.')}>Turn off</button></div>
      {what}
      <div><button className="btn sm" disabled={busy || info.waiting} onClick={() => run(sendTest, 'Asked for a test. Close RANGE now: it should arrive within five minutes.')}>{info.waiting ? 'Test on its way…' : 'Send a test'}</button></div>
      {info.lastSent && <p className="small" style={{ margin: 0 }}>Last sent: {info.lastTitle}, {new Date(info.lastSent).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
      {note}
      {again}
    </>
  )
}
