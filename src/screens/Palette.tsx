import { useEffect, useMemo, useState } from 'react'
import { db, setKV } from '../db'
import { ymd } from '../lib'
import { go } from '../App'
import { Icon } from '../ui/bits'

interface Cmd { label: string; hint: string; run: () => void }

export default function Palette({ onClose, onCapture }: { onClose: () => void; onCapture: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const cmds: Cmd[] = useMemo(() => [
    { label: 'Capture', hint: 'N', run: onCapture },
    { label: 'Go to Today', hint: '1', run: () => go('today') },
    { label: 'Go to Ventures · RANGE Kit', hint: '2', run: () => go('ventures') },
    { label: 'Go to Money', hint: '3', run: () => go('money') },
    { label: 'Go to Studio', hint: '4', run: () => go('studio') },
    { label: 'Weekly and monthly review', hint: '5', run: () => go('review') },
    { label: 'Interests · F1, NBA, film, gear', hint: '6', run: () => go('interests') },
    { label: 'Settings', hint: '7', run: () => go('settings') },
    { label: 'Wake screen', hint: '', run: () => go('wake') },
    { label: 'Ask RANGE', hint: '', run: () => go('ask') },
    { label: 'Start focus block', hint: '', run: () => { setKV('focusRun', { startedAt: Date.now(), minutes: 30 }); go('today') } },
  ], [onCapture])
  const list = cmds.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()))
  const extra: Cmd[] = q.trim() ? [
    { label: `Add "${q.trim()}" to today's slate`, hint: 'TASK', run: () => db.tasks.add({ title: q.trim(), tag: 'TASK', date: ymd(), done: false, createdAt: Date.now() }) },
    { label: `Ask RANGE: ${q.trim()}`, hint: 'AI', run: () => go('ask') },
  ] : []
  const all = [...list, ...extra]
  useEffect(() => setI(0), [q])
  const exec = (c?: Cmd) => { if (!c) return; c.run(); onClose() }
  return (
    <div className="sheet-back" onClick={onClose} style={{ alignItems: 'flex-start', paddingTop: '12vh' }}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()} className="rise" style={{ width: 'min(600px,92vw)', background: '#121214', border: '1px solid var(--line)' }}>
        <div className="row" style={{ padding: '0 16px', borderBottom: '1px solid var(--line)' }}>
          <Icon name="search" size={18} color="var(--dim)" />
          <input autoFocus aria-label="Search commands" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a command, a task, or a question"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(all.length - 1, x + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
              if (e.key === 'Enter') exec(all[i])
            }}
            style={{ flex: 1, height: 56, background: 'transparent', border: 0, outline: 'none', fontSize: 16 }} />
        </div>
        <div style={{ maxHeight: 360, overflow: 'auto', padding: 6 }}>
          {all.map((c, k) => (
            <button key={c.label} onMouseEnter={() => setI(k)} onClick={() => exec(c)} className="between" style={{ width: '100%', height: 44, padding: '0 12px', border: 0, background: k === i ? 'var(--panel2)' : 'transparent', textAlign: 'left', fontSize: 14 }}>
              <span>{c.label}</span><span className="mono" style={{ fontSize: 10, color: k === i ? 'var(--fluoro)' : 'var(--dim)' }}>{c.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
