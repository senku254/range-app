import { Component, type ReactNode } from 'react'

// Keeps one broken screen from taking the whole app down.
export default class Boundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { err: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="card cut" style={{ margin: 20, padding: 20 }}>
        <div className="label" style={{ color: 'var(--red)' }}>This screen hit a snag</div>
        <p style={{ fontSize: 14, color: 'var(--dim)', margin: '10px 0 16px' }}>Your data is safe on this device. Reload, or head back to Today.</p>
        <p className="mono" style={{ fontSize: 11, color: 'var(--dim)', wordBreak: 'break-word' }}>{this.state.err}</p>
        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          <button className="btn primary sm" onClick={() => location.reload()}>Reload</button>
          <a className="btn ghost sm" href="#/today" onClick={() => this.setState({ err: null })}>Today</a>
        </div>
      </div>
    )
  }
}
