import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getKV, setKV } from '../db'
import { DEFAULT_TOPICS, refreshFeeds, timeAgo, TOPICS, type FeedCache, type FeedItem } from '../online'
import { Icon, Label } from '../ui/bits'

export default function Interests() {
  const topics = useLiveQuery(() => getKV<string[]>('interests', DEFAULT_TOPICS), [])
  const feed = useLiveQuery(() => getKV<FeedCache | null>('feedCache', null), [])
  const [filter, setFilter] = useState<string>('all')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)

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
  const items = (feed?.items ?? []).filter((i) => filter === 'all' || i.topic === filter)
  const shown = [...new Set((feed?.items ?? []).map((i) => i.topic))]

  return (
    <div style={{ padding: '20px 22px 40px', maxWidth: 980 }}>
      <Label>Interests · updated {feed ? timeAgo(feed.fetchedAt) : 'never'}</Label>
      <h1 className="serif" style={{ margin: '10px 0 0', fontSize: 44, lineHeight: 1 }}>Off the <em style={{ color: 'var(--fluoro)' }}>clock.</em></h1>
      <p style={{ fontSize: 14, color: 'var(--muted)', margin: '10px 0 0', maxWidth: 560 }}>The stuff you follow, in one place. Read it after the one thing is done.</p>

      <div className="row" style={{ gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
        <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>ALL</button>
        {shown.map((t) => <button key={t} className={`chip${filter === t ? ' on' : ''}`} onClick={() => setFilter(t)}>{t.toUpperCase()}</button>)}
        <button className="btn ghost sm" onClick={() => setEditing(!editing)} style={{ marginLeft: 'auto' }}>{editing ? 'Done' : 'Choose topics'}</button>
        <button className="btn ghost sm" aria-label="Refresh" disabled={busy} onClick={() => load(topics ?? DEFAULT_TOPICS, true)}>{busy ? 'Loading…' : 'Refresh'}</button>
      </div>

      {editing && (
        <div className="card cut" style={{ marginTop: 12 }}>
          <Label>Follow</Label>
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {TOPICS.map((t) => <button key={t.id} className={`chip${topics?.includes(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)}>{t.label.toUpperCase()}</button>)}
          </div>
        </div>
      )}

      {err && <div style={{ fontSize: 13, color: 'var(--orange)', marginTop: 12 }}>{err}</div>}
      {!!feed?.failed.length && <div className="mono" style={{ fontSize: 10, color: 'var(--dim)', marginTop: 10 }}>COULDN'T LOAD: {feed.failed.join(' · ').toUpperCase()}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 12, marginTop: 16 }}>
        {items.map((it) => <Story key={it.link} it={it} />)}
      </div>
      {!items.length && !busy && <p style={{ color: 'var(--dim)', fontSize: 14, marginTop: 20 }}>{topics?.length ? 'No stories yet. Tap Refresh when you are online.' : 'Pick a few topics to follow.'}</p>}
    </div>
  )
}

function Story({ it }: { it: FeedItem }) {
  const [img, setImg] = useState(!!it.image)
  return (
    <a href={it.link} target="_blank" rel="noopener noreferrer" className="card cut" style={{ color: 'inherit', display: 'flex', flexDirection: 'column', gap: 10, padding: 0, overflow: 'hidden' }}>
      {img && <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImg(false)} style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block', filter: 'saturate(.85) contrast(1.05)' }} />}
      <div style={{ padding: img ? '0 14px 14px' : 14 }}>
        <div className="mono" style={{ fontSize: 10, color: 'var(--fluoro)', letterSpacing: '.08em' }}>{it.topic.toUpperCase()} · {it.source.toUpperCase()} · {timeAgo(it.date)}</div>
        <div style={{ fontSize: 15, lineHeight: 1.35, marginTop: 6 }}>{it.title}</div>
        <div className="row" style={{ gap: 6, marginTop: 8, color: 'var(--dim)', fontSize: 12 }}>Read<Icon name="arrow" size={12} color="var(--dim)" /></div>
      </div>
    </a>
  )
}
