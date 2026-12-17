import ICAL from 'ical.js'

/*
  Reads a Google Calendar "secret address in iCal format" and returns the next few days of
  events as JSON, with repeating events expanded. The link arrives in the POST body (not the
  query string) so it never shows up in request logs, and only Google Calendar links are
  fetched, so this can't be used as an open proxy.
*/

export interface CalEvent { title: string; start: string; end: string; allDay: boolean; location?: string }

const ALLOWED = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/]+\/[^/]+\/basic\.ics$/

const pad = (n: number) => String(n).padStart(2, '0')
const dateOnly = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`

export function expand(ics: string, from: Date, days: number): CalEvent[] {
  const cal = new ICAL.Component(ICAL.parse(ics))
  for (const tz of cal.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz)
  const start = ICAL.Time.fromJSDate(from, true)
  const end = ICAL.Time.fromJSDate(new Date(from.getTime() + days * 86400000), true)

  const masters = new Map<string, ICAL.Event>()
  const exceptions: ICAL.Component[] = []
  for (const v of cal.getAllSubcomponents('vevent')) {
    if (v.hasProperty('recurrence-id')) exceptions.push(v)
    else masters.set(String(v.getFirstPropertyValue('uid')), new ICAL.Event(v))
  }
  for (const ex of exceptions) {
    const m = masters.get(String(ex.getFirstPropertyValue('uid')))
    if (m) m.relateException(ex)
    else masters.set(`${ex.getFirstPropertyValue('uid')}#${ex.getFirstPropertyValue('recurrence-id')}`, new ICAL.Event(ex))
  }

  const out: CalEvent[] = []
  const push = (title: string, s: ICAL.Time, e: ICAL.Time, location: string | undefined, status: string | undefined) => {
    if (status === 'CANCELLED') return
    if (e.compare(start) <= 0 || s.compare(end) >= 0) return
    const allDay = s.isDate
    out.push({
      title: title || '(No title)',
      start: allDay ? dateOnly(s) : s.toJSDate().toISOString(),
      end: allDay ? dateOnly(e) : e.toJSDate().toISOString(),
      allDay,
      ...(location ? { location } : {}),
    })
  }

  for (const ev of masters.values()) {
    const status = ev.component.getFirstPropertyValue('status') as string | undefined
    if (!ev.isRecurring()) {
      push(ev.summary, ev.startDate, ev.endDate ?? ev.startDate, ev.location, status)
      continue
    }
    const it = ev.iterator()
    for (let i = 0, next = it.next(); next && i < 2000; i++, next = it.next()) {
      if (next.compare(end) >= 0) break
      const d = ev.getOccurrenceDetails(next)
      push(d.item.summary, d.startDate, d.endDate, d.item.location, d.item.component.getFirstPropertyValue('status') as string | undefined)
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

export async function POST(request: Request) {
  let url = '', days = 7
  try {
    const body = await request.json() as { url?: string; days?: number }
    url = String(body.url ?? '').trim()
    days = Math.min(31, Math.max(1, Number(body.days) || 7))
  } catch { return Response.json({ error: 'Send JSON with the calendar link.' }, { status: 400 }) }
  if (!ALLOWED.test(url)) return Response.json({ error: 'That is not a Google Calendar secret iCal link. It should end in /basic.ics.' }, { status: 400 })

  const res = await fetch(url, { headers: { 'User-Agent': 'RANGE personal calendar reader' }, signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!res) return Response.json({ error: "Couldn't reach Google Calendar." }, { status: 502 })
  if (res.status === 404 || res.status === 403) return Response.json({ error: 'Google says that link is not valid any more. Copy the secret address again.' }, { status: 400 })
  if (!res.ok) return Response.json({ error: `Google Calendar answered ${res.status}.` }, { status: 502 })

  // Start from midnight yesterday (UTC) so today's early events are always included.
  const from = new Date(); from.setUTCHours(0, 0, 0, 0); from.setUTCDate(from.getUTCDate() - 1)
  try {
    const events = expand(await res.text(), from, days + 1)
    return Response.json({ events, fetchedAt: Date.now() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ error: "Couldn't read that calendar file." }, { status: 502 })
  }
}
