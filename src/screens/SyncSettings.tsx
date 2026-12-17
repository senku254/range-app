import { useEffect, useState } from 'react'
import { cloudCount, connect, disconnect, linkAsSource, linkFromCloud, onStatus, readConfig, signIn, signOut, syncNow, type SyncStatus } from '../sync'

const ago = (t?: number) => {
  if (!t) return 'never'
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}

export default function SyncSettings() {
  const [s, setS] = useState<SyncStatus>({ state: 'off' })
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [choice, setChoice] = useState<number | null>(null) // rows already in the cloud, when this device isn't linked yet
  useEffect(() => onStatus(setS), [])
  const cfg = readConfig()

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setMsg('')
    try { await f() } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  const afterSignIn = async () => {
    const n = await cloudCount()
    if (n === 0) { await linkAsSource(); setMsg('This device is now the cloud copy. Set up the other device next.') }
    else setChoice(n)
  }

  const muted = { fontSize: 15, color: 'var(--muted)', margin: 0, lineHeight: 1.55 } as const

  if (!cfg) return (
    <>
      <p style={muted}>Keep the phone and laptop in step through your own free Supabase project. Voice recordings and your Gemini key stay on each device.</p>
      <input className="input" placeholder="Project URL (https://….supabase.co)" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
      <input className="input" placeholder="Publishable key (sb_publishable_…)" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
      <button className="btn sm" disabled={busy || !url || !key} onClick={() => run(async () => { await connect(url, key); setMsg('Connected. Now sign in.') })}>{busy ? 'Checking…' : 'Connect'}</button>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )

  if (s.state === 'signed-out' || (s.state === 'off' && !cfg.linked)) return (
    <>
      <p style={muted}>Use the same email and password on both devices. Create the account once, on the first device.</p>
      <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <input className="input" type="password" placeholder="Password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn light sm" disabled={busy || !email || pw.length < 8} onClick={() => run(async () => { await signIn(email, pw, false); setPw(''); await afterSignIn() })}>Sign in</button>
        <button className="btn sm" disabled={busy || !email || pw.length < 8} onClick={() => run(async () => {
          const r = await signIn(email, pw, true)
          if (r === 'confirm') { setMsg('Check your email and tap the confirm link, then come back and Sign in.'); return }
          setPw(''); await afterSignIn()
        })}>Create account</button>
        <button className="btn sm ghost" onClick={() => { disconnect(); setMsg('') }}>Use a different project</button>
      </div>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )

  if (choice !== null) return (
    <>
      <p style={muted}>Your cloud already holds {choice} records from your other device. Use that copy here? This device's current entries will be replaced. Your Gemini key stays.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary sm" disabled={busy} onClick={() => run(async () => { await linkFromCloud(); setChoice(null); setMsg('Done. This device now matches your other one.') })}>{busy ? 'Copying…' : 'Use the cloud copy'}</button>
        <button className="btn sm ghost" disabled={busy} onClick={() => run(async () => { await signOut(); setChoice(null) })}>Cancel</button>
      </div>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )

  if (!cfg.linked) return (
    <>
      <p style={muted}>Signed in as {s.email}. Finish linking this device.</p>
      <button className="btn sm" disabled={busy} onClick={() => run(afterSignIn)}>Link this device</button>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )

  const line = s.state === 'syncing' ? 'Syncing…' : s.state === 'offline' ? "Offline. Changes will sync when you're back online." : s.state === 'error' ? `Sync failed: ${s.message}` : `Synced ${ago(s.lastSync ?? cfg.lastSync)}`
  return (
    <>
      <div className="between"><span style={{ fontSize: 16 }}>{s.email ?? 'Signed in'}</span><span className="mono" style={{ fontSize: 12, color: s.state === 'error' ? 'var(--red)' : 'var(--fluoro)' }}>● ON</span></div>
      <p style={muted}>{line}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" disabled={s.state === 'syncing'} onClick={() => syncNow()}>Sync now</button>
        <button className="btn sm ghost" onClick={() => run(signOut)}>Sign out</button>
      </div>
      {msg && <div style={{ fontSize: 15, color: 'var(--ochre)' }}>{msg}</div>}
    </>
  )
}
