import { Component, type ReactNode } from 'react'

/*
  What shows instead of a black screen when RANGE can't start: the database is held by an older RANGE window,
  opening takes too long, or something outside a screen breaks.
*/

const wrap: React.CSSProperties = { minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#0B0B0C', color: '#F1F2F4', fontFamily: 'system-ui, sans-serif' }
const card: React.CSSProperties = { maxWidth: 420, width: '100%', border: '1px solid #2A2B30', padding: 22 }
const btn: React.CSSProperties = { height: 48, padding: '0 20px', border: 0, background: '#E4FF1A', color: '#0B0B0C', fontWeight: 700, fontSize: 15, cursor: 'pointer' }

function Note({ title, body, detail }: { title: string; body: string; detail?: string }) {
  return (
    <div style={wrap}>
      <div style={card} role="alert">
        <div style={{ fontWeight: 800, letterSpacing: '.08em', fontSize: 13, color: '#E4FF1A' }}>RANGE</div>
        <h1 style={{ fontSize: 22, margin: '10px 0 8px', lineHeight: 1.2 }}>{title}</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, color: '#C2C6CC', margin: 0 }}>{body}</p>
        {detail && <p style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12, color: '#C2C6CC', wordBreak: 'break-word', margin: '14px 0 0' }}>{detail}</p>}
        <button style={{ ...btn, marginTop: 18 }} onClick={() => location.reload()}>Reload</button>
      </div>
    </div>
  )
}

export function BootNote({ kind, stage }: { kind: 'blocked' | 'slow'; stage?: string }) {
  return kind === 'blocked'
    ? <Note title="RANGE is updating." body="An older copy of RANGE is still open in another window or Chrome tab, and it's holding your data. Close it (swipe it away in recent apps), then tap Reload. Nothing is lost." />
    : <Note title="RANGE is taking a while to open." body="Tap Reload. If this keeps happening, restart the phone, then open RANGE from its icon. Your data stays on this phone." detail={stage ? `Waiting on: ${stage}` : undefined} />
}

/** Catches anything that breaks outside a screen, so the app never goes black. Screens have their own guard. */
export class AppGuard extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { err: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
  render() {
    if (!this.state.err) return this.props.children
    return <Note title="RANGE hit a problem." body="Your data is safe on this phone. Tap Reload. If this screen comes back, send a screenshot of it so it can be fixed." detail={this.state.err} />
  }
}
