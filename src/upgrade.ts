import { db, getKitOn, getKV, setKV, type Goal } from './db'
import { addDays, ymd } from './lib'
import { DEFAULT_PLAN, getPlan, guessPayday, potBalance, type PayPeriod } from './money'

/*
  Moves existing records to the payday-to-payday budget, once. Nothing is deleted: pots become goals in a line,
  and money already in the kit fund moves to the first goal as two ordinary entries you can move back.
*/

const DONE = 'moneyV6'
// Fixed ids, so two devices that upgrade before they sync write the same two entries, not four.
const MOVE_OUT = 2026122801, MOVE_IN = 2026122802

const NEW: Goal[] = [
  { id: 'phone', name: 'iPhone 16 Pro Max', target: 105000, note: '', order: 8, book: 'personal', queue: 3, sell: 30000, sellName: 'S22+' },
  { id: 'bike', name: 'Bike', target: null, note: 'Shortlist: MT-07, 390 Duke, 250NK, 450NK, CB500, Hornet 750, SV650, GSX-8S, Gixxer 250', order: 9, book: 'personal', queue: 4 },
]

export async function upgradeMoney() {
  await db.transaction('rw', db.goals, db.money, db.kv, db.ventureTasks, async () => {
    if (await getKV(DONE, false)) return
    const goals = await db.goals.toArray()
    if (!goals.length) return
    const has = (id: string) => goals.find((g) => g.id === id)

    const home = has('home'), laptop = has('laptop'), emergency = has('emergency')
    const homeGoal = { name: !home || home.name === 'Home' ? 'Home and personal' : home.name, queue: 1, wish: true }
    if (home) await db.goals.update('home', homeGoal)
    else await db.goals.put({ id: 'home', target: null, note: '', order: 6, book: 'personal', ...homeGoal })
    const laptopGoal = { name: !laptop || laptop.name === 'Laptop upgrade' ? 'Gaming laptop' : laptop.name, target: laptop?.target ?? 150000, note: '', queue: 2, sell: 25000, sellName: 'EliteBook' }
    if (laptop) await db.goals.update('laptop', laptopGoal)
    else await db.goals.put({ id: 'laptop', order: 7, book: 'personal', ...laptopGoal })
    for (const g of NEW) if (!has(g.id)) await db.goals.put(g)
    if (emergency) await db.goals.update('emergency', { monthly: 4000, step: undefined })

    const entries = await db.money.toArray()
    const kit = potBalance(entries, 'kit')
    if (kit > 0) {
      const common = { kind: 'saved' as const, date: ymd(), createdAt: Date.now() }
      await db.money.put({ ...common, id: MOVE_OUT, amount: -kit, goalId: 'kit', note: 'RANGE Kit on hold' })
      await db.money.put({ ...common, id: MOVE_IN, amount: kit, goalId: 'home', note: 'From the kit fund' })
    }

    if (!(await getKV<PayPeriod | null>('payPeriod', null))) {
      const today = ymd(), day = (await getPlan())?.payday ?? DEFAULT_PLAN.payday
      const salary = entries.filter((m) => m.kind === 'earned' && m.source === 'salary' && m.date <= today).map((m) => m.date).sort().at(-1)
      // An older salary whose next payday is about to pass says nothing about this stretch, so start from today.
      const start = salary && guessPayday(salary, day) > ymd(addDays(new Date(), 7)) ? salary : today
      await setKV('payPeriod', { start, next: guessPayday(start, day), split: true } satisfies PayPeriod)
    }
    if (!(await getKitOn())) await putKitAway()
    await setKV(DONE, true)
  })
}

interface HeldKit { lock?: string }
/** Takes RANGE Kit off Today: its month goal is kept to one side, and a one thing that's a kit step is cleared. */
async function putKitAway() {
  const lock = await getKV('monthlyLock', '')
  if (/range kit/i.test(lock)) { await setKV('kitHeld', { lock } satisfies HeldKit); await setKV('monthlyLock', '') }
  const steps = new Set((await db.ventureTasks.toArray()).map((t) => t.title))
  for (const k of ['focus', 'focusNext']) {
    const f = await getKV<{ title: string; ref?: { kind: string } } | null>(k, null)
    if (f && (f.ref?.kind === 'kit' || (!f.ref && (steps.has(f.title) || f.title === 'BRS name search + handles')))) await setKV(k, k === 'focus' ? { title: '', tag: 'TASK' } : null)
  }
}

/** The Settings switch. Off hides RANGE Kit everywhere; on brings it back as it was. */
export async function setKitOn(on: boolean) {
  await db.transaction('rw', db.kv, db.ventureTasks, async () => {
    await setKV('kitOn', on)
    if (!on) return putKitAway()
    const held = await getKV<HeldKit | null>('kitHeld', null)
    if (held?.lock && !(await getKV('monthlyLock', ''))) await setKV('monthlyLock', held.lock)
    await setKV('kitHeld', null)
  })
}
