import { useEffect, useMemo, useState } from 'react'
import { db, getKV, setKV } from '../db'
import { ymd } from '../lib'
import { go, useNav } from '../App'
import { Icon } from '../ui/bits'
import { toast } from '../ui/toast'
import { openAssistant } from '../assistant'
import { openMoneyLog } from './MoneyLog'

interface Cmd { label: string; hint: string; run: () => void }

export default function Palette({ onClose, onCapture }: { onClose: () => void; onCapture: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const nav = useNav()
  const cmds: Cmd[] = useMemo(() => [
    { label: 'Capture', hint: 'N', run: onCapture },
    ...nav.map((n, i) => ({ label: n.sub ? `${n.label}: ${n.sub}` : n.label, hint: i < 9 ? String(i + 1) : '', run: () => go(n.r) })),
    { label: 'Ask RANGE', hint: '', run: () => openAssistant() },
    { label: 'Tasks and errands', hint: '', run: () => go('tasks') },
    { label: 'Plan the day', hint: '', run: () => go('plan') },
    { label: 'Close the day', hint: '', run: () => go('close') },
    { label: 'Log a spend', hint: '', run: () => openMoneyLog({ mode: 'spend' }) },
    { label: 'Log a training session', hint: '', run: () => { go('you'); setTimeout(() => document.getElementById('log')?.scrollIntoView({ behavior: 'smooth' }), 300) } },
    { label: 'Skill library', hint: '', run: () => { location.hash = '#/studio/skills' } },
    { label: 'Inbox and notes', hint: '', run: () => { location.hash = '#/studio/inbox' } },
    { label: 'Bills', hint: '', run: () => { location.hash = '#/money/plan' } },
    { label: 'Wake screen', hint: '', run: () => go('wake') },
    { label: 'Start the one thing', hint: '', run: async () => { await setKV('focusRun', { startedAt: Date.now(), minutes: await getKV('focusMinutes', 30) }); go('today') } },
  ], [onCapture, nav.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = cmds.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()))
  const extra: Cmd[] = q.trim() ? [
    { label: `Add “${q.trim()}” to today`, hint: '', run: async () => { const id = await db.tasks.add({ title: q.trim(), tag: 'TASK', date: ymd(), done: false, createdAt: Date.now() }); toast('Added to today', () => db.tasks.delete(id)) } },
    { label: `Ask RANGE: ${q.trim()}`, hint: '', run: () => openAssistant(q) },
  ] : []
  const all = [...list, ...extra]
  useEffect(() => setI(0), [q])
  const exec = (c?: Cmd) => { if (!c) return; c.run(); onClose() }
  return (
    <div className="sheet-back" onClick={onClose} style={{ alignItems: 'flex-start', paddingTop: '12vh' }}>
      <div role="dialog" aria-modal="true" aria-label="Search" onClick={(e) => e.stopPropagation()} className="rise" style={{ width: 'min(600px,92vw)', background: '#121214', border: '1px solid var(--line)' }}>
        <div className="row" style={{ padding: '0 16px', borderBottom: '1px solid var(--line)' }}>
          <Icon name="search" size={18} color="var(--dim)" />
          <input autoFocus aria-label="Search commands" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, add a task, or ask"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(all.length - 1, x + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
              if (e.key === 'Enter') exec(all[i])
            }}
            style={{ flex: 1, height: 60, background: 'transparent', border: 0, outline: 'none', fontSize: 17 }} />
        </div>
        <div style={{ maxHeight: 440, overflow: 'auto', padding: 6 }}>
          {all.map((c, k) => (
            <button key={c.label} onMouseEnter={() => setI(k)} onClick={() => exec(c)} className="between" style={{ width: '100%', minHeight: 48, padding: '6px 14px', border: 0, background: k === i ? 'var(--panel2)' : 'transparent', textAlign: 'left', fontSize: 16, lineHeight: 1.3 }}>
              <span>{c.label}</span><span className="small">{c.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
