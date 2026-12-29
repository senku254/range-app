import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { assistantError, getUsage, type Usage } from '../assistant'
import { db } from '../db'
import { identity } from '../sync'
import { Seg } from '../ui/bits'
import { useReturns } from '../ui/hooks'
import { toast } from '../ui/toast'

const muted = { fontSize: 15, color: 'var(--muted)', margin: 0, lineHeight: 1.55 } as const
const NEEDS_SETUP = ['NOT_SET_UP', 'NOT_OWNER', 'BAD_KEY']

/** The Claude assistant: whether it's ready, what it has cost this month, and how to set it up. */
export default function AssistantSettings() {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [fault, setFault] = useState('')
  const [busy, setBusy] = useState(false)
  const chats = useLiveQuery(() => db.chats.count(), []) ?? 0
  const returns = useReturns()
  const load = useCallback(async () => {
    setBusy(true)
    try { setUsage(await getUsage()); setFault('') } catch (e) { setUsage(null); setFault(e instanceof Error ? e.message : 'NO_REPLY') } finally { setBusy(false) }
  }, [])
  useEffect(() => { void load() }, [load, returns])
  const copy = async () => {
    const me = await identity()
    if (!me) return toast('Sign in to Sync first')
    try { await navigator.clipboard.writeText(me.owner); toast('Copied. Paste it as the value of RANGE_OWNER.') } catch { toast('The browser wouldn’t copy it. Try again.') }
  }
  const month = new Date().toLocaleDateString('en-GB', { month: 'long' })
  return (
    <>
      <p style={muted}>Claude answers from your records. Names in your check-ins are swapped for labels first. It pauses for the month at KES 650.</p>
      <p style={muted}>When you ask it to look something up, only the search words go out, with your amounts and the names of people you check in with taken off. Each search costs about KES 1.30 and counts towards the limit.</p>
      <p style={muted}>When you save a link or a video, it fills in the title, skill, steps and matching idea board without asking. Most cost well under KES 1. A video it has to study closely can cost up to about KES 8. For a page only its address goes out; for a video, still pictures of it. Sound and YouTube videos go to Gemini on your free key.</p>
      {usage && <div className="stack" style={{ gap: 8 }}>
        <div className="between"><span style={{ fontSize: 16 }}>Used in {month}</span><span className="num" style={{ fontSize: 16, fontWeight: 650 }}>KES {usage.usedKes.toLocaleString('en-KE', { maximumFractionDigits: 1 })} of {usage.limitKes}</span></div>
        <Seg pct={usage.usedKes / usage.limitKes * 100} color={usage.usedKes >= usage.limitKes * .8 ? 'var(--orange)' : undefined} />
      </div>}
      {!usage && <p role="status" style={muted}>{fault === 'NOT_SET_UP' ? 'Not set up yet. It takes a few minutes, best done on the laptop.' : fault ? assistantError(new Error(fault)) : 'Checking…'}</p>}
      {NEEDS_SETUP.includes(fault) && <>
        <ol style={{ ...muted, paddingLeft: 20 }}>
          <li>In Vercel, open the RANGE project, then Settings, then Environment Variables.</li>
          <li>Add <b>ANTHROPIC_API_KEY</b> with your Claude key as the value. Mark it Sensitive.</li>
          <li>Add <b>RANGE_OWNER</b> with the value copied below. It makes the assistant answer only you.</li>
          <li>Leave both on for Production and Preview, save, then redeploy.</li>
        </ol>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn sm light" onClick={copy}>Copy the RANGE_OWNER value</button>
          <a className="btn sm" href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">Open Vercel</a>
        </div>
      </>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" disabled={busy} onClick={load}>{busy ? 'Checking…' : 'Check again'}</button>
        {!!chats && <button className="btn sm ghost" onClick={async () => { const all = await db.chats.toArray(); await db.chats.clear(); toast('Chats cleared', () => db.chats.bulkPut(all)) }}>Clear my chats</button>}
      </div>
    </>
  )
}
