import type { ReactNode } from 'react'
import { Art, useParallax } from './depth'
import { Seg } from './bits'
import { toast } from './toast'

/** The top of every screen beyond Today: a photo that moves gently as you scroll, the title and one line of summary. */
export function PageHero({ art, title, sub, back, children }: { art: string; title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; children?: ReactNode }) {
  const ref = useParallax<HTMLElement>('leave')
  return (
    <header ref={ref} className="hero compact">
      <div className="layer l-art" aria-hidden="true"><Art name={art} height="100%" /></div>
      <div className="layer l-shade" aria-hidden="true" />
      <div className="hero-content">
        {back && <a href={back.href} className="textbtn" style={{ marginBottom: 4 }}>{back.label}</a>}
        <h1 className="h-display">{title}</h1>
        {sub && <p className="sub">{sub}</p>}
        {children && <div style={{ marginTop: 16 }}>{children}</div>}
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
    <section id={id} className={`sec ${className}`}>
      <div className="sec-head">
        <h2 className="h-section">{title}</h2>
        {label && !action && <span className="label">{label}</span>}
        {action}
      </div>
      {children}
    </section>
  )
}

export function Stat({ label, value, of, pct, dot }: { label: string; value: ReactNode; of?: ReactNode; pct?: number; dot?: boolean }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className={`v${dot ? ' dotv' : ''}`} style={{ marginTop: 4 }}>{value}</div>
      {of && <div className="of">{of}</div>}
      {pct !== undefined && <div style={{ marginTop: 6 }}><Seg pct={pct * 100} h={6} /></div>}
    </div>
  )
}

/** Kept for screens that show a note in place: it goes to the shared toast. */
export const useToast = () => [null, toast] as const
