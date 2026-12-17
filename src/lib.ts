export const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const shortDate = (d = new Date()) => `${DAYS[d.getDay()]} ${pad(d.getDate())} ${MONTHS[d.getMonth()]}`
export const longDate = (d = new Date()) => `${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`
export const monthName = (d = new Date()) => MONTHS_LONG[d.getMonth()]
export const monthShort = (i: number) => MONTHS[i]
export const hhmm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
export const kes = (n: number) => Math.round(n).toLocaleString('en-KE')
export const minutesUntil = (hm: string, now = new Date()) => {
  const [h, m] = hm.split(':').map(Number)
  const t = new Date(now); t.setHours(h, m, 0, 0)
  return Math.round((t.getTime() - now.getTime()) / 60000)
}
export const greeting = (d = new Date()) => d.getHours() < 12 ? 'Good morning.' : d.getHours() < 17 ? 'Good afternoon.' : 'Good evening.'
export function vibrate(p: number | number[]) { try { navigator.vibrate?.(p) } catch { /* not supported */ } }
export async function notify(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const reg = await navigator.serviceWorker?.getRegistration()
  if (reg) reg.showNotification(title, { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' })
  else new Notification(title, { body, icon: '/icons/icon-192.png' })
}
export function download(name: string, content: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
/** Weekday recurring wake + court events with alarms, for the phone's own calendar. Works offline. */
export function buildIcs(wake: string, court: string) {
  const now = new Date()
  const start = addDays(now, 1)
  const date = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`
  const t = (hm: string) => hm.replace(':', '') + '00'
  const stamp = now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const ev = (uid: string, hm: string, mins: number, summary: string, desc: string) => [
    'BEGIN:VEVENT', `UID:${uid}@range.app`, `DTSTAMP:${stamp}`, `DTSTART;TZID=Africa/Nairobi:${date}T${t(hm)}`,
    `DURATION:PT${mins}M`, 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', `SUMMARY:${summary}`, `DESCRIPTION:${desc}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${summary}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT']
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RANGE//Personal OS//EN', 'CALSCALE:GREGORIAN',
    ...ev('range-wake', wake, 10, 'RANGE · Wake up. Court soon.', 'Open RANGE for your slate.'),
    ...ev('range-court', court, 120, 'RANGE · Court', 'Basketball practice.'),
    ...ev('range-brief', '08:30', 5, 'RANGE · Morning briefing', 'Open RANGE: one focus before anything else.'),
    'END:VCALENDAR'].join('\r\n')
}
