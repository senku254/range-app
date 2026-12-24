import { sendNotification, WebPushError } from 'web-push'

/*
  Passes one reminder to one of your devices. Your Supabase project calls this on a schedule with the device's
  own push address and keys, so nothing about you is stored here. It only talks to the browsers' push services,
  and a message can only be read by the device it was encrypted for, so it can't be used to reach anything else.
*/

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/]
const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max ? v : null

export async function POST(request: Request) {
  const bad = (error: string, status = 400) => Response.json({ error }, { status })
  let b: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 6000) return bad('Too long', 413)
    b = JSON.parse(raw) as Record<string, unknown>
  } catch { return bad('Not JSON') }
  const endpoint = str(b.endpoint, 1000), p256dh = str(b.p256dh, 200), auth = str(b.auth, 100)
  const publicKey = str(b.publicKey, 200), privateKey = str(b.privateKey, 100)
  const title = str(b.title, 120), body = str(b.body, 300) ?? '', url = str(b.url, 100) ?? '/', tag = str(b.tag, 60) ?? 'range'
  if (!endpoint || !p256dh || !auth || !publicKey || !privateKey || !title) return bad('Missing fields')
  let host: URL
  try { host = new URL(endpoint) } catch { return bad('Bad address') }
  if (host.protocol !== 'https:' || host.port || !PUSH_HOSTS.some((r) => r.test(host.hostname))) return bad('Not a push service')
  if (!url.startsWith('/') || url.startsWith('//')) return bad('Bad link')
  try {
    await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify({ title, body, url, tag }), {
      vapidDetails: { subject: new URL(request.url).origin.replace(/^http:/, 'https:'), publicKey, privateKey },
      // A reminder that couldn't be delivered within three hours is no use any more.
      TTL: 3 * 3600, urgency: 'high', timeout: 8000,
    })
    return Response.json({ ok: true })
  } catch (e) {
    // 404 and 410 mean the device dropped this address; RANGE makes a new one the next time it opens there.
    const status = e instanceof WebPushError ? e.statusCode : 0
    return bad(status === 404 || status === 410 ? 'Device address expired' : 'Push service refused it', status === 404 || status === 410 ? 410 : 502)
  }
}
