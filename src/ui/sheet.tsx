import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useDialog } from './hooks'

/** A panel over the screen: up from the bottom on the phone, centred on the laptop. Escape or a tap outside closes it. */
export function Sheet({ title, onClose, tall, children }: { title: string; onClose: () => void; tall?: boolean; children: ReactNode }) {
  const ref = useDialog(onClose)
  return createPortal(
    <div className="sheet-back" onClick={onClose}>
      <div ref={ref} tabIndex={-1} className={`sheet rise${tall ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} style={{ outline: 'none' }}>
        <div className="between"><h2 className="serif" style={{ margin: 0, fontSize: 32, lineHeight: 1.1 }}>{title}</h2><button onClick={onClose} className="textbtn quiet">Close</button></div>
        {children}
      </div>
    </div>, document.body)
}
