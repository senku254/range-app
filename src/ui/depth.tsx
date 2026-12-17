import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const clamp = (v: number, a = -1, b = 1) => Math.max(a, Math.min(b, v))

/**
 * Layered parallax for an element. Writes --px/--py (mouse on laptop, phone tilt on the S22+)
 * and --sy (how far the element has scrolled away, 0..1). CSS decides how each layer moves.
 */
export function useParallax<T extends HTMLElement>(mode: 'leave' | 'through' = 'leave') {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || reduced()) return
    let px = 0, py = 0, raf = 0
    const paint = () => {
      raf = 0
      const r = el.getBoundingClientRect()
      // leave: 0 at rest, 1 once scrolled out above. through: -1..1 as it crosses the screen.
      const sy = mode === 'leave' ? clamp(-r.top / Math.max(1, r.height), 0, 1) : clamp((innerHeight / 2 - (r.top + r.height / 2)) / innerHeight)
      el.style.setProperty('--px', px.toFixed(3))
      el.style.setProperty('--py', py.toFixed(3))
      el.style.setProperty('--sy', sy.toFixed(3))
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(paint) }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      px = clamp((e.clientX / innerWidth) * 2 - 1); py = clamp((e.clientY / innerHeight) * 2 - 1); queue()
    }
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return
      px = clamp(e.gamma / 25); py = clamp((e.beta - 45) / 25); queue()
    }
    addEventListener('pointermove', onMove, { passive: true })
    addEventListener('deviceorientation', onTilt, { passive: true })
    addEventListener('scroll', queue, { passive: true })
    paint()
    return () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('deviceorientation', onTilt)
      removeEventListener('scroll', queue)
      cancelAnimationFrame(raf)
    }
  }, [mode])
  return ref
}

/** A card that leans toward the pointer in 3D, and dips slightly under a finger. */
export function Tilt({ children, className = '', style, max = 6 }: { children: ReactNode; className?: string; style?: CSSProperties; max?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || reduced()) return
    const set = (x: number, y: number, s: number, glare: number) => {
      el.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`)
      el.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`)
      el.style.setProperty('--ts', String(s))
      el.style.setProperty('--gx', `${((x + 1) * 50).toFixed(1)}%`)
      el.style.setProperty('--gy', `${((y + 1) * 50).toFixed(1)}%`)
      el.style.setProperty('--go', String(glare))
    }
    const pos = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      return [clamp(((e.clientX - r.left) / r.width) * 2 - 1), clamp(((e.clientY - r.top) / r.height) * 2 - 1)]
    }
    const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const [x, y] = pos(e); el.classList.add('active'); set(x, y, 1, 1) }
    const down = (e: PointerEvent) => { if (e.pointerType === 'mouse') return; const [x, y] = pos(e); el.classList.add('active'); set(x * .5, y * .5, .985, .6) }
    const reset = () => { el.classList.remove('active'); set(0, 0, 1, 0) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerleave', reset)
    el.addEventListener('pointerup', reset)
    el.addEventListener('pointercancel', reset)
    return () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerleave', reset); el.removeEventListener('pointerup', reset); el.removeEventListener('pointercancel', reset)
    }
  }, [max])
  return <div ref={ref} className={`tilt ${className}`} style={{ position: 'relative', ...style }}>{children}<span className="glare" aria-hidden="true" /></div>
}

/** Photos shipped in /public/art. Anything not listed falls back to the drawn version. */
export const ART_FILES: Record<string, string> = {
  hero: '/art/hero.webp',
  court: '/art/court.webp',
  calendar: '/art/calendar.webp',
  kit: '/art/kit.webp',
  review: '/art/review.webp',
  interests: '/art/interests.webp',
  notebook: '/art/notebook.webp',
  studio: '/art/studio.webp',
  wake: '/art/wake.webp',
  ventures: '/art/ventures.webp',
  body: '/art/body.webp',
  life: '/art/life.webp',
}

/** Cinematic art panel. Uses the photo when there is one, the drawn fallback otherwise. */
export function Art({ name, height = 140, children, style }: { name: string; height?: number | string; children?: ReactNode; style?: CSSProperties }) {
  const ref = useParallax<HTMLDivElement>('through')
  const [ok, setOk] = useState(true)
  const src = ART_FILES[name]
  return (
    <div ref={ref} className={`art art-${name}`} style={{ height, ...style }}>
      {src && ok && <img src={src} alt="" loading="lazy" decoding="async" onError={() => setOk(false)} />}
      {children && <div style={{ position: 'absolute', inset: 0, zIndex: 1 }}>{children}</div>}
    </div>
  )
}

export const Pill = ({ kind, children }: { kind?: 'next' | 'done' | 'live'; children: ReactNode }) =>
  <span className={`pill${kind ? ` ${kind}` : ''}`}>{children}</span>
