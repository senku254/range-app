import { db, type IdeaItem, type IdeaKind, type IdeaStatus, type Save, type ShotSize } from './db'
import { findLinks, parseEmbed } from './embed'
import { fetchMeta } from './skills'

export const STATUSES: [IdeaStatus, string][] = [['spark', 'Spark'], ['develop', 'Develop'], ['shoot', 'Shoot'], ['edit', 'Edit'], ['done', 'Wrapped']]
export const STATUS_LABEL = Object.fromEntries(STATUSES) as Record<IdeaStatus, string>
export const KINDS: IdeaKind[] = ['VIDEO', 'DESIGN', 'POSTER', 'PHOTO', 'OTHER']
export const SIZES: [ShotSize, string][] = [['WIDE', 'Wide'], ['MED', 'Medium'], ['CU', 'Close-up'], ['INSERT', 'Insert'], ['MOVE', 'Move']]

/** Splits a capture into a title (first line, links removed), the rest as the brief, and its links. */
export function ideaFromText(text: string) {
  const links = findLinks(text)
  const clean = links.reduce((t, l) => t.replace(l, ''), text).split('\n').map((l) => l.trim()).filter(Boolean)
  const first = clean[0] ?? 'New idea'
  const title = first.length > 80 ? `${first.slice(0, 77).replace(/\s+\S*$/, '')}…` : first
  const brief = [first.length > 80 ? first : '', ...clean.slice(1)].filter(Boolean).join('\n')
  return { title, brief, links }
}

export const guessKind = (t: string): IdeaKind =>
  /video|reel|film|shoot|clip|footage|edit|postcard|motion|b-?roll/i.test(t) ? 'VIDEO'
  : /poster|matchday|gameday/i.test(t) ? 'POSTER'
  : /photo|portrait|still/i.test(t) ? 'PHOTO'
  : /design|logo|brand|layout|type/i.test(t) ? 'DESIGN' : 'OTHER'

export async function addRefs(ideaId: number, links: string[], note = '') {
  const base = await nextOrder(ideaId)
  const ids: number[] = []
  for (const [i, url] of links.entries()) {
    const e = parseEmbed(url)
    if (!e) continue
    const itemId = await db.ideaItems.add({ ideaId, kind: 'REF', url: e.url, text: note, done: false, order: base + i, createdAt: Date.now() })
    ids.push(itemId)
    // Fill in the platform's title (and the full address for pin.it links) in the background.
    fetchMeta(e.url).then((m) => { if (m.title || m.url) db.ideaItems.update(itemId, { ...(m.title ? { title: m.title } : {}), ...(m.url ? { url: m.url } : {}) }) })
  }
  return ids.length
}

export async function createIdea(o: { title: string; brief?: string; kind?: IdeaKind; spotlight?: boolean; due?: string; captureId?: number; links?: string[] }) {
  const id = await db.ideas.add({
    title: o.title.trim() || 'New idea', brief: o.brief ?? '', kind: o.kind ?? guessKind(`${o.title} ${o.brief ?? ''}`),
    status: 'spark', due: o.due ?? '', spotlight: !!o.spotlight, captureId: o.captureId, createdAt: Date.now(),
  })
  if (o.links?.length) await addRefs(id, o.links)
  if (o.captureId) await db.captures.update(o.captureId, { filed: true, filedTo: 'Idea board' })
  return id
}

/** Saves from the library that sit on a board, without the ones whose link is on its moodboard already. */
export const savesOn = (id: number, saves: Save[], items: IdeaItem[]) => {
  const has = new Set(items.flatMap((i) => i.ideaId === id && i.kind === 'REF' && i.url ? [i.url] : []))
  return saves.filter((s) => s.idea === id && !(s.url && has.has(s.url)))
}

/** Deletes a board and its items. A capture it came from goes back to the Ideas inbox, and saves on it stay in the library. */
export const deleteIdea = (id: number) => db.transaction('rw', db.ideas, db.ideaItems, db.captures, db.saves, async () => {
  const idea = await db.ideas.get(id)
  if (idea?.captureId) await db.captures.update(idea.captureId, { filed: false, filedTo: undefined })
  await db.ideaItems.where('ideaId').equals(id).delete()
  for (const s of await db.saves.filter((x) => x.idea === id).toArray()) await db.saves.update(s.id!, { idea: undefined })
  await db.ideas.delete(id)
})

/** Next free sort position on a board (counts would collide after a delete). */
export const nextOrder = async (ideaId: number) =>
  (await db.ideaItems.where('ideaId').equals(ideaId).toArray()).reduce((m, i) => Math.max(m, i.order), -1) + 1

/** Shots as "SIZE | what" lines, from the AI or typed in bulk. */
export function parseShotLines(text: string): { size: ShotSize; text: string }[] {
  const known = new Set(SIZES.map(([k]) => k))
  return text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(WIDE|MED(?:IUM)?|CU|CLOSE-?UP|INSERT|MOVE)\s*[|:–-]\s*(.+)$/i)
    if (!m) return { size: 'MED' as ShotSize, text: l }
    const s = m[1].toUpperCase().replace('MEDIUM', 'MED').replace(/CLOSE-?UP/, 'CU') as ShotSize
    return { size: known.has(s) ? s : 'MED', text: m[2].trim() }
  }).filter((s) => s.text.length > 1).slice(0, 40)
}
