import type { SupabaseClient, Session } from '@supabase/supabase-js'
import type { Table } from 'dexie'
import { db, dropOldChats, keepDeviceOnly, repairPots, stripDeviceOnly } from './db'
import { upgradeMoney } from './upgrade'

/*
  Local-first sync. The device's IndexedDB stays the source of truth for the UI.
  Every local change is marked dirty, pushed to one Supabase table as a JSON row,
  and changes from the other device are pulled and applied. Last change wins.
  Voice audio, uploaded videos (and stills from them) and the Gemini key never leave the device.
*/

const CFG_KEY = 'range.sync'
const DIRTY_KEY = 'range.sync.dirty'
const REMOTE = 'range_records'
const NO_SYNC_KV = new Set(['geminiKey', 'calendarUrl', 'feedCache'])

export interface SyncConfig { url: string; key: string; linked?: boolean; lastPull?: string; lastSync?: number }
export type SyncStatus = { state: 'off' | 'signed-out' | 'idle' | 'syncing' | 'error' | 'offline'; message?: string; lastSync?: number; email?: string }

const tables = () => db.tables as Table<Record<string, unknown>, unknown>[]
const tableByName = (n: string) => db.tables.find((t) => t.name === n) as Table<Record<string, unknown>, unknown> | undefined
const numericKey = (t: Table) => t.schema.primKey.auto

export const readConfig = (): SyncConfig | null => { try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null') } catch { return null } }
const writeConfig = (c: SyncConfig | null) => c ? localStorage.setItem(CFG_KEY, JSON.stringify(c)) : localStorage.removeItem(CFG_KEY)

// dirty: "table|id" -> change time
let dirty: Record<string, number> = (() => { try { return JSON.parse(localStorage.getItem(DIRTY_KEY) || '{}') } catch { return {} } })()
const saveDirty = () => localStorage.setItem(DIRTY_KEY, JSON.stringify(dirty))

let client: SupabaseClient | null = null
let applying = false
let status: SyncStatus = { state: 'off' }
const listeners = new Set<(s: SyncStatus) => void>()
const setStatus = (s: Partial<SyncStatus>) => { status = { ...status, ...s }; listeners.forEach((f) => f(status)) }
export const onStatus = (f: (s: SyncStatus) => void) => { listeners.add(f); f(status); return () => { listeners.delete(f) } }

/** Unique across devices, still a plain number so existing screens keep working. */
let lastId = 0
// Time-based for uniqueness across devices, and always rising on this device so rows added in the same millisecond never collide.
const newId = () => { lastId = Math.max(Date.now() * 1000 + Math.floor(Math.random() * 1000), lastId + 1); return lastId }

function mark(table: string, id: unknown) {
  if (applying || id === undefined || id === null) return
  if (table === 'kv' && NO_SYNC_KV.has(String(id))) return
  if (!readConfig()?.linked) return
  dirty[`${table}|${String(id)}`] = Date.now()
  saveDirty()
  schedulePush()
}

let hooked = false
function installHooks() {
  if (hooked) return
  hooked = true
  for (const t of tables()) {
    t.hook('creating', function (primKey, obj) {
      let key = primKey
      if (numericKey(t) && (obj.id === undefined || obj.id === null)) { key = newId(); obj.id = key }
      this.onsuccess = (k) => mark(t.name, k ?? key)
      return key
    })
    t.hook('updating', function (_mods, primKey) { this.onsuccess = () => mark(t.name, primKey) })
    t.hook('deleting', function (primKey) { this.onsuccess = () => mark(t.name, primKey) })
  }
}

let pushTimer: ReturnType<typeof setTimeout> | undefined
function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(() => { syncNow() }, 2500) }

// Loaded only when sync is turned on, so the app stays light for offline use.
async function makeClient(c: SyncConfig) {
  const { createClient } = await import('@supabase/supabase-js')
  client = createClient(c.url.trim().replace(/\/$/, ''), c.key.trim(), { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'range.sync.auth' } })
  return client
}

async function session(): Promise<Session | null> {
  if (!client) return null
  const { data } = await client.auth.getSession()
  return data.session
}

/** The signed-in Supabase client, or null while sync is off or signed out. Used by reminders. */
export async function cloud() { return client && readConfig()?.linked && await session() ? client : null }

/** Settles once the Supabase client is there, so something shared to RANGE as it opens doesn't look signed out. */
let ready: Promise<unknown> = Promise.resolve()

/** What RANGE's own server needs to know it's you: your session, checked against your Supabase project. Null when signed out. */
export async function identity() {
  const cfg = readConfig()
  if (cfg?.linked) await ready.catch(() => {})
  const s = cfg?.linked ? await session() : null
  return cfg && s ? { token: s.access_token, key: cfg.key.trim(), owner: `${cfg.url.trim().replace(/\/$/, '')}#${s.user.id}` } : null
}

// Voice notes, uploaded videos and stills from them stay on the device that has them.
const toRow = (r: Record<string, unknown>) => stripDeviceOnly(r)

let prepare: (() => Promise<unknown>) | null = null
/** True once this device has the other one's changes, so nothing worked out from old records replaces newer ones. */
let caughtUp = false
/** Something to work out from your records just before they go up, so it travels with them. */
export const beforePush = (f: () => Promise<unknown>) => { prepare = f }
const prepared = () => prepare?.().catch((e) => console.warn('RANGE before sync', e))

let running: Promise<void> | null = null
export function syncNow(): Promise<void> {
  if (!running) running = doSync().finally(() => { running = null })
  return running
}

async function doSync() {
  const cfg = readConfig()
  if (!cfg || !client) return setStatus({ state: 'off' })
  if (!navigator.onLine) return setStatus({ state: 'offline' })
  const s = await session()
  if (!s) return setStatus({ state: 'signed-out' })
  if (!cfg.linked) return setStatus({ state: 'idle', email: s.user.email })
  setStatus({ state: 'syncing', email: s.user.email })
  try {
    // Closing RANGE: what you logged goes first, since the phone may stop the page at any moment.
    const leaving = document.visibilityState === 'hidden'
    if (caughtUp && !leaving) await prepared()
    await push(s.user.id)
    if (caughtUp && leaving) { await prepared(); await push(s.user.id) }
    if (await pull() || !caughtUp) {
      caughtUp = true
      await prepared()
      await push(s.user.id)
    }
    const c = readConfig()!
    writeConfig({ ...c, lastSync: Date.now() })
    setStatus({ state: 'idle', lastSync: Date.now(), message: undefined })
  } catch (e) {
    setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}

/** What this device sent up since it opened, to tell its own changes from the other device's when they come back. */
const sent = new Map<string, number>()

async function push(userId: string) {
  const entries = Object.entries(dirty)
  if (!entries.length) return
  for (let i = 0; i < entries.length; i += 200) {
    const batch = entries.slice(i, i + 200)
    const rows = await Promise.all(batch.map(async ([k, ts]) => {
      const [tbl, id] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]
      const t = tableByName(tbl)
      const local = t ? await t.get(numericKey(t) ? Number(id) : id) : undefined
      return { user_id: userId, tbl, id, data: local ? toRow(local) : null, deleted: !local, updated_at: ts }
    }))
    const { error } = await client!.from(REMOTE).upsert(rows, { onConflict: 'user_id,tbl,id' })
    if (error) throw new Error(error.message)
    for (const r of rows) sent.set(`${r.tbl}|${r.id}`, r.updated_at)
    // Only clear entries that didn't change again while we were pushing.
    for (const [k, ts] of batch) if (dirty[k] === ts) delete dirty[k]
    saveDirty()
  }
}

type RemoteRow = { tbl: string; id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: number; synced_at: string }

async function fetchSince(since?: string) {
  const out: RemoteRow[] = []
  for (let from = 0; ; from += 1000) {
    let q = client!.from(REMOTE).select('tbl,id,data,deleted,updated_at,synced_at').order('synced_at', { ascending: true }).range(from, from + 999)
    if (since) q = q.gt('synced_at', since)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    out.push(...(data as RemoteRow[]))
    if (!data || data.length < 1000) break
  }
  return out
}

async function apply(rows: RemoteRow[]) {
  if (!rows.length) return
  applying = true
  try {
    await db.transaction('rw', db.tables, async () => {
      for (const r of rows) {
        const t = tableByName(r.tbl)
        if (!t) continue
        if (r.tbl === 'kv' && NO_SYNC_KV.has(r.id)) continue
        const localTs = dirty[`${r.tbl}|${r.id}`]
        if (localTs && localTs > r.updated_at) continue // our newer change will be pushed
        const key = numericKey(t) ? Number(r.id) : r.id
        if (r.deleted || !r.data) { await t.delete(key); continue }
        const existing = await t.get(key)
        await t.put(keepDeviceOnly({ ...r.data }, existing))
        delete dirty[`${r.tbl}|${r.id}`]
      }
    })
    saveDirty()
  } finally { applying = false }
}

/** Brings the other device's changes in. True when there were any. */
async function pull() {
  const cfg = readConfig()!
  // A minute of overlap covers rows committed slightly out of order.
  const since = cfg.lastPull ? new Date(new Date(cfg.lastPull).getTime() - 60_000).toISOString() : undefined
  const rows = await fetchSince(since)
  await apply(rows)
  if (rows.length) writeConfig({ ...readConfig()!, lastPull: rows[rows.length - 1].synced_at })
  return rows.some((r) => (!cfg.lastPull || r.synced_at > cfg.lastPull) && sent.get(`${r.tbl}|${r.id}`) !== Number(r.updated_at))
}

function markAll() {
  return Promise.all(tables().map(async (t) => {
    const keys = await t.toCollection().primaryKeys()
    const now = Date.now()
    for (const k of keys) if (!(t.name === 'kv' && NO_SYNC_KV.has(String(k)))) dirty[`${t.name}|${String(k)}`] = now
  })).then(saveDirty)
}

/* ---------- setup flow used by Settings ---------- */

export async function connect(url: string, key: string) {
  const c: SyncConfig = { url, key }
  await makeClient(c)
  // Cheap check that the URL, key and table are right before saving. Signed out, the table
  // correctly refuses us ("permission denied"), which proves it exists and the key works.
  const { error } = await client!.from(REMOTE).select('id').limit(1)
  if (error && !/permission denied|row-level security|JWT expired/i.test(error.message ?? '')) {
    client = null
    if (/range_records|PGRST205|schema cache/i.test(`${error.message} ${error.code}`)) throw new Error('Connected, but the range_records table is missing. Run the setup SQL in your Supabase project first.')
    if (/api key|apikey|JWT/i.test(error.message ?? '')) throw new Error('Supabase refused that key. Copy the publishable key again.')
    throw new Error(error.message || "Couldn't reach that project URL.")
  }
  writeConfig(c)
  setStatus({ state: 'signed-out' })
}

export async function signIn(email: string, password: string, create: boolean) {
  if (!client) throw new Error('Connect to Supabase first.')
  const res = create ? await client.auth.signUp({ email, password }) : await client.auth.signInWithPassword({ email, password })
  if (res.error) throw new Error(res.error.message)
  if (create && !res.data.session) return 'confirm' as const
  setStatus({ state: 'idle', email })
  return 'ok' as const
}

/** How much the cloud already holds for this account: decides first-device vs second-device setup. */
export async function cloudCount() {
  const { count, error } = await client!.from(REMOTE).select('id', { head: true, count: 'exact' })
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** First device: upload everything on this device. */
export async function linkAsSource() {
  writeConfig({ ...readConfig()!, linked: true })
  await markAll()
  await syncNow()
}

/** Second device: replace this device's data with the cloud copy (the Gemini key stays). */
export async function linkFromCloud() {
  const rows = await fetchSince()
  applying = true
  try {
    await db.transaction('rw', db.tables, async () => {
      const keep = (await db.kv.bulkGet(['geminiKey', 'calendarUrl'])).filter((k) => !!k)
      for (const t of db.tables) await t.clear()
      if (keep.length) await db.kv.bulkPut(keep)
    })
  } finally { applying = false }
  dirty = {}; saveDirty()
  await apply(rows)
  // A cloud copy saved by an older version of the app gets its goals turned into pots.
  await repairPots()
  writeConfig({ ...readConfig()!, linked: true, lastPull: rows.length ? rows[rows.length - 1].synced_at : undefined, lastSync: Date.now() })
  // After linking, so what it changes goes back up to the cloud copy.
  await upgradeMoney()
  await dropOldChats()
  setStatus({ state: 'idle', lastSync: Date.now() })
}

export async function signOut() {
  await client?.auth.signOut()
  const c = readConfig()
  if (c) writeConfig({ url: c.url, key: c.key })
  setStatus({ state: 'signed-out', email: undefined })
}

export function disconnect() {
  client?.auth.signOut()
  client = null
  writeConfig(null)
  dirty = {}; saveDirty()
  setStatus({ state: 'off', email: undefined, lastSync: undefined })
}

/** Called once at startup. */
export async function initSync() {
  installHooks()
  const cfg = readConfig()
  if (!cfg) return setStatus({ state: 'off' })
  ready = makeClient(cfg)
  await ready
  setStatus({ lastSync: cfg.lastSync })
  syncNow()
  addEventListener('online', () => syncNow())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || Object.keys(dirty).length) syncNow() })
  setInterval(() => { if (document.visibilityState === 'visible') syncNow() }, 60_000)
}

/** After importing a backup, the whole device should be re-uploaded. */
export async function afterImport() { if (readConfig()?.linked) { await markAll(); schedulePush() } }
