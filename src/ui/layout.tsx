import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Art, useParallax } from './depth'
import { Seg } from './bits'

/**
 * The top of every screen: a cinematic photo with layered parallax,
 * a big outlined word behind the title, and the title and summary in front.
 */
export function PageHero({ art, kicker, title, sub, outline, children }: {
  art: string; kicker: ReactNode; title: ReactNode; sub?: ReactNode; outline?: string; children?: ReactNode
}) {
  const ref = useParallax<HTMLElement>('leave')
  return (
    <header ref={ref} className="hero compact">
      <div className="layer l-art" aria-hidden="true"><Art name={art} height="100%" /></div>
      {outline && <div className="layer l-type" aria-hidden="true">{outline}</div>}
      <div className="layer l-shade" aria-hidden="true" />
      <div className="hero-content">
        <div className="kicker label" style={{ color: 'var(--muted)' }}>{kicker}</div>
        <h1 className="h-display" style={{ marginTop: 12 }}>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
        {children && <div style={{ marginTop: 20 }}>{children}</div>}
      </div>
    </header>
  )
}

/** Tabs that stay pinned under the hero while you scroll. */
export function PageTabs<T extends string>({ tabs, value, onChange, label }: { tabs: readonly (readonly [T, string])[]; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div className="page-tabs">
      <div className="tabs" role="tablist" aria-label={label}>
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={`tab${value === k ? ' on' : ''}`} onClick={() => onChange(k)}>{l}</button>)}
      </div>
    </div>
  )
}

/** A titled block of a screen. */
export function Section({ label, title, action, className = '', children, id }: { label?: ReactNode; title: ReactNode; action?: ReactNode; className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={`sec reveal ${className}`}>
      <div className="sec-head">
        <div style={{ minWidth: 0 }}>
          {label && <div className="label">{label}</div>}
          <h2 className="h-section">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Stat({ label, value, of, pct, hi, dot }: { label: string; value: ReactNode; of?: ReactNode; pct?: number; hi?: boolean; dot?: boolean }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className={`v${dot ? ' dotv' : ''}`} style={{ color: hi ? 'var(--fluoro)' : undefined, marginTop: 4 }}>{value}</div>
      {of && <div className="of">{of}</div>}
      {pct !== undefined && <div style={{ marginTop: 6 }}><Seg pct={pct * 100} h={6} /></div>}
    </div>
  )
}

/** A short confirmation that fades after a few seconds. */
export function useToast() {
  const [msg, setMsg] = useState('')
  const t = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((m: string) => { setMsg(m); clearTimeout(t.current); t.current = setTimeout(() => setMsg(''), 2800) }, [])
  useEffect(() => () => clearTimeout(t.current), [])
  const node = msg ? createPortal(<div className="toast rise" role="status">{msg}</div>, document.body) : null
  return [node, show] as const
}
