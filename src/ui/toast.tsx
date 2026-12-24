import { useEffect, useState } from 'react'

type Undo = () => unknown
interface Note { id: number; text: string; undo?: Undo }
let last = 0

/** A short confirmation at the bottom of the screen, with Undo when the step can be taken back. */
export const toast = (text: string, undo?: Undo) => { dispatchEvent(new CustomEvent<Note>('range:toast', { detail: { id: ++last, text, undo } })) }

export function Toaster() {
  const [note, setNote] = useState<Note | null>(null)
  const [hold, setHold] = useState(false)
  useEffect(() => {
    const f = (e: Event) => setNote((e as CustomEvent<Note>).detail)
    addEventListener('range:toast', f)
    return () => removeEventListener('range:toast', f)
  }, [])
  // Stays while the pointer or keyboard is on it, so Undo doesn't slip away.
  useEffect(() => {
    if (!note || hold) return
    const t = setTimeout(() => setNote(null), note.undo ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [note, hold])
  return (
    <div aria-live="polite" role="status">
      {note && (
        <div key={note.id} className="toast" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
          <span>{note.text}</span>
          {note.undo && <button onClick={() => { const u = note.undo!; setHold(false); setNote(null); void u() }}>Undo</button>}
        </div>
      )}
    </div>
  )
}
