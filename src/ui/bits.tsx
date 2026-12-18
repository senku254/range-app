import type { CSSProperties, ReactNode } from 'react'

const PATHS: Record<string, ReactNode> = {
  today: <><rect x="4" y="4" width="16" height="16" /><path d="M4 9h16" /></>,
  ventures: <path d="M4 20 12 4l8 16z" />,
  money: <><circle cx="12" cy="12" r="8" /><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" /></>,
  studio: <><rect x="3" y="7" width="13" height="10" /><path d="m16 10 5-3v10l-5-3" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  stop: <rect x="6" y="6" width="12" height="12" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  play: <path d="M7 4v16l13-8z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  copy: <><rect x="8" y="8" width="12" height="12" /><path d="M4 16V4h12" /></>,
  spark: <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  minus: <path d="M5 12h14" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  book: <><path d="M6 3h12v18H6z" /><path d="M9 8h6" /></>,
  body: <path d="M3 12h4l2-5 4 10 2-5h6" />,
  life: <><path d="M4 11 12 4l8 7v9H4z" /><path d="M10 20v-5h4v5" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" /><rect x="13.5" y="4" width="6.5" height="6.5" /><rect x="4" y="13.5" width="6.5" height="6.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" /></>,
  idea: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></>,
  trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8" /></>,
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
}
export function Icon({ name, size = 20, color = 'currentColor', sw = 1.8 }: { name: string; size?: number; color?: string; sw?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
}
export const Label = ({ children, color, style }: { children: ReactNode; color?: string; style?: CSSProperties }) =>
  <div className="label" style={{ color, ...style }}>{children}</div>
export const Wordmark = ({ w = 84, color = 'var(--bone)' }: { w?: number; color?: string }) =>
  <span role="img" aria-label="range" className="mask m-word" style={{ width: w, height: w * 0.28, background: color }} />
export const Mascot = ({ h = 40, color = 'var(--fluoro)', running = false, style }: { h?: number; color?: string; running?: boolean; style?: CSSProperties }) =>
  <span aria-hidden="true" className={`mask m-mascot${running ? ' run' : ''}`} style={{ width: h * 0.854, height: h, background: color, ...style }} />
export function Seg({ pct, color = 'var(--fluoro)', h = 10 }: { pct: number; color?: string; h?: number }) {
  const p = Math.max(0, Math.min(100, pct))
  return (
    <div style={{ display: 'flex', gap: 3 }} role="meter" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      {p > 0 && <div className="fillin" style={{ width: `${p}%`, height: h, background: `repeating-linear-gradient(90deg,${color} 0 6px,transparent 6px 9px)` }} />}
      <div style={{ flex: 1, height: h, background: 'repeating-linear-gradient(90deg,#2A2C30 0 6px,transparent 6px 9px)' }} />
    </div>
  )
}
export const Check = ({ on }: { on: boolean }) => <span className={`check${on ? ' on' : ''}`}>{on && <Icon name="check" size={14} color="#0B0B0C" sw={3} />}</span>
export const TAG_COLOR: Record<string, string> = { BODY: 'var(--dim)', VENTURE: 'var(--fluoro)', CLIENT: 'var(--orange)', LIFE: 'var(--ochre)', STUDIO: 'var(--ochre)', TASK: 'var(--muted)' }
