/*
  Reads a fixed set of news feeds for the Interests screen and returns the newest items as
  JSON. Browsers can't read most feeds directly (CORS), so this runs on Vercel. Only the
  sources listed here are ever fetched, plus Google News searches for the interests you add
  yourself (the `q` parameter: a few short keyword searches, nothing else). Responses are
  cached at the edge for 15 minutes.
*/

export interface FeedItem { title: string; link: string; date: number; source: string; topic: string; image?: string }

export const SOURCES: Record<string, { topic: string; name: string; url: string }[]> = {
  f1: [{ topic: 'F1', name: 'Formula 1', url: 'https://www.formula1.com/en/latest/all.xml' }],
  nba: [
    { topic: 'NBA', name: 'ESPN NBA', url: 'https://www.espn.com/espn/rss/nba/news' },
    { topic: 'NBA', name: 'Liberty Ballers', url: 'https://www.libertyballers.com/rss/index.xml' },
  ],
  film: [
    { topic: 'Film', name: 'Variety', url: 'https://variety.com/v/film/feed/' },
    { topic: 'Film', name: '/Film', url: 'https://www.slashfilm.com/feed/' },
  ],
  gear: [
    { topic: 'Gear', name: 'Newsshooter', url: 'https://www.newsshooter.com/feed/' },
    { topic: 'Gear', name: 'PetaPixel', url: 'https://petapixel.com/feed/' },
  ],
  bikes: [{ topic: 'Bikes', name: 'Motor1 Motorcycles', url: 'https://www.motor1.com/rss/category/motorcycles/' }],
  anime: [{ topic: 'Anime', name: 'Anime News Network', url: 'https://www.animenewsnetwork.com/all/rss.xml?ann-edition=w' }],
  games: [{ topic: 'Games', name: 'Polygon', url: 'https://www.polygon.com/rss/index.xml' }],
  tech: [
    { topic: 'Tech', name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
    { topic: 'Tech', name: 'Linus Tech Tips', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXuqSBlHAE6Xw-yeJA0Tunw' },
    { topic: 'Tech', name: 'MKBHD', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCBJycsmduvYEL83R_U4JriQ' },
  ],
  wrestling: [{ topic: 'Wrestling', name: 'Wrestling Inc', url: 'https://www.wrestlinginc.com/feed/' }],
  comics: [{ topic: 'Comics', name: 'CBR', url: 'https://www.cbr.com/feed/' }],
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }
const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
const strip = (s: string) => decode(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))
  return m ? m[1] : ''
}
const attr = (block: string, name: string, a: string, where?: RegExp) => {
  for (const m of block.matchAll(new RegExp(`<${name}\\b([^>]*)/?>`, 'gi'))) {
    if (where && !where.test(m[1])) continue
    const v = m[1].match(new RegExp(`\\b${a}=["']([^"']+)["']`, 'i'))
    if (v) return decode(v[1])
  }
  return ''
}

export function parseFeed(xml: string, source: string, topic: string, itemSource = false): FeedItem[] {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0])
  const atom = !blocks.length
  if (atom) blocks.push(...[...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]))
  const items: FeedItem[] = []
  for (const b of blocks.slice(0, 20)) {
    let title = strip(tag(b, 'title'))
    // Google News names the publisher per story and repeats it at the end of the title.
    const from = itemSource ? strip(tag(b, 'source')) : ''
    if (from && title.endsWith(` - ${from}`)) title = title.slice(0, -from.length - 3)
    const link = atom ? (attr(b, 'link', 'href', /rel=["']alternate["']/) || attr(b, 'link', 'href')) : strip(tag(b, 'link')) || strip(tag(b, 'guid'))
    const when = strip(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'))
    const image = attr(b, 'media:thumbnail', 'url') || attr(b, 'media:content', 'url', /medium=["']image|type=["']image|\.(jpe?g|png|webp)/i)
      || attr(b, 'enclosure', 'url', /type=["']image/i) || (decode(tag(b, 'content:encoded') || tag(b, 'description') || tag(b, 'content')).match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] ?? '')
    if (!title || !/^https?:\/\//.test(link)) continue
    items.push({ title, link, date: Date.parse(when) || 0, source: from || source, topic, ...(image.startsWith('http') ? { image } : {}) })
  }
  return items
}

/** Your own interests: up to 8 keyword searches, each a short plain phrase. */
export const MAX_QUERIES = 8
export const cleanQuery = (q: string) => q.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
export const newsSearch = (q: string) => ({
  topic: q, name: 'Google News', search: true,
  url: `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-KE&gl=KE&ceid=KE:en`,
})

async function read(src: { topic: string; name: string; url: string; search?: boolean }) {
  const res = await fetch(src.url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RANGE personal feed reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' },
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) throw new Error(String(res.status))
  return parseFeed((await res.text()).slice(0, 3_000_000), src.name, src.topic, src.search).slice(0, src.search ? 8 : 10)
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const want = (params.get('topics') ?? Object.keys(SOURCES).join(','))
    .split(',').filter((t) => t in SOURCES).sort()
  const queries = [...new Set(params.getAll('q').map(cleanQuery).filter(Boolean))].slice(0, MAX_QUERIES)
  const srcs = [...want.flatMap((t) => SOURCES[t]), ...queries.map(newsSearch)]
  const results = await Promise.allSettled(srcs.map(read))
  const items: FeedItem[] = []
  const failed: string[] = []
  results.forEach((r, i) => r.status === 'fulfilled' ? items.push(...r.value) : failed.push('search' in srcs[i] ? `"${srcs[i].topic}"` : srcs[i].name))
  items.sort((a, b) => b.date - a.date)
  return Response.json({ items: items.slice(0, 120), failed, fetchedAt: Date.now() }, {
    headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600' },
  })
}
