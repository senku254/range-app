import { cloud, readConfig } from './sync'

/*
  Reminders that arrive with RANGE closed. The device keeps its own push address and key pair in your Supabase
  project (table range_push). The database checks every five minutes what's due and sends it through /api/push.
  supabase/reminders.sql sets that up.
*/

const KEY = 'range.push'
const TABLE = 'range_push'
/** The setup this version of RANGE needs. Goes up together with the number in supabase/reminders.sql. */
const SETUP = 2

export type ReminderState = 'unsupported' | 'no-sync' | 'no-setup' | 'old-setup' | 'blocked' | 'off' | 'on' | 'unknown'
export interface ReminderInfo { state: ReminderState; lastSent?: number; lastTitle?: string; waiting?: boolean }

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') as { id: string } | null } catch { return null } }
const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const missing = (e: { message?: string; code?: string } | null) => !!e && /range_push|PGRST205|42P01|schema cache/i.test(`${e.message} ${e.code}`)

/** The page where the setup SQL gets pasted, in your own project. */
export const sqlEditorUrl = () => {
  const ref = readConfig()?.url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1]
  return `https://supabase.com/dashboard/project/${ref ?? '_'}/sql/new`
}

export async function reminderInfo(): Promise<ReminderInfo> {
  if (!supported()) return { state: 'unsupported' }
  const c = await cloud()
  if (!c) return { state: 'no-sync' }
  const id = saved()?.id
  const { data, error } = await c.from(TABLE).select('last_sent_at,last_title,test_at,setup').eq('id', id ?? '-').maybeSingle()
  // The table is there but from before a newer setup.
  if (error?.code === '42703' || /setup.*does not exist/i.test(error?.message ?? '')) return { state: 'old-setup' }
  if (missing(error)) return { state: 'no-setup' }
  if (error) return { state: 'unknown' }
  if (data && data.setup < SETUP) return { state: 'old-setup' }
  if (Notification.permission === 'denied') return { state: 'blocked' }
  if (!data) return { state: 'off' }
  return { state: 'on', lastSent: data.last_sent_at ? new Date(data.last_sent_at).getTime() : undefined, lastTitle: data.last_title ?? undefined, waiting: !!data.test_at }
}

async function subscribe(id: string) {
  const c = await cloud()
  if (!c) throw new Error('Turn on Sync first. Reminders run from the same Supabase project.')
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('RANGE is still installing. Reload it and try again.')), 8000))])
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  // Each device makes its own key pair, so there's nothing to copy into a settings page.
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pub = await crypto.subtle.exportKey('raw', pair.publicKey)
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pub })
  const { error } = await c.from(TABLE).upsert({
    id, endpoint: sub.endpoint, p256dh: b64url(sub.getKey('p256dh')!), auth: b64url(sub.getKey('auth')!),
    vapid_public: b64url(pub), vapid_private: jwk.d!,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Nairobi',
    device: /android/i.test(navigator.userAgent) ? 'Phone' : 'Laptop', updated_at: new Date().toISOString(),
  })
  if (error) { await sub.unsubscribe(); throw new Error(error.message) }
  localStorage.setItem(KEY, JSON.stringify({ id, endpoint: sub.endpoint }))
}

export async function turnOn() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for RANGE in your browser’s site settings, then try again.')
  await subscribe(saved()?.id ?? crypto.randomUUID())
}

export async function turnOff() {
  const id = saved()?.id
  const reg = await navigator.serviceWorker.getRegistration()
  await (await reg?.pushManager.getSubscription())?.unsubscribe()
  localStorage.removeItem(KEY)
  const c = await cloud()
  if (c && id) { const { error } = await c.from(TABLE).delete().eq('id', id); if (error) throw new Error(error.message) }
}

/** Asks the database to send a test on its next check, so it proves the whole route with RANGE closed. */
export async function sendTest() {
  const c = await cloud(), id = saved()?.id
  if (!c || !id) throw new Error('Turn reminders on first.')
  const { error } = await c.from(TABLE).update({ test_at: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Browsers sometimes drop or change a push address. Checked each time RANGE opens, and put right quietly. */
export async function keepReminders() {
  const mine = saved() as { id: string; endpoint?: string } | null
  if (!mine || !supported() || Notification.permission !== 'granted' || !navigator.onLine) return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (reg && sub?.endpoint !== mine.endpoint) await subscribe(mine.id)
}
