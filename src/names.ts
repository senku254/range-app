import { db } from './db'

/*
  People's names stay on the device. Before your records go to Gemini, everyone in your check-ins becomes
  "Person 1", "Person 2" and so on, wherever the name turns up, and the answer gets the real names back.
  When bookings arrive, renters and gear owners belong in this list too.
*/

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export interface Shield { hide: (t: string) => string; show: (t: string) => string }

export function makeShield(names: string[]): Shield {
  const clean = names.map((n) => n.trim())
  const full = clean.flatMap((n, i) => n.length > 1 ? [[n, i] as const] : [])
  // First names too, unless two people share one.
  const firsts = full.flatMap(([n, i]) => { const f = n.split(/\s+/)[0]; return f !== n && f.length > 2 ? [[f, i] as const] : [] })
    .filter(([f], _, all) => all.filter(([g]) => g.toLowerCase() === f.toLowerCase()).length === 1 && !full.some(([n]) => n.toLowerCase() === f.toLowerCase()))
  const known = [...full, ...firsts].sort((a, b) => b[0].length - a[0].length)
  if (!known.length) return { hide: (t) => t, show: (t) => t }
  const who = new Map(known.map(([n, i]) => [n.toLowerCase(), i]))
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${known.map(([n]) => esc(n)).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  return {
    hide: (t) => t.replace(re, (m) => `Person ${who.get(m.toLowerCase())! + 1}`),
    show: (t) => t.replace(/\bPerson (\d+)\b/gi, (m, n) => clean[Number(n) - 1] || m),
  }
}

export const nameShield = async () => makeShield((await db.people.orderBy('id').toArray()).map((p) => p.name))
