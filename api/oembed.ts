/*
  Reads the public title, author and still of a saved link, so the skill library knows what a
  video or pin is about without you typing it. Only these platforms' own public oEmbed
  endpoints are asked, and only for links on their own domains. Instagram has no public one,
  so Instagram saves rely on your note.
*/

const ENDPOINTS: { host: RegExp; api: (u: string) => string }[] = [
  { host: /(^|\.)tiktok\.com$/, api: (u) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(u)}` },
  { host: /^(www\.|m\.|music\.)?youtube\.com$|^youtu\.be$/, api: (u) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}` },
  { host: /^(www\.)?vimeo\.com$/, api: (u) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(u)}` },
  { host: /^([a-z]{2}\.|www\.)?pinterest\.[a-z.]+$/, api: (u) => `https://www.pinterest.com/oembed.json?url=${encodeURIComponent(u)}` },
]

const clean = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : undefined

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('url') ?? ''
  let u: URL
  try { u = new URL(raw) } catch { return Response.json({ error: 'Not a link' }, { status: 400 }) }
  const ep = u.protocol === 'https:' ? ENDPOINTS.find((e) => e.host.test(u.hostname)) : undefined
  if (!ep) return Response.json({ error: 'Not a supported link' }, { status: 400 })
  try {
    const res = await fetch(ep.api(u.toString()), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
    if (!res.ok) return Response.json({ error: `The platform said ${res.status}` }, { status: 502 })
    const j = await res.json() as Record<string, unknown>
    const thumb = clean(j.thumbnail_url, 600)
    return Response.json({
      title: clean(j.title, 400) ?? clean(j.description, 400) ?? '',
      author: clean(j.author_name, 80) ?? '',
      thumb: thumb?.startsWith('https://') ? thumb : undefined,
    }, { headers: { 'Cache-Control': 'public, s-maxage=86400' } })
  } catch {
    return Response.json({ error: 'The platform did not answer' }, { status: 502 })
  }
}
