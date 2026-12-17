import { useState } from 'react'
import { askRange, aiErrorText } from '../ai'
import { Icon } from '../ui/bits'

const SUGGEST = ["What's my next step on RANGE Kit?", 'How much have I saved toward the kit?', "What's due this week?", 'How has my training and sleep been?']

export default function AskPanel({ full = false }: { full?: boolean }) {
  const [q, setQ] = useState('')
  const [asked, setAsked] = useState(SUGGEST[0])
  const [answer, setAnswer] = useState('')
  const [from, setFrom] = useState('')
  const [loading, setLoading] = useState(false)
  const ask = async (question: string) => {
    if (!question.trim()) return
    setAsked(question); setLoading(true); setAnswer(''); setFrom('')
    try {
      const a = await askRange(question)
      const m = a.match(/\n?FROM:(.*)$/s)
      setAnswer(m ? a.slice(0, m.index).trim() : a); setFrom(m ? m[1].trim() : '')
    } catch (e) { setAnswer(aiErrorText(e)) } finally { setLoading(false); setQ('') }
  }
  return (
    <div className="stack" style={{ gap: 16, flex: 1, maxWidth: full ? 640 : undefined, width: '100%' }}>
      <div className="row" style={{ gap: 8 }}><Icon name="spark" size={16} color="var(--ochre)" sw={2} /><span className="label" style={{ color: 'var(--ochre)' }}>Ask RANGE</span></div>
      <div className="serif" style={{ fontSize: full ? 40 : 30, lineHeight: 1.15, color: 'var(--sand)' }}>{asked}</div>
      {loading ? <div className="mono" style={{ fontSize: 13, color: 'var(--dim)' }}><span className="rec">●</span> Thinking with your records…</div>
        : answer ? <div style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--muted)', whiteSpace: 'pre-wrap' }}>{answer}</div>
        : <div className="stack" style={{ gap: 8 }}>{SUGGEST.map((s) => <button key={s} onClick={() => ask(s)} className="btn sm" style={{ justifyContent: 'flex-start', textAlign: 'left', height: 'auto', minHeight: 48, padding: '12px 14px', fontSize: 15 }}>{s}</button>)}</div>}
      {from && <div className="mono" style={{ fontSize: 12, color: 'var(--dim)', letterSpacing: '.1em', lineHeight: 1.7, textTransform: 'uppercase' }}>From: {from}</div>}
      <div style={{ flex: 1 }} />
      <form onSubmit={(e) => { e.preventDefault(); ask(q) }} className="stack" style={{ gap: 8 }}>
        <label className="label" htmlFor="ask">Ask anything</label>
        <div className="row" style={{ gap: 8 }}>
          <input id="ask" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="How many brokered days this month?" />
          <button className="btn light" aria-label="Ask" style={{ width: 52, padding: 0, flexShrink: 0 }}><Icon name="arrow" color="#0B0B0C" /></button>
        </div>
      </form>
    </div>
  )
}
