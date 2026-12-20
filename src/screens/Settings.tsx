import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, exportAll, getKV, importAll, setKV } from '../db'
import { buildIcs, download, notify, ymd } from '../lib'
import { askRange, aiErrorText } from '../ai'
import { Wordmark } from '../ui/bits'
import SyncSettings from './SyncSettings'
import CalendarSettings from './CalendarSettings'
import { afterImport } from '../sync'

const Section = ({ title, label, children, wide }: { title: string; label?: string; children: React.ReactNode; wide?: boolean }) => (
  <section className={`sec reveal ${wide ? 'c12' : 'c6'}`}>
    <div className="sec-head"><div>{label && <div className="label">{label}</div>}<h2 className="h-section">{title}</h2></div></div>
    <div className="card stack" style={{ gap: 14 }}>{children}</div>
  </section>
)
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="between" style={{ gap: 12, minHeight: 52 }}><span style={{ fontSize: 16 }}>{label}</span>{children}</label>
)
const note = { fontSize: 15, color: 'var(--muted)', margin: 0, lineHeight: 1.55 } as const

const MODELS = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']

export default function Settings() {
  const courtTime = useLiveQuery(() => getKV('courtTime', '06:00'), [])
  const wakeTime = useLiveQuery(() => getKV('wakeTime', '05:40'), [])
  const focusMinutes = useLiveQuery(() => getKV('focusMinutes', 30), [])
  const model = useLiveQuery(() => getKV('model', 'gemini-flash-latest'), [])
  const hasKey = useLiveQuery(() => getKV('geminiKey', '').then(Boolean), [])
  const rewardsOn = useLiveQuery(() => getKV('rewardsOn', false), [])
  const [key, setKey] = useState('')
  const [aiMsg, setAiMsg] = useState('')
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported')
  const [msg, setMsg] = useState('')
  const [persisted, setPersisted] = useState<boolean>()
  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted) }, [])

  return (
    <div className="page">
      <div className="label" style={{ marginTop: 'var(--s3)' }}>Settings</div>
      <h1 className="h-display" style={{ margin: '12px 0 var(--s6)' }}>Make it <em style={{ color: 'var(--ochre)' }}>yours.</em></h1>
      <div className="grid-12">

      <Section title="Day" label="Wake, court, focus">
        <Field label="Wake reminder"><input type="time" className="input" style={{ width: 140 }} value={wakeTime ?? ''} onChange={(e) => setKV('wakeTime', e.target.value)} /></Field>
        <Field label="Court starts"><input type="time" className="input" style={{ width: 140 }} value={courtTime ?? ''} onChange={(e) => setKV('courtTime', e.target.value)} /></Field>
        <Field label="Focus block (minutes)"><input type="number" min={5} max={180} className="input" style={{ width: 140 }} value={focusMinutes ?? 30} onChange={(e) => setKV('focusMinutes', Number(e.target.value) || 30)} /></Field>
        <button className="btn" onClick={() => { download('range-alarms.ics', buildIcs(wakeTime ?? '05:40', courtTime ?? '06:00'), 'text/calendar'); setMsg('Calendar file saved. Open it to add weekday wake, court and briefing alarms to your phone calendar.') }}>
          Add wake, court and briefing alarms to my calendar
        </button>
        <p className="small" style={{ margin: 0 }}>Web apps can't ring an exact alarm while closed, so your phone's calendar handles the 05:40 wake-up and the 08:30 briefing reminder.</p>
      </Section>

      <Section title="Notifications" label="Focus timers and reminders">
        <Field label={perm === 'granted' ? 'On' : perm === 'denied' ? 'Blocked in browser settings' : perm === 'unsupported' ? 'Not supported here' : 'Off'}>
          {perm !== 'granted' && perm !== 'unsupported' && <button className="btn light sm" onClick={async () => setPerm(await Notification.requestPermission())}>Turn on</button>}
          {perm === 'granted' && <button className="btn sm" onClick={() => notify('RANGE', 'Notifications work. Focus timers will ping you here.')}>Test</button>}
        </Field>
      </Section>

      <Section title="Rewards" label="XP, levels and badges">
        <Field label={rewardsOn ? 'On: XP pops, levels and the level card on Today' : 'Off: quiet. Streaks and badges still count in Rewards'}>
          <button className={`btn sm${rewardsOn ? '' : ' light'}`} onClick={() => setKV('rewardsOn', !rewardsOn)}>{rewardsOn ? 'Turn off' : 'Turn on'}</button>
        </Field>
        <p style={note}>Off by default. Nothing is lost while it's off: XP is worked out from what you log, so turning it back on shows everything you've earned.</p>
      </Section>

      <Section title="Calendar" label="Google Calendar, read only">
        <CalendarSettings />
      </Section>

      <Section title="AI" label="Gemini">
        <p style={note}>Get a free key at Google AI Studio (aistudio.google.com → Get API key). It's stored only on this device and never included in backups.</p>
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (key.trim()) { await setKV('geminiKey', key.trim()); setKey(''); setAiMsg('Key saved on this device.') } }}>
          <input type="password" autoComplete="off" aria-label="Gemini API key" className="input" placeholder={hasKey ? 'Key saved · paste to replace' : 'Paste your Gemini API key'} value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn light">Save</button>
        </form>
        <Field label="Model"><select className="input" style={{ width: 'min(240px,55vw)' }} value={model ?? ''} onChange={(e) => setKV('model', e.target.value)}>{MODELS.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" disabled={!hasKey} onClick={async () => { setAiMsg('Testing…'); try { await askRange('Reply with the single word: ready'); setAiMsg('Working. Ask RANGE and the AI briefing are on.') } catch (e) { setAiMsg(aiErrorText(e)) } }}>Test connection</button>
          {hasKey && <button className="btn sm ghost" onClick={async () => { await db.kv.delete('geminiKey'); await db.kv.delete('briefing'); setAiMsg('Key removed.') }}>Remove key</button>}
        </div>
        {aiMsg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{aiMsg}</div>}
      </Section>

      <Section title="Sync" label="Phone and laptop">
        <SyncSettings />
      </Section>

      <Section title="Your data" label="Backups">
        <p style={note}>Everything is stored on this device and works offline, with or without sync. A monthly backup file is still a good habit.{persisted === false && ' Tap "Keep my data safe" so the browser never clears it.'}</p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {persisted === false && <button className="btn light sm" onClick={async () => setPersisted(await navigator.storage.persist())}>Keep my data safe</button>}
          <button className="btn sm" onClick={async () => { download(`range-backup-${ymd()}.json`, JSON.stringify(await exportAll(), null, 1), 'application/json'); setMsg('Backup saved to your downloads. Voice recordings and uploaded videos stay on this device, so they are not in the file, and restoring keeps them.') }}>Export backup</button>
          <label className="btn sm" style={{ cursor: 'pointer' }}>Import backup<input type="file" accept="application/json" style={{ display: 'none' }} onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return
            try { await importAll(JSON.parse(await f.text())); await afterImport(); setMsg('Backup restored.') } catch (err) { setMsg(err instanceof Error ? err.message : 'Import failed') }
          }} /></label>
        </div>
      </Section>
      </div>
      {msg && <div role="status" style={{ marginTop: 18, fontSize: 15, color: 'var(--fluoro)' }}>{msg}</div>}

      <div className="stack" style={{ alignItems: 'center', gap: 10, padding: '40px 0 20px', opacity: .7 }}>
        <span className="mask m-logo" aria-hidden="true" style={{ width: 90, height: 72, background: 'var(--dim)' }} />
        <Wordmark w={70} color="var(--dim)" />
        <span className="mono" style={{ fontSize: 12, letterSpacing: '.2em', color: 'var(--dim)' }}>CONSUME ART · WITHOUT RANGE · V3</span>
      </div>
    </div>
  )
}
