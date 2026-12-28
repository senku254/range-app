import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, exportAll, getKitOn, getKV, importAll, setKV } from '../db'
import { buildIcs, download, notify, ymd } from '../lib'
import { aiErrorText, testGemini } from '../ai'
import { Wordmark } from '../ui/bits'
import AssistantSettings from './AssistantSettings'
import SyncSettings from './SyncSettings'
import ReminderSettings from './ReminderSettings'
import CalendarSettings from './CalendarSettings'
import { afterImport } from '../sync'
import { setKitOn, upgradeMoney } from '../upgrade'
import { Check } from '../ui/bits'

const Section = ({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) => (
  <section id={id} className="sec c6">
    <div className="sec-head"><h2 className="h-section">{title}</h2></div>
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
  const kitOn = useLiveQuery(() => getKitOn(), [])
  const [key, setKey] = useState('')
  const [aiMsg, setAiMsg] = useState('')
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported')
  const [msg, setMsg] = useState('')
  const [persisted, setPersisted] = useState<boolean>()
  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted) }, [])

  return (
    <div className="page">
      <h1 className="h-display" style={{ margin: '8px 0 var(--s6)' }}>Settings</h1>
      <div className="grid-12">

      <Section title="Day">
        <Field label="Wake reminder"><input type="time" className="input" style={{ width: 140 }} value={wakeTime ?? ''} onChange={(e) => setKV('wakeTime', e.target.value)} /></Field>
        <Field label="Court starts"><input type="time" className="input" style={{ width: 140 }} value={courtTime ?? ''} onChange={(e) => setKV('courtTime', e.target.value)} /></Field>
        <Field label="One-thing timer (minutes)"><input type="number" min={5} max={180} className="input" style={{ width: 140 }} value={focusMinutes ?? 30} onChange={(e) => setKV('focusMinutes', Number(e.target.value) || 30)} /></Field>
        <button className="btn" onClick={() => { download('range-alarms.ics', buildIcs(wakeTime ?? '05:40', courtTime ?? '06:00'), 'text/calendar'); setMsg('Calendar file saved. Open it to add weekday wake and court alarms to your phone calendar.') }}>
          Add wake and court alarms to my calendar
        </button>
        <p className="small" style={{ margin: 0 }}>Web apps can't ring an exact alarm while closed, so your phone’s calendar handles the wake-up.</p>
      </Section>

      <Section title="Reminders" id="reminders">
        <ReminderSettings />
      </Section>

      <Section title="Timer alerts">
        <Field label={perm === 'granted' ? 'On' : perm === 'denied' ? 'Blocked in browser settings' : perm === 'unsupported' ? 'Not supported here' : 'Off'}>
          {perm !== 'granted' && perm !== 'unsupported' && <button className="btn light sm" onClick={async () => setPerm(await Notification.requestPermission())}>Turn on</button>}
          {perm === 'granted' && <button className="btn sm" onClick={() => notify('RANGE', 'Alerts work. The timer will tell you here when time is up.')}>Test</button>}
        </Field>
      </Section>

      <Section title="Calendar">
        <CalendarSettings />
      </Section>

      <Section title="Assistant" id="assistant">
        <AssistantSettings />
      </Section>

      <Section title="Voice and video">
        <p style={note}>Gemini writes down your voice notes, listens to saved videos and drafts shot lists. Get a free key at Google AI Studio (aistudio.google.com → Get API key). It's stored only on this device and never included in backups.</p>
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (key.trim()) { await setKV('geminiKey', key.trim()); setKey(''); setAiMsg('Key saved on this device.') } }}>
          <input type="password" autoComplete="off" aria-label="Gemini API key" className="input" placeholder={hasKey ? 'Key saved · paste to replace' : 'Paste your Gemini API key'} value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn light">Save</button>
        </form>
        <Field label="Model"><select className="input" style={{ width: 'min(240px,55vw)' }} value={model ?? ''} onChange={(e) => setKV('model', e.target.value)}>{MODELS.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" disabled={!hasKey} onClick={async () => { setAiMsg('Testing…'); try { await testGemini(); setAiMsg('Working.') } catch (e) { setAiMsg(aiErrorText(e)) } }}>Test connection</button>
          {hasKey && <button className="btn sm ghost" onClick={async () => { await db.kv.delete('geminiKey'); await db.kv.delete('briefing'); setAiMsg('Key removed.') }}>Remove key</button>}
        </div>
        {aiMsg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{aiMsg}</div>}
      </Section>

      <Section title="RANGE Kit">
        <button className="row" role="switch" aria-checked={!!kitOn} onClick={() => setKitOn(!kitOn)} style={{ gap: 14, padding: '12px 14px', border: '1px solid var(--edge)', background: 'transparent', textAlign: 'left' }}>
          <Check on={!!kitOn} /><span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16, fontWeight: 650 }}>Show RANGE Kit</span><span className="small">{kitOn ? 'It’s in the menu, Tasks and Review. Gigs go to the kit fund.' : 'On hold. Everything in it is kept, and gigs go to your current goal.'}</span></span>
        </button>
      </Section>

      <Section title="Sync">
        <SyncSettings />
      </Section>

      <Section title="Your data">
        <p style={note}>Everything is stored on this device and works offline, with or without sync. A monthly backup file is still a good habit.{persisted === false && ' Tap "Keep my data safe" so the browser never clears it.'}</p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {persisted === false && <button className="btn light sm" onClick={async () => setPersisted(await navigator.storage.persist())}>Keep my data safe</button>}
          <button className="btn sm" onClick={async () => { download(`range-backup-${ymd()}.json`, JSON.stringify(await exportAll(), null, 1), 'application/json'); setMsg('Backup saved to your downloads. Voice recordings and uploaded videos stay on this device, so they are not in the file, and restoring keeps them.') }}>Export backup</button>
          <label className="btn sm" style={{ cursor: 'pointer' }}>Import backup<input type="file" accept="application/json" style={{ display: 'none' }} onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return
            try { await importAll(JSON.parse(await f.text())); await upgradeMoney(); await afterImport(); setMsg('Backup restored.') } catch (err) { setMsg(err instanceof Error ? err.message : 'Import failed') }
          }} /></label>
        </div>
      </Section>
      </div>
      {msg && <div role="status" style={{ marginTop: 18, fontSize: 15, color: 'var(--bone)' }}>{msg}</div>}

      <div className="stack" style={{ alignItems: 'center', gap: 10, padding: '40px 0 20px', opacity: .7 }}>
        <span className="mask m-logo" aria-hidden="true" style={{ width: 90, height: 72, background: 'var(--dim)' }} />
        <Wordmark w={70} color="var(--dim)" />
      </div>
    </div>
  )
}
