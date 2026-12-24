import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** A panel over the screen: up from the bottom on the phone, centred on the laptop. Escape or a tap outside closes it. */
export function Sheet({ title, onClose, tall, children }: { title: string; onClose: () => void; tall?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const el = ref.current
    if (el && !el.contains(document.activeElement)) el.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current() }
      if (e.key !== 'Tab' || !el) return
      const all = [...el.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea')].filter((x) => x.offsetParent)
      const first = all[0], end = all[all.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); end?.focus() }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first?.focus() }
    }
    addEventListener('keydown', k)
    return () => { removeEventListener('keydown', k); before?.focus?.() }
  }, [])
  return createPortal(
    <div className="sheet-back" onClick={onClose}>
      <div ref={ref} tabIndex={-1} className={`sheet rise${tall ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} style={{ outline: 'none' }}>
        <div className="between"><h2 className="serif" style={{ margin: 0, fontSize: 32, lineHeight: 1.1 }}>{title}</h2><button onClick={onClose} className="textbtn quiet">Close</button></div>
        {children}
      </div>
    </div>, document.body)
}
