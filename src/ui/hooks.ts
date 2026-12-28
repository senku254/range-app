import { useEffect, useRef, useState } from 'react'

/** The time, refreshed every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [q])
  return m
}

/** Goes up each time you come back to RANGE, so checks tied to the clock run again then and not while you're typing. */
export function useReturns() {
  const [n, setN] = useState(0)
  useEffect(() => { const f = () => { if (!document.hidden) setN((x) => x + 1) }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])
  return n
}

/** Keyboard behaviour of a panel: focus moves in and comes back, Escape closes it, and Tab stays inside unless `beside` leaves the page usable beside it. */
export function useDialog(onClose: () => void, beside = false) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const el = ref.current
    if (el && !el.contains(document.activeElement)) el.focus()
    const k = (e: KeyboardEvent) => {
      if (beside && !el?.contains(document.activeElement)) return
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
      if (beside || e.key !== 'Tab' || !el) return
      const all = [...el.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea')].filter((x) => x.offsetParent)
      const first = all[0], end = all[all.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); end?.focus() }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first?.focus() }
    }
    addEventListener('keydown', k)
    return () => { removeEventListener('keydown', k); before?.focus?.() }
  }, [beside])
  return ref
}
