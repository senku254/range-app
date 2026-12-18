import { ACTIVE_MIN, DAILY_SOFT_CAP, EARN_TABLE, MAX_PASSES, RANKS, XP } from '../game'
import { parseYmd } from '../life'
import { Check, Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, Section } from '../ui/layout'
import { Flame, useGame, XPBar } from '../ui/reward'

export default function Rewards() {
  const g = useGame()
  if (!g) return <div className="page" />
  const toNext = g.span - g.into
  const last28 = g.days.slice(-28)
  const pad = Array.from({ length: Math.max(0, 28 - last28.length) })
  const top = Math.max(1, ...last28.map((d) => d.xp))
  const gotBadges = g.badges.filter((b) => b.got).length
  return (
    <>
      <PageHero art="wake" outline={`LV ${g.level}`} kicker={<>Rewards · {g.total.toLocaleString()} XP all time</>}
        title={<>Level {g.level}. <em style={{ color: 'var(--fluoro)' }}>{g.rank}.</em></>}
        sub={`${toNext.toLocaleString()} XP to level ${g.level + 1}.${g.nextRank ? ` ${RANKS[Math.floor(g.nextRank / 5)]} at level ${g.nextRank}.` : ''} Everything you log pays, and showing up every day pays most.`} />
      <div className="page">
        <div className="grid-12">
          <Section className="c7" label={g.rank} title="Level">
            <Tilt className="card cut" max={4}>
              <div className="between" style={{ alignItems: 'flex-end' }}>
                <span className="dot" style={{ fontSize: 96, lineHeight: .8, color: 'var(--fluoro)' }}>{String(g.level).padStart(2, '0')}</span>
                <span className="stack" style={{ alignItems: 'flex-end', gap: 2 }}><span className="dot" style={{ fontSize: 30 }}>+{g.todayXP}</span><span className="label">XP today</span></span>
              </div>
              <div style={{ marginTop: 18 }}><XPBar pct={g.pct} h={14} /></div>
              <div className="between" style={{ marginTop: 8 }}><span className="small">{g.into.toLocaleString()} / {g.span.toLocaleString()} XP</span><span className="small">level {g.level + 1} in {toNext.toLocaleString()}</span></div>
              <div className="label" style={{ marginTop: 22 }}>Crew ranks · one every 5 levels</div>
              <div className="ladder" style={{ marginTop: 8 }}>
                {RANKS.map((r, i) => {
                  const at = i * 5 || 1
                  const cur = Math.min(RANKS.length - 1, Math.floor(g.level / 5)) === i
                  return <div key={r} className={cur ? 'on' : g.level >= at ? 'past' : ''}><div className="mono" style={{ fontSize: 11 }}>LV {at}</div><div style={{ fontSize: 14, fontWeight: 600 }}>{r}</div></div>
                })}
              </div>
            </Tilt>
          </Section>

          <Section className="c5" label={`Earn ${ACTIVE_MIN} XP a day to keep it`} title="Streak">
            <div className="card">
              <div className="between" style={{ alignItems: 'flex-end' }}>
                <span className="row" style={{ gap: 10, alignItems: 'center' }}><Flame size={40} color={g.todayActive ? 'var(--orange)' : '#4A4D53'} /><span className="dot" style={{ fontSize: 64, lineHeight: .85 }}>{g.streak}</span></span>
                <span className="stack" style={{ alignItems: 'flex-end', gap: 2 }}><span className="small">best <b style={{ color: 'var(--bone)' }}>{g.best}</b></span><span className="small">boost <b style={{ color: 'var(--fluoro)' }}>×{g.multiplier.toFixed(1)}</b></span></span>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 16 }}>
                {Array.from({ length: MAX_PASSES }, (_, i) => <span key={i} className="row" style={{ gap: 6, padding: '6px 10px', border: `1.5px ${i < g.passes ? 'solid' : 'dashed'} ${i < g.passes ? 'var(--ochre)' : 'var(--line)'}`, color: i < g.passes ? 'var(--ochre)' : 'var(--faint)', fontSize: 13, fontWeight: 600 }}><Icon name="check" size={14} />Rest pass</span>)}
              </div>
              <p className="small" style={{ margin: '10px 0 0' }}>Every 7 days in a row earns a rest pass and adds 10% to all XP, up to +50%. A pass covers one missed day by itself.</p>
              <div className="label" style={{ marginTop: 18 }}>Last 4 weeks</div>
              <div className="heat" style={{ marginTop: 8 }} role="img" aria-label={`${last28.filter((d) => d.active).length} active days in the last 28`}>
                {pad.map((_, i) => <span key={`p${i}`} style={{ opacity: .35 }} />)}
                {last28.map((d, i) => {
                  const lvl = !d.active ? 0 : d.xp >= top * .75 ? 3 : d.xp >= top * .4 ? 2 : 1
                  return <span key={d.day} title={`${parseYmd(d.day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.xp} XP${d.pass ? ' · rest pass used' : ''}`}
                    className={`${d.pass ? 'pass' : lvl ? `a${lvl}` : ''}${i === last28.length - 1 ? ' today' : ''}`} />
                })}
              </div>
            </div>
          </Section>

          <Section className="c7" label="Resets at midnight" title="Today's call sheet">
            <div className="card">
              <div className="label">The three · +{XP.callSheet} XP when all done</div>
              {g.quests.filter((q) => q.core).map((q) => <QuestRow key={q.id} label={q.label} done={q.done} />)}
              <div className="label" style={{ marginTop: 18 }}>Bonus calls · +{XP.bonusQuest} XP each</div>
              {g.quests.filter((q) => !q.core).map((q) => <QuestRow key={q.id} label={q.label} done={q.done} />)}
              <a href="#/today" className="btn sm" style={{ marginTop: 16 }}>Go to Today<Icon name="arrow" size={16} /></a>
            </div>
          </Section>

          <Section className="c5" label={`+${g.todayXP} XP so far`} title="Today's log">
            <div className="card rows">
              {g.today.map((e, i) => <div key={i} className="row-item"><span className="dot" style={{ width: 52, flexShrink: 0, color: 'var(--fluoro)', fontSize: 18 }}>+{e.xp}</span><div className="t" style={{ flex: 1, minWidth: 0, fontSize: 15 }}>{e.what}</div></div>)}
              {g.callSheetDone && <div className="row-item"><span className="dot" style={{ width: 52, flexShrink: 0, color: 'var(--fluoro)', fontSize: 18 }}>+{XP.callSheet}</span><div className="t" style={{ flex: 1, fontSize: 15 }}>Call sheet wrapped</div></div>}
              {!g.today.length && <p className="empty">Nothing yet today. Log court, start the one thing, tick a habit: it all pays.</p>}
            </div>
          </Section>

          <Section className="c12" label={`${gotBadges} of ${g.badges.length}`} title="Badges">
            <div className="badges">
              {g.badges.map((b) => (
                <div key={b.id} className={`badge-tile cut${b.got ? ' got' : ''}`}>
                  <span className="ico"><Icon name={b.got ? 'check' : 'spark'} size={16} color={b.got ? '#0B0B0C' : 'var(--faint)'} sw={2.4} /></span>
                  <b style={{ fontSize: 16, color: b.got ? 'var(--bone)' : 'var(--muted)' }}>{b.name}</b>
                  <span className="small" style={{ fontSize: 13 }}>{b.how}</span>
                  {b.progress && <span className="mono" style={{ fontSize: 11.5, color: 'var(--dim)', marginTop: 'auto' }}>{b.progress}</span>}
                </div>
              ))}
            </div>
          </Section>

          <Section className="c12" label="The rules, in full" title="How XP works">
            <div className="grid-12">
              <div className="card rows c7">
                {EARN_TABLE.map(([k, v]) => <div key={k} className="row-item"><div className="t" style={{ flex: '0 0 46%', fontSize: 15 }}>{k}</div><div className="s" style={{ flex: 1, fontSize: 14, marginTop: 0 }}>{v}</div></div>)}
              </div>
              <div className="card c5 stack" style={{ gap: 12, alignSelf: 'start' }}>
                <p className="body" style={{ fontSize: 15 }}><b style={{ color: 'var(--bone)' }}>Undo takes it back.</b> XP is counted from what you've logged, so deleting a log removes its XP, and your phone and laptop always agree.</p>
                <p className="body" style={{ fontSize: 15 }}><b style={{ color: 'var(--bone)' }}>No grinding.</b> After {DAILY_SOFT_CAP} XP in a day, XP counts half. Coming back tomorrow is worth more.</p>
                <p className="body" style={{ fontSize: 15 }}><b style={{ color: 'var(--bone)' }}>Honesty pays.</b> A logged rest day or money spent still earns a little, so you never need to hide a bad day.</p>
                <p className="body" style={{ fontSize: 15 }}><b style={{ color: 'var(--bone)' }}>The curve.</b> Early levels come in days. Level 20 takes about two months of good days, level 50 about a year.</p>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </>
  )
}

function QuestRow({ label, done }: { label: string; done: boolean }) {
  return (
    <div className="row" style={{ gap: 12, padding: '11px 0', borderTop: '1px solid var(--line2)' }}>
      <Check on={done} />
      <span style={{ fontSize: 16, color: done ? 'var(--faint)' : 'var(--bone)', textDecoration: done ? 'line-through' : 'none' }}>{label}</span>
    </div>
  )
}
