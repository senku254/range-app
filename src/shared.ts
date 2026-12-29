/*
  What another app shared to RANGE, from Android's share sheet. Links and text come in the start-up address.
  Files wait in a cache that public/share-sw.js fills, until they're saved or turned away.
*/

export interface Shared { text: string; files: File[]; key?: string; lost?: boolean }

const BOX = 'range-shared'
/** A share you didn't get round to saving opens again for this long. */
const KEEP_MS = 3600_000

/** Read once at start-up: the shared text, or the key of shared files. */
export function readShare(): { text: string } | { key: string } | null {
  const q = new URLSearchParams(location.search)
  const key = q.get('shared'), parts = ['share_title', 'share_text', 'share_url'].map((k) => q.get(k) ?? '').filter(Boolean)
  if (!key && !parts.length && !q.has('share_text')) return null
  history.replaceState(null, '', `/${location.hash || '#/today'}`)
  return key ? { key } : { text: parts.join('\n') }
}

/** The files behind a key, or without one the last share that was left unsaved. */
export async function sharedFiles(key?: string): Promise<Shared | null> {
  const lost = key ? { text: '', files: [], lost: true } : null
  if (key === 'lost' || !('caches' in globalThis) || !(await caches.has(BOX))) return lost
  const box = await caches.open(BOX), paths = (await box.keys()).map((r) => new URL(r.url).pathname)
  for (const p of paths) if (Date.now() - Number(p.split('/')[2]) > KEEP_MS) await box.delete(p)
  const at = key ?? paths.filter((p) => /^\/shared\/\d+$/.test(p) && Date.now() - Number(p.split('/')[2]) <= KEEP_MS).sort().at(-1)?.split('/')[2]
  const about = at && await box.match(`/shared/${at}`)
  if (!about) return lost
  const { text, names } = await about.json() as { text: string; names: string[] }
  const files = await Promise.all(names.map(async (n, i) => { const r = await box.match(`/shared/${at}/${i}`), b = await r?.blob(); return b && new File([b], n || 'Shared video', { type: r!.headers.get('Content-Type') ?? b.type }) }))
  return { text, files: files.filter((f) => !!f), key: at }
}

/** Lets go of a share once it's saved or closed. */
export async function dropShared(key?: string) {
  if (!key) return
  const box = await caches.open(BOX)
  for (const r of await box.keys()) if (new URL(r.url).pathname.split('/')[2] === key) await box.delete(r)
}
