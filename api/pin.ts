/*
  Follows a Pinterest short link (pin.it/…) to the pin it points to, so the moodboard can embed it.
  Only pin.it links are followed, only one hop, and only a pinterest.* answer is returned,
  so this can't be used to fetch anything else.
*/

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('url') ?? ''
  let u: URL
  try { u = new URL(raw) } catch { return Response.json({ error: 'Not a link' }, { status: 400 }) }
  if (u.protocol !== 'https:' || u.hostname !== 'pin.it' || !/^\/[\w-]{3,20}\/?$/.test(u.pathname)) {
    return Response.json({ error: 'Only pin.it links' }, { status: 400 })
  }
  try {
    const res = await fetch(`https://pin.it${u.pathname}`, { redirect: 'manual', signal: AbortSignal.timeout(6000) })
    const loc = res.headers.get('location')
    if (!loc) return Response.json({ error: 'No redirect' }, { status: 502 })
    const to = new URL(loc, 'https://pin.it')
    if (!/(^|\.)pinterest\.[a-z.]+$/.test(to.hostname)) return Response.json({ error: 'Unexpected target' }, { status: 502 })
    // Pinterest sometimes bounces through /url_shortener/…/redirect/?…; keep only the pin path.
    const pin = to.pathname.match(/\/pin\/(?:[^/]*--)?(\d+)/)?.[1] ?? decodeURIComponent(to.search).match(/\/pin\/(\d+)/)?.[1]
    return Response.json({ url: pin ? `https://www.pinterest.com/pin/${pin}/` : `https://${to.hostname}${to.pathname}` }, {
      headers: { 'Cache-Control': 'public, s-maxage=86400' },
    })
  } catch {
    return Response.json({ error: 'Pinterest did not answer' }, { status: 502 })
  }
}
