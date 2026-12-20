import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ACTIVE_MIN, gameState, levelAt, type Game } from '../game'
import { vibrate, ymd } from '../lib'
import { Check, Icon, Mascot } from './bits'
import { Tilt } from './depth'

/** The live game state. Recomputes whenever anything it reads changes; nothing runs while rewards are off. */
export function useGame(on = true) {
  const day = useDay()
  return useLiveQuery(() => on ? gameState() : undefined, [day, on])
}

/** Today's date, rolling over at local midnight (and when the app comes back into view). */
export function useDay() {
  const [day, setDay] = useState(ymd)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const arm = () => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2)
      t = setTimeout(() => { setDay(ymd()); arm() }, next.getTime() - now.getTime())
    }
    const seen = () => { if (document.visibilityState === 'visible') setDay(ymd()) }
    arm(); document.addEventListener('visibilitychange', seen)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', seen) }
  }, [])
  return day
}

/** A chunky segmented XP bar. */
export function XPBar({ pct, h = 10, color = 'var(--fluoro)' }: { pct: number; h?: number; color?: string }) {
  const p = Math.max(0, Math.min(1, pct)) * 100
  return (
    <div className="xpbar" style={{ height: h }} role="meter" aria-label="Progress to next level" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <span className="fillin" style={{ width: `${p}%`, background: color }} />
    </div>
  )
}

export function Flame({ size = 18, color = 'var(--orange)' }: { size?: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-9z" fill={color} /></svg>
}

/** Level, streak and today's bonus calls, as a Today card. */
export function LevelCard({ g }: { g?: Game }) {
  if (!g) return <div className="card" style={{ minHeight: 200 }} />
  const bonus = g.quests.filter((q) => !q.core)
  return (
    <Tilt className="card cut" style={{ padding: 0, overflow: 'hidden' }} max={5}>
      <a href="#/rewards" style={{ color: 'inherit', display: 'block', padding: 'var(--card-pad)' }}>
        <div className="between">
          <span className="label">Level · {g.rank}</span>
          <span className="row" style={{ gap: 6 }}><Flame size={16} color={g.todayActive ? 'var(--orange)' : '#4A4D53'} /><span className="label" style={{ color: 'var(--bone)' }}>{g.streak} day streak</span></span>
        </div>
        <div className="row" style={{ gap: 12, alignItems: 'baseline', marginTop: 10 }}>
          <span className="dot" style={{ fontSize: 56, lineHeight: .85, color: 'var(--fluoro)' }}>{String(g.level).padStart(2, '0')}</span>
          <span className="small">{g.into.toLocaleString()} / {g.span.toLocaleString()} XP{g.passes ? ` · ${g.passes} rest pass${g.passes > 1 ? 'es' : ''}` : ''}</span>
        </div>
        <div style={{ marginTop: 14 }}><XPBar pct={g.pct} /></div>
        <div className="small" style={{ marginTop: 8 }}>
          <b style={{ color: 'var(--bone)' }}>+{g.todayXP} XP</b> today{g.multiplier > 1 ? ` · ×${g.multiplier.toFixed(1)} streak boost` : ''} · {g.todayActive ? 'streak safe' : `${Math.max(0, ACTIVE_MIN - (g.days.at(-1)?.raw ?? 0))} XP to keep the streak`}
        </div>
        <div className="label" style={{ marginTop: 18 }}>Bonus calls · +25 each</div>
        <div className="stack" style={{ marginTop: 6 }}>
          {bonus.map((q) => (
            <div key={q.id} className="row" style={{ gap: 12, padding: '8px 0', borderTop: '1px solid var(--line2)' }}>
              <Check on={q.done} />
              <span style={{ fontSize: 15, flex: 1, color: q.done ? 'var(--faint)' : 'var(--bone)', textDecoration: q.done ? 'line-through' : 'none' }}>{q.label}</span>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 12, color: 'var(--muted)', fontSize: 15 }}>Rewards and badges<Icon name="arrow" size={16} /></div>
      </a>
    </Tilt>
  )
}

const SEEN = 'range.game.seen'
interface Seen { level: number; badges: string[]; total: number }

/**
 * Feedback for every log, anywhere in the app: a "+XP" pop with what earned it,
 * a level-up screen, and a note when a badge unlocks.
 */
export function RewardLayer() {
  const g = useGame()
  const [pops, setPops] = useState<{ id: number; xp: number; what: string }[]>([])
  const [levelUp, setLevelUp] = useState<{ level: number; rank: string; newRank: boolean } | null>(null)
  const [badge, setBadge] = useState<string | null>(null)
  const prev = useRef<Seen | null>(null)
  const prevToday = useRef<string[] | null>(null)
  const prevSheet = useRef(false)
  const prevBonus = useRef(0)
  // Writes that land together (a capture that makes a board with three refs) show as one pop.
  const pending = useRef<{ xp: number; what: string[]; timer?: ReturnType<typeof setTimeout> }>({ xp: 0, what: [] })
  useEffect(() => {
    if (!g) return
    const stored = (() => { try { return JSON.parse(localStorage.getItem(SEEN) || 'null') as Seen | null } catch { return null } })()
    const before = prev.current ?? stored
    const got = g.badges.filter((b) => b.got).map((b) => b.id)
    const now: Seen = { level: g.level, badges: got, total: g.total }
    prev.current = now
    localStorage.setItem(SEEN, JSON.stringify(now))
    // Name what just paid: the new entries in today's log, or the call sheet / bonus call.
    const firstLook = prevToday.current === null
    const keys = g.today.map((e) => `${e.what}|${e.xp}`)
    const left = [...(prevToday.current ?? keys)]
    const fresh = keys.filter((k) => { const i = left.indexOf(k); if (i >= 0) { left.splice(i, 1); return false } return true })
    const sheetNow = g.callSheetDone
    const sheetNew = sheetNow && !prevSheet.current && prevToday.current !== null
    const bonusNow = g.quests.filter((q) => !q.core && q.done).length
    const bonusNew = bonusNow > prevBonus.current && !firstLook
    prevToday.current = keys; prevSheet.current = sheetNow; prevBonus.current = bonusNow
    if (!before) return // first run: take the current state as the baseline, no fireworks
    const gained = g.total - before.total
    if (gained > 0) {
      const what = firstLook ? 'Since you were last here' : sheetNew ? 'Call sheet wrapped' : [...fresh.map((k) => k.split('|')[0]), ...(bonusNew ? ['Bonus call'] : [])].join(' · ') || 'Logged'
      const q = pending.current
      q.xp += gained
      if (!q.what.includes(what)) q.what.push(what)
      clearTimeout(q.timer)
      q.timer = setTimeout(() => {
        const id = Date.now()
        const label = q.what.length > 2 ? `${q.what[0]} + ${q.what.length - 1} more` : q.what.join(' · ')
        setPops((p) => [...p.slice(-1), { id, xp: q.xp, what: label }])
        setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 2400)
        pending.current = { xp: 0, what: [] }
      }, 450)
    }
    if (g.level > before.level) {
      const newRank = Math.floor(g.level / 5) > Math.floor(before.level / 5)
      setLevelUp({ level: g.level, rank: g.rank, newRank }); vibrate([40, 60, 40, 60, 120])
    }
    const unlocked = g.badges.find((b) => b.got && !before.badges.includes(b.id))
    if (unlocked) { setBadge(unlocked.name); setTimeout(() => setBadge(null), 3600) }
  }, [g])

  return createPortal(
    <>
      <div className="xp-pops" aria-live="polite">
        {pops.map((p) => (
          <div key={p.id} className="xp-pop"><b>+{p.xp} XP</b><span>{p.what}</span></div>
        ))}
        {badge && <div className="xp-pop badge"><Icon name="spark" size={16} color="#0B0B0C" sw={2.6} /><b>Badge</b><span>{badge}</span></div>}
      </div>
      {levelUp && (
        <div className="sheet-back levelup-back" onClick={() => setLevelUp(null)}>
          <div className="levelup rise" role="dialog" aria-modal="true" aria-label={`Level ${levelUp.level}`} onClick={(e) => e.stopPropagation()}>
            <div className="levelup-rays" aria-hidden="true" />
            <Mascot h={96} running style={{ position: 'relative' }} />
            <div className="label" style={{ color: 'var(--carbon)', marginTop: 18 }}>{levelUp.newRank ? 'New rank' : 'Level up'}</div>
            <div className="dot" style={{ fontSize: 120, lineHeight: .85, marginTop: 6 }}>{String(levelUp.level).padStart(2, '0')}</div>
            <div className="shout" style={{ fontSize: 30, marginTop: 10 }}>{levelUp.rank}</div>
            <p style={{ margin: '12px 0 0', fontSize: 16, fontWeight: 600 }}>{(levelAt(levelUp.level + 1) - levelAt(levelUp.level)).toLocaleString()} XP to level {levelUp.level + 1}.</p>
            <button className="btn ink stamp" style={{ marginTop: 22, minWidth: 200 }} onClick={() => setLevelUp(null)}>Keep going</button>
          </div>
        </div>
      )}
    </>,
    document.body,
  )
}
