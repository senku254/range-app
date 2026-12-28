import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKitOn, getKV, KIT_PATH, setKV, type Bill, type BoardItem, type Cadence, type MoneyEntry } from '../db'
import { kes, monthName, monthShort, num, vibrate, ymd } from '../lib'
import { daysBetween, dueText, monthOf, shortDay as short } from '../life'
import {
  CATEGORIES, DEFAULT_FULIZA, DEFAULT_PLAN, DEFAULT_PRESETS, coolingLeft, currentGoal, envTone, envelope, forgetPayee, getCurrentGoal, getFuliza, getMoneyLeft, getPayeeCats, getPlan, getPresets,
  guessPayday, habitLines, isEveryday, KIT_POTS, payBill, potBalance, potMonthly, removeEntry, rememberPayee, sourceLabel, wishFor,
  type Category, type Fuliza, type MoneyLeft, type MoneyPlan, type PayPeriod, type Preset,
} from '../money'
import { Icon, Seg } from '../ui/bits'
import { PageHero, PageTabs, Section, Stat, useToast } from '../ui/layout'
import Goals, { buyItem, itemWhen, PriceEdit } from './Goals'
import { logPreset, openMoneyLog } from './MoneyLog'
import { toast as toastUndo } from '../ui/toast'
import { MoneyLeftFold, PeriodCard, SplitCard, TopUp, weekToClose, WhereItSits } from './Payday'

type Tab = 'week' | 'goals' | 'plan' | 'wishlist' | 'month'
const TABS = [['week', 'Week'], ['goals', 'Goals'], ['plan', 'Plan'], ['wishlist', 'Wishlist'], ['month', 'Month']] as const
export default function Money({ sub }: { sub?: string }) {
  const [tab, setTab] = useState<Tab>(sub === 'pots' ? 'goals' : TABS.some(([k]) => k === sub) ? sub as Tab : 'week')
  const today = ymd()
  const entries = useLiveQuery(() => db.money.orderBy('createdAt').reverse().toArray(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const left = useLiveQuery(() => getMoneyLeft(today), [today])
  const env = entries && left ? envelope(entries, cap, today, left.daily) : null
  const tone = env ? envTone(env.pct) : 'var(--bone)'
  const over = !!env && env.safe < 0

  return (
    <>
      <PageHero art="kit" title={env ? `KES ${kes(Math.abs(env.safe))}` : ' '}
        sub={env ? `${over ? 'Over for today' : 'Safe to spend today'}. KES ${kes(env.spent)} of ${kes(env.weekCap)} spent this week, ${env.daysLeft} day${env.daysLeft === 1 ? '' : 's'} left.` : ' '}>
        <div style={{ maxWidth: 620 }}><Seg pct={(env?.pct ?? 0) * 100} h={12} color={tone} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8, marginTop: 18, maxWidth: 520 }}>
          <button className="btn light" style={{ padding: 0 }} onClick={() => openMoneyLog({ mode: 'spend' })}><Icon name="plus" size={16} color="#0B0B0C" />Spend</button>
          <button className="btn" style={{ background: 'rgba(11,11,12,.6)', padding: 0 }} onClick={() => openMoneyLog({ mode: 'income' })}><Icon name="plus" size={16} />Money in</button>
          <button className="btn" style={{ background: 'rgba(11,11,12,.6)', padding: 0 }} onClick={() => openMoneyLog({ mode: 'mpesa' })}>M-Pesa text</button>
        </div>
      </PageHero>
      <PageTabs tabs={TABS} value={tab} onChange={(t) => { setTab(t); history.replaceState(null, '', `#/money/${t}`) }} label="Money" />
      <div className="page" style={{ paddingTop: 'var(--s3)' }}>
        {plan === null && <Setup />}
        {tab === 'week' && entries && env && <Week entries={entries} cap={cap} left={left!} />}
        {tab === 'goals' && entries && left && <Goals entries={entries} plan={plan ?? DEFAULT_PLAN} left={left} />}
        {tab === 'plan' && entries && env && plan !== undefined && <PlanTab entries={entries} plan={plan ?? DEFAULT_PLAN} left={left!} weekLeft={env.left} />}
        {tab === 'wishlist' && entries && left && <Wishlist entries={entries} plan={plan ?? DEFAULT_PLAN} left={left} />}
        {tab === 'month' && entries && <Month entries={entries} />}
      </div>
    </>
  )
}

/* ───────────── set-up, once ───────────── */

function Setup() {
  const [salary, setSalary] = useState('65,000')
  const [payday, setPayday] = useState(() => guessPayday(ymd(), DEFAULT_PLAN.payday))
  const [cap, setCap] = useState('750')
  const [rent, setRent] = useState('18,000')
  const [rentDay, setRentDay] = useState('5')
  const [loan, setLoan] = useState('7,000')
  const [loanEnds, setLoanEnds] = useState('2027-04')
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const p: MoneyPlan = { ...DEFAULT_PLAN, salary: num(salary), payday: payday ? Number(payday.slice(8)) : DEFAULT_PLAN.payday, dailyCap: num(cap) || 750 }
    const bills = await db.bills.toArray()
    const now = new Date()
    // This month's date for that day (or the month's last day), or next month's if it has passed.
    const on = (y: number, m: number, day: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()))
    const dueOn = (day: number) => { const d = on(now.getFullYear(), now.getMonth(), day); return ymd(ymd(d) < ymd(now) ? on(now.getFullYear(), now.getMonth() + 1, day) : d) }
    if (num(rent) && !bills.some((b) => /rent/i.test(b.name))) await db.bills.add({ name: 'Rent', amount: num(rent), cadence: 'monthly', due: dueOn(num(rentDay) || 1), logToMoney: true, createdAt: Date.now() })
    if (num(loan) && !bills.some((b) => /loan/i.test(b.name))) {
      const [y, m] = loanEnds.split('-').map(Number)
      await db.bills.add({ name: 'Loan', amount: num(loan), cadence: 'monthly', due: dueOn(p.payday), ends: ymd(new Date(y, m, 0)), logToMoney: true, createdAt: Date.now() })
    }
    await setKV('moneyPlan', p)
    if (payday > ymd()) await setKV('payPeriod', { start: ymd(), next: payday, split: true } satisfies PayPeriod)
    vibrate([30, 40, 30])
  }
  const f = (label: string, v: string, set: (v: string) => void, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{label}</span><input className="input" inputMode="numeric" value={v} onChange={(e) => set(e.target.value)} {...extra} /></label>
  )
  return (
    <form onSubmit={save} className="card cut stack" style={{ gap: 16, maxWidth: 760, marginBottom: 'var(--s5)', borderColor: 'var(--bone)' }}>
      <div><h2 className="h-section">Check these, then RANGE does the maths.</h2></div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Salary · KES', salary, setSalary)}{f('Next payday', payday, setPayday, { type: 'date', inputMode: undefined })}{f('Daily cap · KES', cap, setCap)}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Rent · KES', rent, setRent)}{f('Rent due · day', rentDay, setRentDay)}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Loan · KES a month', loan, setLoan)}{f('Last loan payment', loanEnds, setLoanEnds, { type: 'month', inputMode: undefined })}</div>
      <p className="small" style={{ margin: 0 }}>Rent and the loan become bills (Plan tab). The loan drops off by itself after its last month.</p>
      <button className="btn primary cut stamp" style={{ height: 52 }}>Looks right</button>
    </form>
  )
}

/* ───────────── week ───────────── */

function Week({ entries, cap, left }: { entries: MoneyEntry[]; cap: number; left: MoneyLeft }) {
  const today = left.today
  const env = envelope(entries, cap, today, left.daily)
  const presets = useLiveQuery(() => getPresets(), [])
  const fuliza = useLiveQuery(() => getFuliza(), [])
  const [toast, show] = useToast()
  const week = entries.filter((m) => m.date >= env.days[0] && m.date <= env.days[6])
  const cats = new Map<string, number>()
  for (const m of week.filter(isEveryday)) cats.set(m.category ?? 'Other', (cats.get(m.category ?? 'Other') ?? 0) + m.amount)
  const catList = [...cats.entries()].sort((a, b) => b[1] - a[1])
  const big = week.filter((m) => m.kind === 'spent' && !isEveryday(m))
  const tap = async (p: Preset) => { if (await logPreset(p)) show(`${p.label} · KES ${kes(p.amount)} logged`) }
  return (
    <div className="grid-12">
      <Section className="c7" label="One tap logs it" title="Your usual">
        <div className="card">
          <div className="chips">{(presets ?? DEFAULT_PRESETS).map((p) => <button key={p.label} className="chip" onClick={() => tap(p)} style={{ height: 48 }}>{p.label}{p.amount ? ` · ${kes(p.amount)}` : ' · …'}</button>)}</div>
          <p className="small" style={{ margin: '12px 0 0' }}>Edit these in Plan. Anything else: Spend, or share the M-Pesa text to RANGE.</p>
        </div>
        {toast}
        <div style={{ marginTop: 'var(--gap)' }}><TopUp left={left} /></div>
      </Section>

      <Section className="c5" label={`${kes(cap)} a day, ${kes(cap * 7)} a week`} title="This week">
        <div className="card">
          <div className="row" style={{ gap: 6, alignItems: 'flex-end' }} role="img" aria-label={`Spending per day this week against KES ${cap}`}>
            {env.days.map((d, i) => {
              const v = env.perDay[i]
              const h = Math.min(120, v / (cap * 1.6) * 120)
              const isToday = d === today
              return (
                <div key={d} className="stack" style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 12, color: v > cap ? 'var(--orange)' : 'var(--faint)' }}>{v ? kes(v) : ''}</span>
                  <div style={{ width: '100%', height: 120, position: 'relative', display: 'flex', alignItems: 'flex-end' }}>
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 120 / 1.6, borderTop: '1px dashed #4A4D53' }} />
                    <div style={{ width: '100%', height: Math.max(v ? 3 : 0, h), background: v > cap ? 'var(--orange)' : isToday ? 'var(--bone)' : '#5A5D63' }} />
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: isToday ? 'var(--bone)' : 'var(--dim)' }}>{'MTWTFSS'[i]}</span>
                </div>
              )
            })}
          </div>
          <p className="small" style={{ margin: '12px 0 0' }}>The dashed line is {kes(cap)}, the most for any day. A heavy day lowers the days after it; a quiet one grows Sunday’s leftovers for your goal.</p>
        </div>
      </Section>

      <CloseWeek entries={entries} cap={cap} left={left} />

      <Section className="c7" label="Everyday spending, this week" title="Where it went">
        <div className="card rows">
          {catList.map(([c, v]) => (
            <div key={c} className="row-item" style={{ minHeight: 48 }}>
              <span style={{ width: 130, flexShrink: 0, fontSize: 15 }}>{c}</span>
              <div style={{ flex: 1 }}><Seg pct={v / Math.max(1, env.spent) * 100} h={6} color="var(--bone)" /></div>
              <span className="mono" style={{ fontSize: 14, width: 70, textAlign: 'right' }}>{kes(v)}</span>
            </div>
          ))}
          {!catList.length && <p className="empty">Nothing yet this week. Tap your usual above when you pay.</p>}
          {big.length > 0 && <p className="small" style={{ margin: '10px 0 0' }}>Outside the cap this week: {big.map((m) => `${m.note || m.category} ${kes(m.amount)}`).join(' · ')}</p>}
        </div>
      </Section>

      <Section className="c5" label="This month" title="Habits to watch"><Habits entries={entries} /></Section>
      {fuliza && fuliza.owed > 0 && <Section className="c5" label="Borrowed" title="Fuliza"><FulizaCard f={fuliza} /></Section>}

      <Section className="c7" label="Latest first" title="Recent"><Recent entries={entries.slice(0, 15)} /></Section>
      <MoneyLeftFold left={left} />
    </div>
  )
}

/**
 * Sunday evening (or Monday and Tuesday, for last week): close the week and send what's left to the current goal.
 * Not earlier on Sunday, so the day's spending is in before the leftovers are worked out.
 */
function CloseWeek({ entries, cap, left: money }: { entries: MoneyEntry[]; cap: number; left: MoneyLeft }) {
  const now = new Date()
  const target = weekToClose(now)
  const env = target ? envelope(entries, cap, target) : null
  const closed = useLiveQuery(() => getKV<string[]>('weeksClosed', []), [])
  const goal = useLiveQuery(() => getCurrentGoal(), [])
  if (!env || !closed || closed.includes(env.days[0])) return null
  // Only what's truly spare can go: when money is short until payday, an unspent week stays where it is.
  const left = Math.max(0, Math.min(env.left, money.balance === undefined ? env.left : money.spare))
  const close = async (sweep: boolean) => {
    if (sweep && left && goal) await db.money.add({ kind: 'saved', amount: left, goalId: goal.id, note: `Week of ${short(env.days[0])}: what was left`, date: ymd(), createdAt: Date.now() })
    await setKV('weeksClosed', [...closed.slice(-20), env.days[0]])
    vibrate([30, 40, 30])
  }
  return (
    <Section className="c12" label={`Week of ${short(env.days[0])}`} title={env.left >= 0 ? `KES ${kes(env.spent)} of ${kes(env.weekCap)}. Under the cap.` : `KES ${kes(env.spent)} of ${kes(env.weekCap)}. Over by ${kes(-env.left)}.`}>
      <div className="card">
        <p className="body" style={{ margin: 0 }}>{left && goal ? `KES ${kes(left)} is left over. It can go to ${goal.name}.${now.getDay() === 0 ? ' Log anything else from today first.' : ''}` : env.left > 0 ? 'What’s left is needed before payday, so it stays where it is.' : 'Nothing left over this time. A new week starts Monday.'}</p>
        <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          {left > 0 && goal && <button className="btn light" onClick={() => close(true)}>Move KES {kes(left)} to {goal.name}</button>}
          <button className="btn" onClick={() => close(false)}>{left ? 'Keep it for spending' : 'Close the week'}</button>
        </div>
      </div>
    </Section>
  )
}

function Habits({ entries }: { entries: MoneyEntry[] }) {
  const month = ymd().slice(0, 7)
  const rows = entries.filter((m) => m.kind === 'spent' && m.date.startsWith(month))
  const fees = rows.filter((m) => m.category === 'Fees').reduce((a, b) => a + b.amount, 0)
  const list = habitLines(rows)
  return (
    <div className="card rows">
      {list.map((r) => (
        <div key={r.key} className="kv">
          <span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>{r.key} <span className="small">× {r.n}</span></span>{r.extra > 0 && <span className="small" style={{ color: 'var(--orange)' }}>KES {kes(r.extra)} more than the matatu would have cost</span>}</span>
          <span className="mono">{kes(r.total)}</span>
        </div>
      ))}
      {fees > 0 && <div className="kv"><span style={{ fontSize: 16 }}>M-Pesa and Fuliza fees</span><span className="mono">{kes(fees)}</span></div>}
      {!list.length && !fees && <p className="empty">Your Uber boda rides, snacks and lunches show up here once you log them, with what the cheaper option would have cost.</p>}
    </div>
  )
}

function FulizaCard({ f }: { f: Fuliza }) {
  const [edit, setEdit] = useState(false)
  const [owed, setOwed] = useState(String(f.owed))
  return (
    <div className="card cut" style={{ borderColor: f.owed ? 'var(--orange)' : undefined }}>
      <div className="row" style={{ alignItems: 'baseline', gap: 8 }}><span className="dot" style={{ fontSize: 40, lineHeight: .9, color: f.owed ? 'var(--orange)' : 'var(--bone)' }}>{kes(f.owed)}</span><span className="small">owed of a {kes(f.limit)} limit{f.due && f.owed ? ` · due ${short(f.due)}` : ''}</span></div>
      <div style={{ marginTop: 10 }}><Seg pct={f.owed / f.limit * 100} h={6} color="var(--orange)" /></div>
      <p className="small" style={{ margin: '10px 0 0' }}>{f.owed ? 'Fuliza charges every day it stays open. Clearing it comes before any spending above the cap.' : 'Clear. Keep it that way: Fuliza fees are money for nothing.'}</p>
      {edit ? (
        <form className="row" style={{ gap: 8, marginTop: 12 }} onSubmit={async (e) => { e.preventDefault(); await setKV('fuliza', { ...f, owed: num(owed), asOf: ymd(), updatedAt: Date.now() }); setEdit(false) }}>
          <input className="input" aria-label="Fuliza owed" inputMode="numeric" value={owed} onChange={(e) => setOwed(e.target.value)} style={{ maxWidth: 140 }} /><button className="btn sm light">Save</button>
        </form>
      ) : (
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          {f.owed > 0 && <button className="btn sm light" onClick={() => setKV('fuliza', { ...f, owed: 0, due: undefined, asOf: ymd(), updatedAt: Date.now() })}>Paid it off</button>}
          <button className="btn sm" onClick={() => { setOwed(String(f.owed)); setEdit(true) }}>Correct it</button>
        </div>
      )}
    </div>
  )
}

const KIND_LABEL = (m: MoneyEntry) => m.kind === 'earned' ? sourceLabel(m.source) : m.kind === 'saved' ? (m.amount < 0 ? 'out of a goal' : 'to a goal') : m.big ? 'big one-off' : (m.category ?? 'spent')
const KIND_COLOR = (m: MoneyEntry) => m.kind === 'earned' ? 'var(--bone)' : m.kind === 'saved' ? 'var(--ochre)' : m.big ? 'var(--orange)' : 'var(--dim)'

/** What a spend was and where it belongs, put right after it was logged. RANGE remembers the category for next time. */
function EditSpend({ m, onDone }: { m: MoneyEntry; onDone: () => void }) {
  const [note, setNote] = useState(m.note)
  const [cat, setCat] = useState(m.category ?? 'Other')
  return (
    <form className="stack" style={{ gap: 10, padding: '12px 0', width: '100%' }} onSubmit={async (e) => {
      e.preventDefault()
      // An M-Pesa text is known by who was paid; anything typed, by what you called it.
      const who = (m.code ? m.payee : note.trim()) ?? '', before = await getPayeeCats()
      await db.money.update(m.id!, { note: note.trim(), category: cat, ...(!m.code && { payee: note.trim() || undefined }) })
      await rememberPayee(who, cat as Category)
      vibrate(20); toastUndo('Spend updated', async () => { await db.money.put(m); await forgetPayee(who, cat as Category, before) }); onDone()
    }}>
      <label className="field"><span className="label">What it was · KES {kes(m.amount)}, {short(m.date)}</span><input className="input" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="SD card, lunch, a gift" /></label>
      <label className="field"><span className="label">Category</span><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn sm" onClick={onDone}>Cancel</button><button className="btn sm light">Save</button></div>
    </form>
  )
}

/** A category's total, which opens to the spends inside it. */
function CategoryRow({ name, total, pct, color, spends }: { name: string; total: number; pct: number; color: string; spends: MoneyEntry[] }) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<number>()
  return (
    <div>
      <button className="row-item" aria-expanded={open} onClick={() => setOpen(!open)} style={{ minHeight: 48, width: '100%', textAlign: 'left', background: 'none', border: 0, paddingInline: 0, color: 'inherit', cursor: 'pointer' }}>
        <span style={{ width: 130, flexShrink: 0, fontSize: 15 }}>{name}</span>
        <span style={{ flex: 1 }}><Seg pct={pct} h={6} color={color} /></span>
        <span className="mono" style={{ fontSize: 14, width: 80, textAlign: 'right' }}>{kes(total)}</span>
      </button>
      {open && <div style={{ padding: '0 0 10px 14px' }}>
        {spends.map((m) => edit === m.id ? <EditSpend key={m.id} m={m} onDone={() => setEdit(undefined)} /> : (
          <div key={m.id} className="row" style={{ gap: 12, minHeight: 44 }}>
            <span className="small" style={{ flex: 1, minWidth: 0 }}><span style={{ color: 'var(--bone)', fontSize: 15 }}>{m.note || 'No label'}</span> · {short(m.date)}</span>
            <span className="mono" style={{ fontSize: 14 }}>{kes(m.amount)}</span>
            <button className="textbtn quiet" aria-label={`Edit ${m.note || 'spend with no label'}, KES ${kes(m.amount)}`} onClick={() => setEdit(m.id)}>Edit</button>
          </div>
        ))}
      </div>}
    </div>
  )
}

function Recent({ entries }: { entries: MoneyEntry[] }) {
  return (
    <div className="card rows">
      {entries.map((m) => (
        <div key={m.id} className="row-item">
          <div style={{ flex: 1, minWidth: 0 }}><div className="t" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.note || 'No note'}</div><div className="s"><span style={{ color: KIND_COLOR(m) }}>{KIND_LABEL(m)}</span> · {short(m.date)}{m.code ? ' · M-Pesa' : ''}</div></div>
          <span className="mono" style={{ fontSize: 15, color: m.kind === 'earned' ? 'var(--bone)' : undefined }}>{m.kind === 'spent' ? '−' : m.kind === 'earned' ? '+' : ''}{kes(Math.abs(m.amount))}</span>
          <button className="iconbtn" aria-label="Delete entry" onClick={() => removeEntry(m)}><Icon name="x" size={16} /></button>
        </div>
      ))}
      {!entries.length && <p className="empty">Nothing logged yet.</p>}
    </div>
  )
}

/* ───────────── plan: payday, bills, Fuliza, your numbers ───────────── */

function PlanTab({ entries, plan, left, weekLeft }: { entries: MoneyEntry[]; plan: MoneyPlan; left: MoneyLeft; weekLeft: number }) {
  const fuliza = useLiveQuery(() => getFuliza(), []) ?? DEFAULT_FULIZA
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? []
  const saved = goals.reduce((a, g) => a + potBalance(entries, g.id), 0)
  const { period } = left
  const split = <Section className="c7" title={period.split ? `When ${monthOf(period.next)}’s salary lands` : `Split ${monthOf(period.start)}’s salary`}><SplitCard key={`${period.start}-${period.split}`} entries={entries} plan={plan} left={left} /></Section>
  return (
    <div className="grid-12">
      {!period.split && split}
      <Section className={period.split ? 'c7' : 'c5'} title={`${short(period.start)} to ${short(period.next)}`}><PeriodCard left={left} /></Section>
      <Section className="c5" title="Where the money sits"><WhereItSits left={left} weekLeft={weekLeft} goals={saved} /></Section>
      {period.split && split}
      <Section className={period.split ? 'c5' : 'c7'} label="Rent, loan, subscriptions" title="Bills"><Bills /></Section>
      <Section className="c7" label="The numbers everything runs on" title="Your plan"><PlanForm plan={plan} /></Section>
      <Section className="c5" label="Borrowed" title="Fuliza"><FulizaCard f={fuliza} /></Section>
      <Section className="c12" label="Your one-tap spends" title="Your usual"><PresetEditor /></Section>
    </div>
  )
}

const CADENCE: [Cadence, string][] = [['monthly', 'Monthly'], ['yearly', 'Yearly'], ['once', 'Once']]
function Bills() {
  const bills = useLiveQuery(() => db.bills.orderBy('due').toArray(), [])
  const [adding, setAdding] = useState(false)
  const [toast, show] = useToast()
  const today = ymd()
  const pay = async (b: Bill) => { vibrate([30, 40, 30]); await payBill(b, today); show(b.logToMoney === false ? `${b.name} marked paid` : `${b.name} paid · KES ${kes(b.amount)} logged under Bills`) }
  return (
    <div className="card">
      {!bills?.length && !adding && <p className="empty">Rent, the loan, internet, phone, subscriptions and yearly renewals. They come off the top of each salary.</p>}
      <div className="rows">
        {bills?.map((b) => {
          const n = daysBetween(today, b.due)
          const tone = n < 0 ? 'var(--red)' : n <= 2 ? 'var(--orange)' : n <= 7 ? 'var(--bone)' : 'var(--dim)'
          return (
            <div key={b.id} className="row-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="t">{b.name}</div>
                <div className="s"><b style={{ color: tone }}>{dueText(b.due, today)}</b> · KES {kes(b.amount)} · {b.cadence}{b.ends ? ` · last ${short(b.ends)}` : ''}{b.logToMoney === false ? ' · logged from M-Pesa' : ''}</div>
              </div>
              <button className={`btn sm${n <= 2 ? ' light' : ''}`} onClick={() => pay(b)}>Paid</button>
              <button className="iconbtn" aria-label={`Delete ${b.name}`} onClick={() => db.bills.delete(b.id!)}><Icon name="x" size={16} /></button>
            </div>
          )
        })}
      </div>
      {adding ? <BillForm onDone={() => setAdding(false)} /> : <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add a bill</button>}
      {toast}
    </div>
  )
}

function BillForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [cadence, setCadence] = useState<Cadence>('monthly')
  const [due, setDue] = useState(ymd())
  const [ends, setEnds] = useState('')
  const [log, setLog] = useState(true)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !num(amount)) return
    const [y, m] = ends.split('-').map(Number)
    await db.bills.add({ name: name.trim(), amount: num(amount), cadence, due, logToMoney: log, ends: ends ? ymd(new Date(y, m, 0)) : undefined, createdAt: Date.now() })
    onDone()
  }
  return (
    <form onSubmit={save} className="stack" style={{ gap: 14, marginTop: 14, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: 2 }}><span className="label">Bill</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Home internet" /></label>
        <label className="field" style={{ flex: 1 }}><span className="label">KES</span><input className="input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="3,000" /></label>
      </div>
      <div className="field"><span className="label">Repeats</span><div className="chips">{CADENCE.map(([k, l]) => <button type="button" key={k} className={`chip${cadence === k ? ' on' : ''}`} onClick={() => setCadence(k)}>{l}</button>)}</div></div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Next due</span><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value || ymd())} /></label>
        {cadence === 'monthly' && <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Last payment · optional</span><input className="input" type="month" value={ends} onChange={(e) => setEnds(e.target.value)} /></label>}
      </div>
      <div className="field"><span className="label">When you tap Paid</span><div className="chips">
        <button type="button" className={`chip${log ? ' on' : ''}`} onClick={() => setLog(true)}>Log it in Money</button>
        <button type="button" className={`chip${!log ? ' on' : ''}`} onClick={() => setLog(false)}>The M-Pesa text logs it</button>
      </div></div>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save bill</button></div>
    </form>
  )
}

type PlanDraft = Record<'salary' | 'payday' | 'dailyCap' | 'family' | 'goal' | 'later', string>
function PlanForm({ plan }: { plan: MoneyPlan }) {
  // Shows the saved plan, which can arrive after the form opens, until you start typing.
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const v: PlanDraft = draft ?? { salary: String(plan.salary), payday: String(plan.payday), dailyCap: String(plan.dailyCap), family: String(plan.family), goal: String(plan.goal), later: String(plan.goalStep.amount) }
  const [saved, setSaved] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    await setKV('moneyPlan', { salary: num(v.salary), payday: Math.min(31, Math.max(1, num(v.payday))), dailyCap: num(v.dailyCap) || 750, family: num(v.family), goal: num(v.goal), goalStep: { ...plan.goalStep, amount: num(v.later) } } satisfies MoneyPlan)
    setDraft(null); setSaved(true); vibrate(20)
  }
  const f = (k: keyof PlanDraft, label: string) => <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{label}</span><input className="input" inputMode="numeric" value={v[k]} onChange={(e) => { setDraft({ ...v, [k]: e.target.value }); setSaved(false) }} /></label>
  return (
    <form onSubmit={save} className="card stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('salary', 'Salary, KES')}{f('dailyCap', 'Most in a day, KES')}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('goal', 'To the current goal')}{f('later', `From ${monthOf(plan.goalStep.from)} ${plan.goalStep.from.slice(0, 4)}`)}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('family', 'Family, per salary')}{f('payday', 'Usual payday, day')}</div>
      <p className="small" style={{ margin: 0 }}>The usual day is only a first guess for the next payday. You set the real date above. What goes to Emergency is in Goals.</p>
      <button className="btn light" style={{ alignSelf: 'flex-start' }}>{saved ? 'Saved' : 'Save'}</button>
    </form>
  )
}

function PresetEditor() {
  const presets = useLiveQuery(() => getPresets(), [])
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [cat, setCat] = useState<Category>('Food')
  const [alt, setAlt] = useState('')
  if (!presets) return null
  const save = (list: Preset[]) => setKV('moneyPresets', list)
  return (
    <div className="card">
      <div className="rows">
        {presets.map((p, i) => (
          <div key={p.label} className="row-item" style={{ minHeight: 52 }}>
            <div style={{ flex: 1, minWidth: 0 }}><div className="t">{p.label}</div><div className="s">{p.category}{p.amount ? ` · KES ${kes(p.amount)}` : ' · asks for the amount'}{p.alt ? ` · cheaper option ${kes(p.alt)}` : ''}</div></div>
            <button className="iconbtn" aria-label={`Move ${p.label} up`} disabled={i === 0} style={{ transform: 'rotate(-90deg)', opacity: i === 0 ? .3 : 1 }} onClick={() => { const l = [...presets]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; save(l) }}><Icon name="arrow" size={16} /></button>
            <button className="iconbtn" aria-label={`Remove ${p.label}`} onClick={() => save(presets.filter((x) => x !== p))}><Icon name="x" size={16} /></button>
          </div>
        ))}
      </div>
      <form className="stack" style={{ gap: 10, marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }} onSubmit={(e) => { e.preventDefault(); if (!label.trim()) return; save([...presets.filter((p) => p.label !== label.trim()), { label: label.trim(), amount: num(amount), category: cat, alt: num(alt) || undefined }]); setLabel(''); setAmount(''); setAlt('') }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: 2, minWidth: 140 }}><span className="label">New one-tap spend</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Bread for breakfast" /></label>
          <label className="field" style={{ flex: 1, minWidth: 90 }}><span className="label">KES</span><input className="input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="blank asks" /></label>
          <label className="field" style={{ flex: 1, minWidth: 90 }}><span className="label">Cheaper option</span><input className="input" inputMode="numeric" value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="optional" /></label>
        </div>
        <div className="chips">{CATEGORIES.slice(0, 8).map((c) => <button type="button" key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
        <button className="btn sm light" style={{ alignSelf: 'flex-start' }}>Add</button>
      </form>
    </div>
  )
}

/* ───────────── wishlist ───────────── */

function Wishlist({ entries, plan, left }: { entries: MoneyEntry[]; plan: MoneyPlan; left: MoneyLeft }) {
  const items = useLiveQuery(() => db.board.orderBy('order').toArray(), [])
  const pots = useLiveQuery(() => db.goals.orderBy('order').toArray(), []) ?? []
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [potId, setPotId] = useState('home')
  const kitOn = useLiveQuery(() => getKitOn(), [])
  const now = Date.now()
  const current = currentGoal(pots, entries, items ?? [])
  // Things to buy hang off a list goal; the ones with a price of their own don't need a wishlist.
  const choices = pots.filter((p) => !p.boughtAt && (kitOn || !KIT_POTS.includes(p.id)))
  const open = (items ?? []).filter((i) => i.status === 'next')
  const later = (items ?? []).filter((i) => i.status === 'later')
  const bought = (items ?? []).filter((i) => i.status === 'done')
  const swap = async (w: BoardItem, by: -1 | 1) => {
    const list = [...open], i = list.indexOf(w), other = list[i + by]
    if (!other) return
    list[i] = other; list[i + by] = w
    const places = open.map((x) => x.order).sort((a, b) => a - b)
    await db.transaction('rw', db.board, async () => { for (const [n, x] of list.entries()) await db.board.update(x.id!, { order: places[n] === places[n - 1] ? places[n] + n : places[n] }) })
  }
  const row = (w: BoardItem) => {
    const pot = pots.find((p) => p.id === w.potId)
    const bal = pot ? potBalance(entries, pot.id) : 0
    const cool = coolingLeft(w, now)
    const pace = pot ? potMonthly(pot) : 0
    const when = !w.price ? 'Add a price to plan it'
      : pot && current?.id === pot.id && w.status === 'next' ? itemWhen(w, wishFor(pot, items ?? []), bal, plan, left).text
      : bal >= w.price ? `${pot?.name} can cover it${cool > 0 ? `. Cooling off, ${Math.ceil(cool / 3600000)} hours left` : ''}`
      : pot?.queue !== undefined ? `Paid from ${pot.name}, ${pot.id === current?.id ? 'when you plan it' : 'when its turn comes'}`
      : pace ? `About ${Math.ceil((w.price - bal) / pace)} more salaries` : `${pot?.name ?? 'No goal'}: KES ${kes(bal)} so far`
    const at = open.indexOf(w)
    return (
      <div key={w.id} className="row-item" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t">{w.name}{w.price ? <span className="mono" style={{ fontSize: 14, color: 'var(--muted)' }}> · {kes(w.price)}</span> : null}</div>
          <div className="s">{when}</div>
          <div className="row" style={{ gap: 14 }}>
          <PriceEdit w={w} />
            {at > 0 && <button className="textbtn quiet" aria-label={`Move ${w.name} up`} onClick={() => swap(w, -1)}>Up</button>}
            {at >= 0 && at < open.length - 1 && <button className="textbtn quiet" aria-label={`Move ${w.name} down`} onClick={() => swap(w, 1)}>Down</button>}
          </div>
        </div>
        <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
          <button className="btn sm light" disabled={cool > 0} onClick={() => buyItem(w, pots)}>Bought</button>
          <button className="textbtn quiet" onClick={() => db.board.update(w.id!, { status: w.status === 'later' ? 'next' : 'later' })}>{w.status === 'later' ? 'Plan it' : 'Later'}</button>
        </div>
      </div>
    )
  }
  return (
    <div className="grid-12">
      <Section className="c7" label="Top of the list gets bought first" title="Wishlist">
        <div className="card rows">
          {open.map(row)}
          {!open.length && <p className="empty">Nothing planned. Add the next thing for the flat.</p>}
          <form className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }} onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await db.board.add({ name: name.trim(), price: num(price) || undefined, potId, status: 'next', order: (items?.length ?? 0) + 1, addedAt: Date.now() }); setName(''); setPrice('') }}>
            <input className="input" aria-label="Item" placeholder="Fridge" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 2, minWidth: 140 }} />
            <input className="input" aria-label="Price" inputMode="numeric" placeholder="KES" value={price} onChange={(e) => setPrice(e.target.value)} style={{ flex: 1, minWidth: 90 }} />
            <select className="input" aria-label="Pay from" value={potId} onChange={(e) => setPotId(e.target.value)} style={{ flex: 1, minWidth: 120 }}>{choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn light" aria-label="Add to wishlist" style={{ width: 52, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
          </form>
 </div>
      </Section>
      <Section className="c5" label="Not now" title="Later">
        <div className="card rows">{later.map(row)}{!later.length && <p className="empty">Nothing parked.</p>}</div>
        {bought.length > 0 && <p className="small" style={{ marginTop: 12 }}>Bought: {bought.map((b) => b.name).join(' · ')}</p>}
      </Section>
    </div>
  )
}

/* ───────────── month ───────────── */

function Month({ entries }: { entries: MoneyEntry[] }) {
  const now = new Date()
  const month = ymd(now).slice(0, 7)
  const rows = entries.filter((m) => m.date.startsWith(month))
  const sum = (f: (m: MoneyEntry) => boolean) => rows.filter(f).reduce((a, b) => a + b.amount, 0)
  const earned = sum((m) => m.kind === 'earned')
  const spent = sum((m) => m.kind === 'spent')
  const saved = sum((m) => m.kind === 'saved')
  const cats = CATEGORIES.map((c) => [c, sum((m) => m.kind === 'spent' && (m.category ?? 'Other') === c)] as const).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  const sources = [...new Set(rows.filter((m) => m.kind === 'earned').map((m) => m.source ?? 'other'))].map((s) => [sourceLabel(s), sum((m) => m.kind === 'earned' && (m.source ?? 'other') === s)] as const)
  const kitOn = useLiveQuery(() => getKitOn(), [])
  const kit = potBalance(entries, 'kit')
  const actual = KIT_PATH.map((_, i) => {
    const end = `2027-${String(i + 1).padStart(2, '0')}-31`
    return potBalance(entries.filter((m) => m.date <= end), 'kit')
  })
  const curM = now.getFullYear() === 2027 ? now.getMonth() : now.getFullYear() < 2027 ? -1 : 11
  const max = Math.max(...KIT_PATH)
  return (
    <div className="grid-12">
      <Section className="c12" label={monthName(now)} title="This month">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 'var(--gap)' }}>
          <Stat label="Money in" value={kes(earned)} of="KES" />
          <Stat label="Spent" value={kes(spent)} of={`KES · ${kes(sum((m) => m.kind === 'spent' && !!m.big))} big one-offs`} />
          <Stat label="Into goals" value={kes(saved)} of="KES" />
          <Stat label="Kept" value={earned ? `${Math.round(saved / earned * 100)}%` : '–'} of="of money in, into goals" />
        </div>
      </Section>
      <Section className="c7" label="Tap one to see what’s in it" title="By category">
        <div className="card rows">
          {cats.map(([c, v]) => (
            <CategoryRow key={c} name={c} total={v} pct={v / Math.max(1, spent) * 100} color={c === 'Fees' ? 'var(--orange)' : 'var(--bone)'}
              spends={rows.filter((m) => m.kind === 'spent' && (m.category ?? 'Other') === c)} />
          ))}
          {!cats.length && <p className="empty">Nothing spent yet this month.</p>}
        </div>
      </Section>
      <Section className="c5" label="This month" title="Money in by source">
        <div className="card rows">
          {sources.map(([s, v]) => <div key={s} className="kv"><span style={{ fontSize: 16 }}>{s}</span><span className="mono">{kes(v)}</span></div>)}
          {!sources.length && <p className="empty">No money in logged this month.</p>}
        </div>
      </Section>
      {kitOn && <Section className="c12" label={`Kit fund · KES ${kes(kit)} of 215,000 · KES thousands, 2027`} title="Plan vs saved" action={<div className="row" style={{ gap: 14 }}><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: '#3A3D42', marginRight: 6 }} />Plan</span><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--bone)', marginRight: 6 }} />Saved</span></div>}>
        <div className="card">
          <div className="row" style={{ gap: 6, alignItems: 'flex-end' }} role="img" aria-label={`Kit fund plan for 2027, ending at ${kes(max)} KES in December. Saved so far: ${kes(kit)} KES.`}>
            {KIT_PATH.map((v, i) => (
              <div key={i} className="stack" style={{ flex: 1, alignItems: 'center', gap: 8 }}>
                <span className="mono" style={{ fontSize: 12, color: i === curM ? 'var(--bone)' : 'var(--faint)' }}>{Math.round(v / 1000)}</span>
                <div style={{ width: '100%', height: 140, display: 'flex', alignItems: 'flex-end', position: 'relative' }}>
                  <div style={{ width: '100%', height: Math.max(2, v / max * 140), background: i === curM ? '#5A5D63' : '#2E3034' }} />
                  {i <= curM && actual[i] > 0 && <div style={{ position: 'absolute', left: '22%', width: '56%', bottom: 0, height: Math.max(2, Math.min(140, actual[i] / max * 140)), background: 'var(--bone)' }} />}
                </div>
                <span className="mono" style={{ fontSize: 12, color: i === curM ? 'var(--bone)' : 'var(--dim)' }}>{monthShort(i)[0]}</span>
              </div>
            ))}
          </div>
          {curM < 0 && <p className="small" style={{ margin: '14px 0 0' }}>The plan starts in January 2027 with KES 5,000. What you save in December already counts.</p>}
        </div>
      </Section>}
    </div>
  )
}
