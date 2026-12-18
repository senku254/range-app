import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getKV, setKV } from '../db'
import { CUSTOM, customLabel, DEFAULT_TOPICS, isCustom, MAX_CUSTOM, refreshFeeds, timeAgo, TOPICS, type FeedCache, type FeedItem } from '../online'
import { Icon } from '../ui/bits'
import { Tilt } from '../ui/depth'
import { PageHero, Section } from '../ui/layout'

export default function Interests() {
  const topics = useLiveQuery(() => getKV<string[]>('interests', DEFAULT_TOPICS), [])
  const feed = useLiveQuery(() => getKV<FeedCache | null>('feedCache', null), [])
  const [filter, setFilter] = useState<string>('all')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)
  const [mine, setMine] = useState('')

  const load = async (t: string[], force = false) => {
    setBusy(true); setErr('')
    setErr((await refreshFeeds(t, force)) ?? '')
    setBusy(false)
  }
  const topicKey = topics?.join()
  useEffect(() => { if (topicKey !== undefined) load(topicKey ? topicKey.split(',') : []) }, [topicKey])

  const toggle = (id: string) => {
    const cur = topics ?? DEFAULT_TOPICS
    setKV('interests', cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])
  }
  const custom = (topics ?? []).filter(isCustom)
  const addMine = (e: React.FormEvent) => {
    e.preventDefault()
    const words = mine.replace(/[,|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!words) return
    const cur = topics ?? DEFAULT_TOPICS
    if (custom.length >= MAX_CUSTOM) { setErr(`You can follow up to ${MAX_CUSTOM} of your own. Remove one to add another.`); return }
    if (!cur.some((t) => t.toLowerCase() === (CUSTOM + words).toLowerCase())) setKV('interests', [...cur, CUSTOM + words])
    setMine('')
  }
  const items = (feed?.items ?? []).filter((i) => filter === 'all' || i.topic === filter)
  const shown = [...new Set((feed?.items ?? []).map((i) => i.topic))]

  return (
    <>
      <PageHero art="interests" outline="OFF CLOCK" kicker={<>Interests · updated {feed ? `${timeAgo(feed.fetchedAt)} ago` : 'never'}</>}
        title={<>Off the <em style={{ color: 'var(--fluoro)' }}>clock.</em></>} sub="The stuff you follow, in one place. Read it after the one thing is done." />
      <div className="page-tabs">
        <div className="row" style={{ gap: 8, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 2 }}>
          <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>ALL</button>
          {shown.map((t) => <button key={t} className={`chip${filter === t ? ' on' : ''}`} style={{ flexShrink: 0 }} onClick={() => setFilter(t)}>{t.toUpperCase()}</button>)}
        </div>
      </div>
      <div className="page" style={{ paddingTop: 'var(--s2)' }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 'var(--s4)' }}>
          <button className={`btn sm${editing ? '' : ' light'}`} onClick={() => setEditing(!editing)}>{editing ? 'Done' : <><Icon name="plus" size={16} color="#0B0B0C" />Add or choose topics</>}</button>
          <button className="btn sm" aria-label="Refresh" disabled={busy} onClick={() => load(topics ?? DEFAULT_TOPICS, true)}>{busy ? 'Loading…' : 'Refresh'}</button>
          {!!feed?.failed.length && <span className="small">Couldn't load: {feed.failed.join(', ')}</span>}
        </div>
        {editing && (
          <div className="grid-12" style={{ marginBottom: 'var(--s5)' }}>
            <Section className="c7" label="Tap to follow or unfollow" title="Topics">
              <div className="card chips">
                {TOPICS.map((t) => <button key={t.id} className={`chip${topics?.includes(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)}>{t.label.toUpperCase()}</button>)}
              </div>
            </Section>
            <Section className="c5" label={`Anything else · up to ${MAX_CUSTOM}`} title="Your own">
              <div className="card stack" style={{ gap: 14 }}>
                <form onSubmit={addMine} className="row" style={{ gap: 8 }}>
                  <input className="input" aria-label="Add an interest" placeholder="Kenya basketball, Sony FX3, moving postcards" value={mine} onChange={(e) => setMine(e.target.value)} />
                  <button className="btn light" aria-label="Add interest" style={{ width: 52, padding: 0, flexShrink: 0 }}><Icon name="plus" color="#0B0B0C" /></button>
                </form>
                {custom.length ? (
                  <div className="chips">
                    {custom.map((id) => <button key={id} className="chip on" aria-label={`Remove ${customLabel(id)}`} onClick={() => toggle(id)}>{customLabel(id).toUpperCase()}<Icon name="x" size={13} color="#0B0B0C" sw={2.4} /></button>)}
                  </div>
                ) : <p className="small" style={{ margin: 0 }}>Type a few words: a team, a camera, a director, a style. RANGE pulls the latest news on it.</p>}
              </div>
            </Section>
          </div>
        )}
        {err && <p style={{ fontSize: 15, color: 'var(--orange)', margin: '0 0 16px' }}>{err}</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,300px),1fr))', gap: 'var(--gap)' }}>
          {items.map((it) => <Story key={it.link} it={it} />)}
        </div>
        {!items.length && !busy && <p className="empty">{topics?.length ? 'No stories yet. Tap Refresh when you are online.' : 'Pick a few topics to follow.'}</p>}
      </div>
    </>
  )
}

function Story({ it }: { it: FeedItem }) {
  const [img, setImg] = useState(!!it.image)
  return (
    <Tilt className="cut reveal" max={4}>
      <a href={it.link} target="_blank" rel="noopener noreferrer" className="card" style={{ color: 'inherit', display: 'flex', flexDirection: 'column', gap: 12, padding: 0, overflow: 'hidden', height: '100%' }}>
        {img && <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImg(false)} style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block', filter: 'saturate(.85) contrast(1.05)' }} />}
        <div style={{ padding: img ? '0 var(--card-pad) var(--card-pad)' : 'var(--card-pad)', display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div className="mono" style={{ fontSize: 12, color: 'var(--fluoro)', letterSpacing: '.08em' }}>{it.topic.toUpperCase()} · {it.source} · {timeAgo(it.date)}</div>
          <div style={{ fontSize: 18, fontWeight: 600, lineHeight: 1.35, marginTop: 8 }}>{it.title}</div>
          <div className="row" style={{ gap: 6, marginTop: 'auto', paddingTop: 12, color: 'var(--dim)', fontSize: 14 }}>Read<Icon name="arrow" size={14} color="var(--dim)" /></div>
        </div>
      </a>
    </Tilt>
  )
}
