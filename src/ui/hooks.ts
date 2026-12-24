import { useEffect, useState } from 'react'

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
