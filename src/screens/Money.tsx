import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, KIT_PATH, setKV, type Bill, type BoardItem, type Cadence, type Goal, type MoneyEntry } from '../db'
import { addDays, kes, monthName, monthShort, vibrate, ymd } from '../lib'
import { daysBetween, dueText, parseYmd } from '../life'
import {
  CATEGORIES, DEFAULT_FULIZA, DEFAULT_PLAN, DEFAULT_PRESETS, coolingLeft, envTone, envelope, getFuliza, getPlan, getPresets,
  currentPayday, inPaydayWindow, isEveryday, payBill, paydayLines, potBalance, potMonthly, potStatus, potTarget, sourceLabel,
  type Category, type Fuliza, type MoneyPlan, type Preset,
} from '../money'
import { Icon, Seg } from '../ui/bits'
import { PageHero, PageTabs, Section, Stat, useToast } from '../ui/layout'
import { logPreset, openMoneyLog } from './MoneyLog'

type Tab = 'week' | 'pots' | 'plan' | 'wishlist' | 'month'
const TABS = [['week', 'Week'], ['pots', 'Pots'], ['plan', 'Plan'], ['wishlist', 'Wishlist'], ['month', 'Month']] as const
const num = (s: string) => Math.round(Number(s.replace(/[, ]/g, '')) || 0)
const short = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export default function Money({ sub }: { sub?: string }) {
  const [tab, setTab] = useState<Tab>(TABS.some(([k]) => k === sub) ? sub as Tab : 'week')
  const today = ymd()
  const entries = useLiveQuery(() => db.money.orderBy('createdAt').reverse().toArray(), [])
  const plan = useLiveQuery(() => getPlan(), [])
  const cap = plan?.dailyCap ?? DEFAULT_PLAN.dailyCap
  const env = entries ? envelope(entries, cap, today) : null
  const tone = env ? envTone(env.pct) : 'var(--fluoro)'
  const over = !!env && env.safe < 0

  return (
    <>
      <PageHero art="kit" outline="KES" kicker={<>Money · week of {env ? short(env.days[0]) : ''} · {env?.daysLeft ?? 7} day{env?.daysLeft === 1 ? '' : 's'} left</>}
        title={<>{env ? (over ? `−${kes(-env.safe)}` : kes(env.safe)) : '…'} <em style={{ color: over ? 'var(--red)' : 'var(--fluoro)', fontSize: '.5em' }}>{over ? 'over today' : 'safe to spend today'}</em></>}
        sub={env ? `KES ${kes(env.spent)} of ${kes(env.weekCap)} spent this week. ${env.left >= 0 ? `${kes(env.left)} left in the envelope.` : `${kes(-env.left)} over the week.`}` : ' '}>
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
        {tab === 'week' && entries && env && <Week entries={entries} cap={cap} />}
        {tab === 'pots' && entries && <Pots entries={entries} cap={cap} />}
        {tab === 'plan' && entries && plan !== undefined && <PlanTab entries={entries} plan={plan ?? DEFAULT_PLAN} />}
        {tab === 'wishlist' && entries && <Wishlist entries={entries} />}
        {tab === 'month' && entries && <Month entries={entries} />}
      </div>
    </>
  )
}

/* ───────────── set-up, once ───────────── */

function Setup() {
  const [salary, setSalary] = useState('65,000')
  const [payday, setPayday] = useState('30')
  const [cap, setCap] = useState('750')
  const [rent, setRent] = useState('18,000')
  const [rentDay, setRentDay] = useState('5')
  const [loan, setLoan] = useState('7,000')
  const [loanEnds, setLoanEnds] = useState('2027-04')
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const p: MoneyPlan = { ...DEFAULT_PLAN, salary: num(salary), payday: Math.min(31, Math.max(1, num(payday))), dailyCap: num(cap) || 750 }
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
    vibrate([30, 40, 30])
  }
  const f = (label: string, v: string, set: (v: string) => void, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{label}</span><input className="input" inputMode="numeric" value={v} onChange={(e) => set(e.target.value)} {...extra} /></label>
  )
  return (
    <form onSubmit={save} className="card cut stack" style={{ gap: 16, maxWidth: 760, marginBottom: 'var(--s5)', borderColor: 'var(--fluoro)' }}>
      <div><div className="label" style={{ color: 'var(--fluoro)' }}>Set up once · from your 6 December plan</div>
        <h2 className="h-section" style={{ marginTop: 6 }}>Check these, then RANGE does the maths.</h2></div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Salary · KES', salary, setSalary)}{f('Payday · day of month', payday, setPayday)}{f('Daily cap · KES', cap, setCap)}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Rent · KES', rent, setRent)}{f('Rent due · day', rentDay, setRentDay)}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('Loan · KES a month', loan, setLoan)}{f('Last loan payment', loanEnds, setLoanEnds, { type: 'month', inputMode: undefined })}</div>
      <p className="small" style={{ margin: 0 }}>Rent and the loan become bills (Plan tab). The loan drops off by itself after its last month, and the payday plan asks where the freed money goes.</p>
      <button className="btn primary cut stamp" style={{ height: 52 }}>Looks right</button>
    </form>
  )
}

/* ───────────── week ───────────── */

function Week({ entries, cap }: { entries: MoneyEntry[]; cap: number }) {
  const today = ymd()
  const env = envelope(entries, cap, today)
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
          <div className="chips">{(presets ?? DEFAULT_PRESETS).map((p) => <button key={p.label} className="chip" onClick={() => tap(p)} style={{ height: 48 }}>{p.label.toUpperCase()}{p.amount ? ` · ${kes(p.amount)}` : ' · …'}</button>)}</div>
          <p className="small" style={{ margin: '12px 0 0' }}>Edit these in Plan. Anything else: Spend, or share the M-Pesa text to RANGE.</p>
        </div>
        {toast}
      </Section>

      <Section className="c5" label={`${kes(cap)} a day · ${kes(env.weekCap)} a week`} title="This week">
        <div className="card">
          <div className="row" style={{ gap: 6, alignItems: 'flex-end' }} role="img" aria-label={`Spending per day this week against KES ${cap}`}>
            {env.days.map((d, i) => {
              const v = env.perDay[i]
              const h = Math.min(120, v / (cap * 1.6) * 120)
              const isToday = d === today
              return (
                <div key={d} className="stack" style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 11, color: v > cap ? 'var(--orange)' : 'var(--faint)' }}>{v ? kes(v) : ''}</span>
                  <div style={{ width: '100%', height: 120, position: 'relative', display: 'flex', alignItems: 'flex-end' }}>
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 120 / 1.6, borderTop: '1px dashed #4A4D53' }} />
                    <div style={{ width: '100%', height: Math.max(v ? 3 : 0, h), background: v > cap ? 'var(--orange)' : isToday ? 'var(--fluoro)' : '#5A5D63' }} />
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: isToday ? 'var(--fluoro)' : 'var(--dim)' }}>{'MTWTFSS'[i]}</span>
                </div>
              )
            })}
          </div>
          <p className="small" style={{ margin: '12px 0 0' }}>The dashed line is {kes(cap)}, the most for any day. A heavy day lowers the days after it; a quiet one grows Sunday's sweep to the kit fund.</p>
        </div>
      </Section>

      <CloseWeek entries={entries} cap={cap} />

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
    </div>
  )
}

/**
 * Sunday evening (or Monday and Tuesday, for last week): close the week and sweep what's left to the kit fund.
 * Not earlier on Sunday, so the day's spending is in before the sweep is worked out.
 */
function CloseWeek({ entries, cap }: { entries: MoneyEntry[]; cap: number }) {
  const now = new Date()
  const day = now.getDay()
  const target = day === 0 && now.getHours() >= 18 ? ymd(now) : day === 1 || day === 2 ? ymd(addDays(now, -day)) : null
  const env = target ? envelope(entries, cap, target) : null
  const closed = useLiveQuery(() => getKV<string[]>('weeksClosed', []), [])
  if (!env || !closed || closed.includes(env.days[0])) return null
  const left = Math.max(0, env.left)
  const close = async (sweep: boolean) => {
    if (sweep && left) await db.money.add({ kind: 'saved', amount: left, goalId: 'kit', note: `Week of ${short(env.days[0])}: what was left`, date: ymd(), createdAt: Date.now() })
    await setKV('weeksClosed', [...closed.slice(-20), env.days[0]])
    vibrate([30, 40, 30])
  }
  return (
    <Section className="c12" label={`Week of ${short(env.days[0])} · money check-in`} title={env.left >= 0 ? `KES ${kes(env.spent)} of ${kes(env.weekCap)}. Under the cap.` : `KES ${kes(env.spent)} of ${kes(env.weekCap)}. Over by ${kes(-env.left)}.`}>
      <div className="card cut" style={{ borderColor: env.left >= 0 ? 'var(--fluoro)' : 'var(--orange)' }}>
        <p className="body" style={{ margin: 0 }}>{left ? `KES ${kes(left)} is left in the envelope. Sweep it to the kit fund and it counts toward the first 2-light kit.${day === 0 ? ' Log anything else from today first.' : ''}` : 'Nothing left to sweep this time. A new envelope starts Monday.'}</p>
        <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          {left > 0 && <button className="btn primary" onClick={() => close(true)}>Sweep KES {kes(left)} to the kit fund</button>}
          <button className="btn" onClick={() => close(false)}>{left ? 'Keep it on M-Pesa' : 'Close the week'}</button>
        </div>
      </div>
    </Section>
  )
}

function Habits({ entries }: { entries: MoneyEntry[] }) {
  const month = ymd().slice(0, 7)
  const rows = entries.filter((m) => m.kind === 'spent' && m.date.startsWith(month))
  const by = new Map<string, { n: number; total: number; extra: number }>()
  for (const m of rows) {
    const key = m.preset ?? (/snack|juice|soda|crisps/i.test(m.note) ? 'Snacks' : /uber|bolt|boda/i.test(m.note) ? 'Uber boda' : null)
    if (!key) continue
    const r = by.get(key) ?? { n: 0, total: 0, extra: 0 }
    r.n++; r.total += m.amount; if (m.alt !== undefined) r.extra += Math.max(0, m.amount - m.alt)
    by.set(key, r)
  }
  const fees = rows.filter((m) => m.category === 'Fees').reduce((a, b) => a + b.amount, 0)
  const list = [...by.entries()].sort((a, b) => b[1].total - a[1].total)
  return (
    <div className="card rows">
      {list.map(([k, r]) => (
        <div key={k} className="kv">
          <span className="stack" style={{ gap: 2 }}><span style={{ fontSize: 16 }}>{k} <span className="small">× {r.n}</span></span>{r.extra > 0 && <span className="small" style={{ color: 'var(--orange)' }}>KES {kes(r.extra)} more than the matatu would have cost</span>}</span>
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
      <div className="row" style={{ alignItems: 'baseline', gap: 8 }}><span className="dot" style={{ fontSize: 40, lineHeight: .9, color: f.owed ? 'var(--orange)' : 'var(--fluoro)' }}>{kes(f.owed)}</span><span className="small">owed of a {kes(f.limit)} limit{f.due && f.owed ? ` · due ${short(f.due)}` : ''}</span></div>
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

const KIND_LABEL = (m: MoneyEntry) => m.kind === 'earned' ? sourceLabel(m.source) : m.kind === 'saved' ? (m.amount < 0 ? 'out of pot' : 'to a pot') : m.big ? 'big one-off' : (m.category ?? 'spent')
const KIND_COLOR = (m: MoneyEntry) => m.kind === 'earned' ? 'var(--fluoro)' : m.kind === 'saved' ? 'var(--ochre)' : m.big ? 'var(--orange)' : 'var(--dim)'

function Recent({ entries }: { entries: MoneyEntry[] }) {
  return (
    <div className="card rows">
      {entries.map((m) => (
        <div key={m.id} className="row-item">
          <div style={{ flex: 1, minWidth: 0 }}><div className="t" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.note || 'No note'}</div><div className="s"><span style={{ color: KIND_COLOR(m) }}>{KIND_LABEL(m)}</span> · {short(m.date)}{m.code ? ' · M-Pesa' : ''}</div></div>
          <span className="mono" style={{ fontSize: 15, color: m.kind === 'earned' ? 'var(--fluoro)' : undefined }}>{m.kind === 'spent' ? '−' : m.kind === 'earned' ? '+' : ''}{kes(Math.abs(m.amount))}</span>
          <button className="iconbtn" aria-label="Delete entry" onClick={() => db.money.delete(m.id!)}><Icon name="x" size={16} /></button>
        </div>
      ))}
      {!entries.length && <p className="empty">Nothing logged yet.</p>}
    </div>
  )
}

/* ───────────── pots ───────────── */

function Pots({ entries, cap }: { entries: MoneyEntry[]; cap: number }) {
  const pots = useLiveQuery(() => db.goals.orderBy('order').toArray(), [])
  const bills = useLiveQuery(() => db.bills.toArray(), []) ?? []
  const [adding, setAdding] = useState(false)
  const book = (b: 'personal' | 'business') => (pots ?? []).filter((p) => (p.book ?? 'personal') === b)
  const total = (b: 'personal' | 'business') => book(b).reduce((a, p) => a + potBalance(entries, p.id), 0)
  return (
    <div className="grid-12">
      {(['business', 'personal'] as const).map((b) => (
        <Section key={b} className="c12" label={`${b === 'business' ? 'RANGE money · kept apart from yours' : 'Your money'} · KES ${kes(total(b))} in all`} title={b === 'business' ? 'Business' : 'Personal'}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,320px),1fr))', gap: 'var(--gap)' }}>
            {book(b).map((p) => <PotCard key={p.id} p={p} balance={potBalance(entries, p.id)} target={potTarget(p, bills, cap)} />)}
          </div>
        </Section>
      ))}
      <div className="c12">{adding ? <NewPot onDone={() => setAdding(false)} order={(pots?.length ?? 0) + 1} /> : <button className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" size={16} />New pot</button>}</div>
      <p className="small c12" style={{ margin: 0 }}>All of this can sit in Ziidi on M-Pesa: the pots keep RANGE money and your own apart even when it's one account. In October 2026 Ziidi paid about 6.2% a year, while the top money market funds paid 10.6 to 11% (Business Daily via Rio Times). Worth a look once the kit fund grows.</p>
    </div>
  )
}

function PotCard({ p, balance, target }: { p: Goal; balance: number; target: number | null }) {
  const [edit, setEdit] = useState(false)
  const st = potStatus(p, balance, target)
  const interest = p.rate ? balance * p.rate / 100 / 12 : 0
  if (edit) return <PotForm p={p} balance={balance} onDone={() => setEdit(false)} />
  return (
    <div className="card cut">
      <div className="between" style={{ alignItems: 'flex-start', gap: 8 }}>
        <div style={{ minWidth: 0 }}><div style={{ fontSize: 17, fontWeight: 600 }}>{p.name}</div><div className="small" style={{ marginTop: 2 }}>{[p.home, p.rate ? `${p.rate}% a year` : '', potMonthly(p) ? `KES ${kes(potMonthly(p))} a month` : ''].filter(Boolean).join(' · ') || 'Where is it kept? Tap Edit.'}</div></div>
        <button className="textbtn quiet" onClick={() => setEdit(true)}>Edit</button>
      </div>
      <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 12 }}><span className="dot" style={{ fontSize: 38, lineHeight: .9 }}>{kes(balance)}</span>{target ? <span className="small">of {kes(target)}{p.auto ? ' · follows your costs' : ''}</span> : null}</div>
      {!!target && <div style={{ marginTop: 10 }}><Seg pct={balance / target * 100} h={8} /></div>}
      <div className="small" style={{ marginTop: 8, color: st.tone === 'behind' ? 'var(--orange)' : st.tone === 'good' ? 'var(--muted)' : 'var(--dim)' }}>{st.text}{interest >= 1 ? ` · about KES ${kes(interest)} a month in interest` : ''}</div>
      <div className="row" style={{ gap: 8, marginTop: 14 }}>
        <button className="btn sm light" onClick={() => openMoneyLog({ mode: 'move', potId: p.id })}><Icon name="plus" size={15} color="#0B0B0C" />Add</button>
        <button className="btn sm" onClick={() => openMoneyLog({ mode: 'spend', big: true, potId: p.id })}>Spend from it</button>
      </div>
    </div>
  )
}

function PotForm({ p, balance, onDone }: { p: Goal; balance: number; onDone: () => void }) {
  const [name, setName] = useState(p.name)
  const [target, setTarget] = useState(p.target ? String(p.target) : '')
  const [by, setBy] = useState(p.by?.slice(0, 7) ?? '')
  const [monthly, setMonthly] = useState(p.monthly ? String(p.monthly) : '')
  const [home, setHome] = useState(p.home ?? '')
  const [rate, setRate] = useState(p.rate ? String(p.rate) : '')
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const [y, m] = by.split('-').map(Number)
    await db.goals.update(p.id, { name: name.trim() || p.name, target: p.auto ? p.target : num(target) || null, by: by ? ymd(new Date(y, m - 1, 1)) : undefined, monthly: num(monthly) || undefined, home: home.trim() || undefined, rate: Number(rate) || undefined })
    onDone()
  }
  // Deleting a pot with money in it would hide that money, so it has to be moved out first.
  const remove = async () => {
    await db.transaction('rw', db.goals, db.board, async () => {
      await db.board.toCollection().modify((b) => { if (b.potId === p.id) delete b.potId })
      await db.goals.delete(p.id)
    })
  }
  const f = (label: string, v: string, set: (v: string) => void, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) =>
    <label className="field" style={{ flex: 1, minWidth: 120 }}><span className="label">{label}</span><input className="input" value={v} onChange={(e) => set(e.target.value)} {...extra} /></label>
  return (
    <form onSubmit={save} className="card cut stack" style={{ gap: 12 }}>
      {f('Name', name, setName)}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{!p.auto && f('Target · KES', target, setTarget, { inputMode: 'numeric' })}{f('By', by, setBy, { type: 'month' })}</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{f('Each month · KES', monthly, setMonthly, { inputMode: 'numeric' })}{f('Kept in', home, setHome, { placeholder: 'Ziidi' })}{f('Rate · %', rate, setRate, { inputMode: 'decimal', placeholder: '6.2' })}</div>
      {p.step && <p className="small" style={{ margin: 0 }}>Rises to KES {kes(p.step.monthly)} a month from {p.step.from}, when the loan ends.</p>}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save</button>
      </div>
      {!['kit', 'reserve', 'emergency'].includes(p.id) && (balance === 0
        ? <button type="button" className="textbtn quiet" onClick={remove}>Delete this pot</button>
        : <p className="small" style={{ margin: 0 }}>To delete this pot, move its KES {kes(balance)} to another pot or back to M-Pesa first.</p>)}
    </form>
  )
}

function NewPot({ onDone, order }: { onDone: () => void; order: number }) {
  const [name, setName] = useState('')
  const [book, setBook] = useState<'personal' | 'business'>('personal')
  const [target, setTarget] = useState('')
  return (
    <form className="card cut stack" style={{ gap: 12, maxWidth: 520 }} onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await db.goals.add({ id: `pot-${Date.now()}`, name: name.trim(), book, target: num(target) || null, note: '', order, home: 'Ziidi' }); onDone() }}>
      <label className="field"><span className="label">Pot</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Trip to Diani" /></label>
      <div className="chips">{(['personal', 'business'] as const).map((b) => <button type="button" key={b} className={`chip${book === b ? ' on' : ''}`} onClick={() => setBook(b)}>{b.toUpperCase()}</button>)}</div>
      <label className="field"><span className="label">Target · KES (optional)</span><input className="input" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Add pot</button></div>
    </form>
  )
}

/* ───────────── plan: payday, bills, Fuliza, your numbers ───────────── */

function PlanTab({ entries, plan }: { entries: MoneyEntry[]; plan: MoneyPlan }) {
  const fuliza = useLiveQuery(() => getFuliza(), []) ?? DEFAULT_FULIZA
  return (
    <div className="grid-12">
      <Section className="c7" label={`Payday · about the ${plan.payday}th, onto M-Pesa`} title="Split the salary"><Payday entries={entries} plan={plan} /></Section>
      <Section className="c5" label="Rent, loan, subscriptions" title="Bills"><Bills /></Section>
      <Section className="c5" label="Borrowed" title="Fuliza"><FulizaCard f={fuliza} /></Section>
      <Section className="c7" label="The numbers everything runs on" title="Your plan"><PlanForm plan={plan} /></Section>
      <Section className="c12" label="Your one-tap spends" title="Your usual"><PresetEditor /></Section>
    </div>
  )
}

function Payday({ entries, plan }: { entries: MoneyEntry[]; plan: MoneyPlan }) {
  const bills = useLiveQuery(() => db.bills.toArray(), []) ?? []
  const pots = useLiveQuery(() => db.goals.orderBy('order').toArray(), []) ?? []
  const done = useLiveQuery(() => getKV<string[]>('paydaysDone', []), [])
  const windowMonth = inPaydayWindow(plan.payday)
  // One payday for the whole card, so a salary logged on the 30th still counts on the 2nd.
  const next = currentPayday(plan.payday)
  const month = ymd(next).slice(0, 7)
  // The plan covers the month after payday: a December 30th salary pays for January.
  const covers = ymd(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).slice(0, 7)
  const salaryIn = entries.find((m) => m.kind === 'earned' && m.source === 'salary' && daysBetween(m.date, ymd(next)) <= 8 && daysBetween(m.date, ymd(next)) >= -8)
  const salary = salaryIn?.amount ?? plan.salary
  const lines = paydayLines(plan, bills, pots, covers)
  const assigned = lines.reduce((a, l) => a + l.amount, 0)
  const rest = salary - assigned
  const [restTo, setRestTo] = useState('emergency')
  const isDone = !!done?.includes(month)
  const busy = useRef(false)
  const confirm = async () => {
    if (busy.current) return
    busy.current = true
    try {
      const createdAt = Date.now()
      await db.transaction('rw', db.money, db.kv, async () => {
        const marked = await getKV<string[]>('paydaysDone', [])
        if (marked.includes(month)) return
        for (const l of lines) if (l.kind === 'pot' && l.goalId) await db.money.add({ kind: 'saved', amount: l.amount, goalId: l.goalId, note: `Payday ${monthName(parseYmd(`${month}-01`))}`, date: ymd(), createdAt })
        if (rest > 0) await db.money.add({ kind: 'saved', amount: rest, goalId: restTo, note: `Payday ${monthName(parseYmd(`${month}-01`))}: the rest`, date: ymd(), createdAt })
        await setKV('paydaysDone', [...marked.slice(-24), month])
      })
      vibrate([30, 40, 30, 40, 60])
    } finally { busy.current = false }
  }
  const tone = { bill: 'var(--muted)', pot: 'var(--fluoro)', envelope: 'var(--bone)', family: 'var(--ochre)' }
  return (
    <div className="card cut">
      <div className="between"><span className="label">{salaryIn ? 'Salary logged' : 'Expected salary'} · {windowMonth ? `payday ${short(ymd(next))}` : `next payday ${short(ymd(next))}`}</span><span className="mono" style={{ fontSize: 18 }}>{kes(salary)}</span></div>
      <div className="rows" style={{ marginTop: 10 }}>
        {lines.map((l) => (
          <div key={l.key} className="kv" style={{ minHeight: 46 }}>
            <span className="stack" style={{ gap: 1, minWidth: 0 }}><span style={{ fontSize: 15, color: tone[l.kind] }}>{l.label}</span>{l.note && <span className="small" style={{ fontSize: 13 }}>{l.note}</span>}</span>
            <span className="mono">{kes(l.amount)}</span>
          </div>
        ))}
        <div className="kv" style={{ borderTop: '1px solid var(--line)' }}>
          <span className="stack" style={{ gap: 4 }}><span style={{ fontSize: 15, color: rest < 0 ? 'var(--red)' : 'var(--fluoro)', fontWeight: 600 }}>{rest < 0 ? 'Short by' : 'Left to give a job'}</span>
            {rest > 0 && <select className="input" aria-label="Where the rest goes" value={restTo} onChange={(e) => setRestTo(e.target.value)} style={{ height: 40, padding: '0 10px', fontSize: 14 }}>{pots.map((p) => <option key={p.id} value={p.id}>to {p.name}</option>)}</select>}
          </span>
          <span className="mono" style={{ color: rest < 0 ? 'var(--red)' : 'var(--fluoro)' }}>{kes(Math.abs(rest))}</span>
        </div>
      </div>
      {rest < 0 && <p className="small" style={{ color: 'var(--orange)', margin: '8px 0 0' }}>The plan asks for more than the salary. Lower a pot's monthly amount or the family line in Your plan.</p>}
      {isDone ? <p className="small" style={{ margin: '14px 0 0', color: 'var(--fluoro)' }}>Done for this payday. Pots are topped up; bills wait for their due dates.</p>
        : <button className="btn primary cut stamp" style={{ marginTop: 14, width: '100%' }} disabled={!windowMonth && !salaryIn} onClick={confirm}>{windowMonth || salaryIn ? 'Split it' : `Opens around ${short(ymd(addDays(next, -3)))}`}</button>}
      <p className="small" style={{ margin: '10px 0 0' }}>Splitting moves the pot lines into their pots. Bills come off when you mark them paid; the everyday envelope stays on M-Pesa.</p>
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
      {!bills?.length && !adding && <p className="empty">Rent, the loan, internet, phone, subscriptions and yearly renewals. They come off the top of the payday plan and show on Today before they're due.</p>}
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
      <div className="field"><span className="label">Repeats</span><div className="chips">{CADENCE.map(([k, l]) => <button type="button" key={k} className={`chip${cadence === k ? ' on' : ''}`} onClick={() => setCadence(k)}>{l.toUpperCase()}</button>)}</div></div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Next due</span><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value || ymd())} /></label>
        {cadence === 'monthly' && <label className="field" style={{ flex: 1, minWidth: 140 }}><span className="label">Last payment · optional</span><input className="input" type="month" value={ends} onChange={(e) => setEnds(e.target.value)} /></label>}
      </div>
      <div className="field"><span className="label">When you tap Paid</span><div className="chips">
        <button type="button" className={`chip${log ? ' on' : ''}`} onClick={() => setLog(true)}>LOG IT IN MONEY</button>
        <button type="button" className={`chip${!log ? ' on' : ''}`} onClick={() => setLog(false)}>THE M-PESA TEXT LOGS IT</button>
      </div></div>
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn" style={{ flex: 1 }} onClick={onDone}>Cancel</button><button className="btn light" style={{ flex: 2 }}>Save bill</button></div>
    </form>
  )
}

type PlanDraft = Record<keyof MoneyPlan, string>
function PlanForm({ plan }: { plan: MoneyPlan }) {
  // Shows the saved plan, which can arrive after the form opens, until you start typing.
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const v: PlanDraft = draft ?? { salary: String(plan.salary), payday: String(plan.payday), dailyCap: String(plan.dailyCap), family: String(plan.family) }
  const [saved, setSaved] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    await setKV('moneyPlan', { salary: num(v.salary), payday: Math.min(31, Math.max(1, num(v.payday))), dailyCap: num(v.dailyCap) || 750, family: num(v.family) })
    setDraft(null); setSaved(true); vibrate(20)
  }
  const f = (k: keyof PlanDraft, label: string) => <label className="field" style={{ flex: 1, minWidth: 130 }}><span className="label">{label}</span><input className="input" inputMode="numeric" value={v[k]} onChange={(e) => { setDraft({ ...v, [k]: e.target.value }); setSaved(false) }} /></label>
  return (
    <form onSubmit={save} className="card stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('salary', 'Salary · KES')}{f('payday', 'Payday · day')}</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>{f('dailyCap', 'Daily cap · KES')}{f('family', 'Family and people · a month')}</div>
      <p className="small" style={{ margin: 0 }}>Family and people starts at KES 1,500 a month, set aside on payday for your mum, gifts and plans with people. Change it when you know the real number.</p>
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
        <div className="chips">{CATEGORIES.slice(0, 8).map((c) => <button type="button" key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c.toUpperCase()}</button>)}</div>
        <button className="btn sm light" style={{ alignSelf: 'flex-start' }}>Add</button>
      </form>
    </div>
  )
}

/* ───────────── wishlist ───────────── */

function Wishlist({ entries }: { entries: MoneyEntry[] }) {
  const items = useLiveQuery(() => db.board.orderBy('order').toArray(), [])
  const pots = useLiveQuery(() => db.goals.orderBy('order').toArray(), []) ?? []
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [potId, setPotId] = useState('home')
  const [toast, show] = useToast()
  const now = Date.now()
  const open = (items ?? []).filter((i) => i.status === 'next')
  const later = (items ?? []).filter((i) => i.status === 'later')
  const bought = (items ?? []).filter((i) => i.status === 'done')
  const buy = async (w: BoardItem) => {
    const potId = pots.some((p) => p.id === w.potId) ? w.potId : undefined
    if (w.price) await db.money.add({ kind: 'spent', amount: w.price, note: w.name, category: 'Household', big: true, potId, date: ymd(), createdAt: Date.now() })
    await db.board.update(w.id!, { status: 'done', boughtAt: Date.now() })
    vibrate([30, 40, 30]); show(`${w.name} bought${w.price ? ` · KES ${kes(w.price)} out of ${pots.find((p) => p.id === w.potId)?.name ?? 'M-Pesa'}` : ''}`)
  }
  const row = (w: BoardItem) => {
    const pot = pots.find((p) => p.id === w.potId)
    const bal = pot ? potBalance(entries, pot.id) : 0
    const cool = coolingLeft(w, now)
    const pace = pot ? potMonthly(pot) / 4.33 : 0
    const weeks = w.price && bal < w.price && pace ? Math.ceil((w.price - bal) / pace) : null
    return (
      <div key={w.id} className="row-item" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t">{w.name}{w.price ? <span className="mono" style={{ fontSize: 14, color: 'var(--muted)' }}> · {kes(w.price)}</span> : null}</div>
          <div className="s">{!w.price ? 'Add a price to plan it' : bal >= w.price ? `${pot?.name} can cover it` : weeks ? `Affordable in about ${weeks} week${weeks === 1 ? '' : 's'} from ${pot?.name}` : `${pot?.name ?? 'No pot'}: KES ${kes(bal)} so far. Give the pot a monthly amount to see when.`}{cool > 0 ? ` · cooling off, ${Math.ceil(cool / 3600000)} h left` : ''}</div>
          <PriceEdit w={w} />
        </div>
        <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
          <button className="btn sm light" disabled={cool > 0} onClick={() => buy(w)}>Bought</button>
          <button className="textbtn quiet" onClick={() => db.board.update(w.id!, { status: w.status === 'later' ? 'next' : 'later' })}>{w.status === 'later' ? 'Plan it' : 'Later'}</button>
        </div>
      </div>
    )
  }
  return (
    <div className="grid-12">
      <Section className="c7" label="72 hours to cool off before Bought lights up" title="Wishlist">
        <div className="card rows">
          {open.map(row)}
          {!open.length && <p className="empty">Nothing planned. Add the next thing for the flat or the kit.</p>}
          <form className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }} onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await db.board.add({ name: name.trim(), price: num(price) || undefined, potId, status: 'next', order: (items?.length ?? 0) + 1, addedAt: Date.now() }); setName(''); setPrice('') }}>
            <input className="input" aria-label="Item" placeholder="Fridge" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 2, minWidth: 140 }} />
            <input className="input" aria-label="Price" inputMode="numeric" placeholder="KES" value={price} onChange={(e) => setPrice(e.target.value)} style={{ flex: 1, minWidth: 90 }} />
            <select className="input" aria-label="Pay from" value={potId} onChange={(e) => setPotId(e.target.value)} style={{ flex: 1, minWidth: 120 }}>{pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn light" aria-label="Add to wishlist" style={{ width: 52, padding: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
          </form>
        </div>
        {toast}
      </Section>
      <Section className="c5" label="Not now" title="Later">
        <div className="card rows">{later.map(row)}{!later.length && <p className="empty">Nothing parked.</p>}</div>
        {bought.length > 0 && <p className="small" style={{ marginTop: 12 }}>Bought: {bought.map((b) => b.name).join(' · ')}</p>}
      </Section>
    </div>
  )
}

function PriceEdit({ w }: { w: BoardItem }) {
  const [on, setOn] = useState(false)
  const [v, setV] = useState(String(w.price ?? ''))
  if (!on) return <button className="textbtn quiet" style={{ minHeight: 32 }} onClick={() => setOn(true)}>{w.price ? 'Change price' : 'Add price'}</button>
  return (
    <form className="row" style={{ gap: 6, marginTop: 6 }} onSubmit={async (e) => { e.preventDefault(); await db.board.update(w.id!, { price: num(v) || undefined }); setOn(false) }}>
      <input className="input" aria-label={`Price of ${w.name}`} inputMode="numeric" autoFocus value={v} onChange={(e) => setV(e.target.value)} style={{ width: 120, padding: '8px 10px' }} /><button className="btn sm light">Set</button>
    </form>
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
          <Stat label="Into pots" value={kes(saved)} of="KES" hi />
          <Stat label="Kept" value={earned ? `${Math.round(saved / earned * 100)}%` : '–'} of="of money in, into pots" />
        </div>
      </Section>
      <Section className="c7" label="Everything spent, this month" title="By category">
        <div className="card rows">
          {cats.map(([c, v]) => (
            <div key={c} className="row-item" style={{ minHeight: 48 }}>
              <span style={{ width: 130, flexShrink: 0, fontSize: 15 }}>{c}</span>
              <div style={{ flex: 1 }}><Seg pct={v / Math.max(1, spent) * 100} h={6} color={c === 'Fees' ? 'var(--orange)' : 'var(--bone)'} /></div>
              <span className="mono" style={{ fontSize: 14, width: 80, textAlign: 'right' }}>{kes(v)}</span>
            </div>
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
      <Section className="c12" label={`Kit fund · KES ${kes(kit)} of 215,000 · KES thousands, 2027`} title="Plan vs saved" action={<div className="row" style={{ gap: 14 }}><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: '#3A3D42', marginRight: 6 }} />Plan</span><span className="meta"><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--fluoro)', marginRight: 6 }} />Saved</span></div>}>
        <div className="card">
          <div className="row" style={{ gap: 6, alignItems: 'flex-end' }} role="img" aria-label={`Kit fund plan for 2027, ending at ${kes(max)} KES in December. Saved so far: ${kes(kit)} KES.`}>
            {KIT_PATH.map((v, i) => (
              <div key={i} className="stack" style={{ flex: 1, alignItems: 'center', gap: 8 }}>
                <span className="mono" style={{ fontSize: 11, color: i === curM ? 'var(--fluoro)' : 'var(--faint)' }}>{Math.round(v / 1000)}</span>
                <div style={{ width: '100%', height: 140, display: 'flex', alignItems: 'flex-end', position: 'relative' }}>
                  <div style={{ width: '100%', height: Math.max(2, v / max * 140), background: i === curM ? '#5A5D63' : '#2E3034' }} />
                  {i <= curM && actual[i] > 0 && <div style={{ position: 'absolute', left: '22%', width: '56%', bottom: 0, height: Math.max(2, Math.min(140, actual[i] / max * 140)), background: 'var(--fluoro)' }} />}
                </div>
                <span className="mono" style={{ fontSize: 12, color: i === curM ? 'var(--fluoro)' : 'var(--dim)' }}>{monthShort(i)[0]}</span>
              </div>
            ))}
          </div>
          {curM < 0 && <p className="small" style={{ margin: '14px 0 0' }}>The plan starts in January 2027 with KES 5,000. What you save in December already counts.</p>}
        </div>
      </Section>
    </div>
  )
}
