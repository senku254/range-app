import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { aiErrorText, transcribe } from '../ai'
import { answer, approve, faultOf, getVersion, isWaiting, openQuestions, recentChat, reply, send, setSuggestion, subscribe } from '../assistant'
import { db, getKV, type Chat, type ChatMessage, type Question, type Suggestion } from '../db'
import { SIZES } from '../ideas'
import { kes, vibrate, ymd } from '../lib'
import { answerOffer, currentRoutine } from '../routine'
import { shortDay } from '../life'
import { Icon, Mascot } from '../ui/bits'
import { useDialog } from '../ui/hooks'
import { toast } from '../ui/toast'

const START: Record<string, string[]> = {
  money: ['Where did my money go this month?', 'How far is my current goal?', 'What could I cut to reach it sooner?'],
  you: ['Any patterns in my sleep, training and habits?', 'What should I train next this week?', 'Who should I check in with?'],
  tasks: ['What should I do first today?', 'Break my biggest task into steps', 'What have I been putting off?'],
  studio: ['What’s the next step on my jobs?', 'What should I practise from my saves?', 'Build me a routine from my saved drills'],
  ideas: ['Which idea should I work on next?', 'Which idea could I shoot this week?', 'What have I saved that fits my ideas?'],
  board: ['Help me develop this idea', 'What should I shoot first?', 'What have I saved that fits this?'],
  review: ['How is this week going so far?', 'Where did my money go this month?', 'How has my training and sleep been?'],
}
const ANY = ['What’s due this week?', 'What’s safe to spend this week?', 'How far is my current goal?']

/** The floating button. It tucks away while you scroll down and comes back when you scroll up or stop at the end. */
export function AssistantButton({ onOpen }: { onOpen: () => void }) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    let last = scrollY
    const f = () => {
      const y = scrollY, end = y + innerHeight >= document.documentElement.scrollHeight - 40
      if (y < 60 || end) setAway(false)
      else if (Math.abs(y - last) > 8) setAway(y > last)
      else return
      last = y
    }
    addEventListener('scroll', f, { passive: true })
    return () => removeEventListener('scroll', f)
  }, [])
  return <div className={`ai-btn${away ? ' away' : ''}`}><button className="stamp" aria-label="Ask RANGE" onFocus={() => setAway(false)} onClick={onOpen}><Mascot h={34} color="var(--carbon)" /></button></div>
}

/** The conversation: over the screen on the phone, beside it on a wide laptop window. */
export default function Assistant({ route, where, sub, first, beside, onClose }: { route: string; where: string; sub?: string; first: { q: string; n: number }; beside: boolean; onClose: () => void }) {
  const idea = route === 'ideas' && Number(sub) ? Number(sub) : undefined
  const board = useLiveQuery(async () => idea ? (await db.ideas.get(idea))?.title : undefined, [idea])
  const place = board || where
  const about = board ? `the idea board "${board}"` : where
  // undefined while it looks for a conversation to pick up; null for a new one.
  const [id, setId] = useState<number | null | undefined>(undefined)
  const [list, setList] = useState(false)
  const [text, setText] = useState('')
  const chat = useLiveQuery(async () => id ? await db.chats.get(id) : undefined, [id])
  useSyncExternalStore(subscribe, getVersion)
  const busy = isWaiting(id ?? undefined), fault = faultOf(id ?? undefined)
  const ref = useDialog(onClose, beside)
  const field = useRef<HTMLTextAreaElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const asked = useRef(-1)

  const open = busy ? undefined : openQuestions(chat)
  const last = chat?.messages.at(-1)
  const drafted = last?.who === 'range' && !!last.suggestions?.some((s) => (s.kind === 'idea_draft' || s.kind === 'routine') && s.state === 'open')
  const ask = async (q: string, to = id) => {
    if (!q.trim() || (busy && to !== null)) return
    setText(''); setList(false)
    // While it's asking, what you type answers the question that's showing.
    if (to && to === id && open) return reply(to, open.findIndex((x) => x.a === undefined), q, about)
    // The chat stays about a board you've left only while a draft for it is under way.
    setId(await send(q, about, to ?? undefined, idea ?? (drafted || last?.questions?.length ? undefined : null)))
  }
  useEffect(() => { recentChat().then((c) => setId((now) => now === undefined ? c ?? null : now)) }, [])
  // A question handed over from search is asked once, in a conversation of its own.
  useEffect(() => { if (first.q && asked.current !== first.n) { asked.current = first.n; void ask(first.q, null) } }, [first]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (beside) field.current?.focus() }, [beside, id])
  const count = chat?.messages.length ?? 0
  // Your latest question sits at the top, so a long answer reads from its first line.
  useEffect(() => { const b = body.current, q = [...b?.querySelectorAll<HTMLElement>('.ai-me') ?? []].at(-1); if (b && q) b.scrollTop += q.getBoundingClientRect().top - b.getBoundingClientRect().top - 20 }, [count, busy, fault, id, list])
  const answered = open?.filter((q) => q.a !== undefined).length ?? 0
  useEffect(() => { 
    const b = body.current
    if (!answered || !b) return
    b.scrollTop = b.scrollHeight
    // The answer you tapped is gone, so the keyboard carries on from the next question.
    if (document.activeElement === document.body) [...b.querySelectorAll('.ai-ask')].at(-1)?.querySelector('button')?.focus({ preventScroll: true })
  }, [answered])
  useEffect(() => { const f = field.current; if (f) { f.style.height = 'auto'; f.style.height = `${Math.min(f.scrollHeight + 2, 140)}px` } }, [text])

  // On the phone the panel ends where the keyboard starts.
  useEffect(() => {
    const v = visualViewport, el = ref.current
    if (beside || !v || !el) return
    const f = () => { const kb = Math.max(0, innerHeight - v.height - v.offsetTop); el.style.bottom = `${kb}px`; el.style.top = kb > 120 ? `${v.offsetTop}px` : '' }
    f(); v.addEventListener('resize', f); v.addEventListener('scroll', f)
    return () => { v.removeEventListener('resize', f); v.removeEventListener('scroll', f) }
  }, [beside, ref])

  const unanswered = !busy && chat?.messages.at(-1)?.who === 'me'
  const panel = (
    <div ref={ref} tabIndex={-1} className={`ai ${beside ? 'beside' : 'over rise'}`} role={beside ? 'complementary' : 'dialog'} aria-modal={beside ? undefined : true} aria-label="Ask RANGE" onClick={(e) => e.stopPropagation()}>
      <header>
        <Mascot h={32} />
        <div><h2>{list ? 'Your chats' : 'Ask RANGE'}</h2><span className="small">{list ? 'Each one goes after 30 days' : `Looking at ${place}`}</span></div>
        {!list && !!count && <button className="iconbtn" aria-label="New chat" onClick={() => { setId(null); field.current?.focus() }}><Icon name="plus" size={20} /></button>}
        <button className="iconbtn" aria-label={list ? 'Back to the chat' : 'Your chats'} aria-pressed={list} onClick={() => setList(!list)}><Icon name="chats" size={20} /></button>
        <button className="iconbtn" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
      </header>
      {list ? <Chats now={id ?? undefined} onPick={(c) => { setId(c); setList(false) }} /> : (
        <>
          <div ref={body} className="ai-body" aria-live="polite">
            {!count && id !== undefined && <div className="stack" style={{ gap: 12 }}>
              <p className="ai-text">Ask about anything you keep in RANGE. It can develop an idea, break a job into steps, line up tasks, reorder your goals and look things up. Nothing changes until you say so.</p>
              <div className="stack" style={{ gap: 8 }}>{(START[idea ? 'board' : route] ?? ANY).map((s) => <button key={s} className="btn ai-start" onClick={() => ask(s)}>{s}</button>)}</div>
            </div>}
            {chat?.messages.map((m, i) => m.who === 'me' ? <div key={i} className="ai-me">{m.text}</div> : (
              <div key={i} className="stack" style={{ gap: 12 }}>
                {m.text && <p className="ai-text">{m.text}</p>}
                {m.questions && <Asked qs={m.questions} live={m === last && !busy} onPick={(n, a) => reply(chat.id!, n, a, about)} draft={!!chat.idea} />}
                {m.suggestions?.map((s, k) => <Card key={k} s={s} chat={chat} at={[i, k]} here={idea} onChange={() => field.current?.focus()} onGo={beside ? undefined : onClose} />)}
                {m.web && <Sources web={m.web} />}
                {m.from && <span className="small">From: {m.from.join(', ')}</span>}
              </div>
            ))}
            {busy && <Busy />}
            {unanswered && <div className="stack" style={{ gap: 8, alignItems: 'flex-start' }}>
              <p role="alert" className="ai-text">{fault ?? 'This one wasn’t answered.'}</p>
              <button className="btn sm" onClick={() => answer(chat.id!, about)}>Try again</button>
            </div>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void ask(text) }}>
            <textarea ref={field} rows={1} className="input" aria-label={open ? 'Your answer' : 'Your question'} value={text} onChange={(e) => setText(e.target.value)} placeholder={open ? (open.find((q) => q.a === undefined)?.options.length ? 'Or answer in your own words' : 'Type your answer') : drafted ? 'What should change?' : count ? 'Ask a follow-up' : 'Ask RANGE anything'}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); void ask(text) } }} />
            {text.trim() ? <button className="btn light" aria-label="Ask" disabled={busy}><Icon name="arrow" size={20} sw={2} /></button> : <Voice onWords={(t) => setText((c) => c.trim() ? `${c.trim()} ${t}` : t)} />}
          </form>
        </>
      )}
    </div>
  )
  return createPortal(beside ? panel : <div className="ai-back" onClick={onClose}>{panel}</div>, document.body)
}

/** Speak instead of typing. The words land in the box to check before they're asked. */
function Voice({ onWords }: { onWords: (t: string) => void }) {
  const hasKey = useLiveQuery(() => getKV('geminiKey', '').then(Boolean), [])
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => () => { if (rec && rec.state !== 'inactive') rec.stop() }, [rec])
  if (!hasKey) return <button className="btn light" aria-label="Ask" disabled><Icon name="arrow" size={20} sw={2} /></button>
  const tap = async () => {
    if (rec) { rec.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!live.current) { stream.getTracks().forEach((t) => t.stop()); return }
      const mr = new MediaRecorder(stream), chunks: Blob[] = []
      mr.ondataavailable = (e) => chunks.push(e.data)
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        if (!live.current) return
        setRec(null); setBusy(true)
        try { const t = await transcribe(new Blob(chunks, { type: mr.mimeType })); if (t && live.current) onWords(t) } catch (e) { toast(aiErrorText(e)) } finally { setBusy(false) }
      }
      mr.start(); setRec(mr); vibrate(30)
    } catch { toast('RANGE can’t use the microphone. Allow it in your browser’s site settings.') }
  }
  return <button type="button" className="btn fill" aria-label={rec ? 'Stop recording' : busy ? 'Writing down what you said' : 'Speak your question'} aria-pressed={!!rec} disabled={busy} onClick={tap} style={rec ? { background: 'var(--red)' } : undefined}>{busy ? <span className="rec" aria-hidden="true">●</span> : <Icon name={rec ? 'stop' : 'mic'} size={20} sw={2} />}</button>
}

/** What it's doing, with a word about the wait when it's a long one. */
function Busy() {
  const [long, setLong] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLong(true), 9000); return () => clearTimeout(t) }, [])
  return <p className="small" style={{ margin: 0 }}><span className="rec" aria-hidden="true">●</span> {long ? 'Still on it. Drafts and web lookups take longer.' : 'Reading your records…'}</p>
}

/** Its questions, one at a time, with answers to tap. */
function Asked({ qs, live, draft, onPick }: { qs: Question[]; live: boolean; draft: boolean; onPick: (n: number, a: string | null) => void }) {
  const at = qs.findIndex((q) => q.a === undefined)
  const shown = at < 0 ? qs : qs.slice(0, live ? at + 1 : at)
  return (
    <>
      {shown.map((q, i) => {
        const now = live && i === at
        return (
          <div key={i} className="ai-ask" role="group" aria-label={q.q}>
            <h3>{q.q}</h3>
            <div className="chips">
              {now ? q.options.map((o) => <button key={o} className="chip" onClick={() => { vibrate(15); onPick(at, o) }}>{o}</button>) : <span className="chip on">{q.a}</span>}
            </div>
          </div>
        )
      })}
      {live && at >= 0 && <button className="textbtn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => onPick(at, null)}>{draft ? 'Skip and draft it now' : 'Skip the questions'}</button>}
    </>
  )
}

/** What it searched for, word for word, and the pages the answer came from. */
const Sources = ({ web }: { web: NonNullable<ChatMessage['web']> }) => (
  <div className="ai-web">
    <span className="small">{/^https?:/.test(web.asked[0]) ? web.sources.length ? 'Opened the page you pasted' : 'The page you pasted wouldn’t open' : <>Searched the web for {web.asked.map((q) => `“${q}”`).join(' and ')}</>}</span>
    {web.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"><span>{s.title}</span><span className="small">{new URL(s.url).hostname.replace(/^www\./, '')}</span></a>)}
  </div>
)

const YES: Record<Suggestion['kind'], string> = { tasks: 'Add them', idea_draft: 'Add to board', routine: 'Save routine', wishlist_order: 'Move it', goal_order: 'Change the order' }
const SIZE = Object.fromEntries(SIZES)

/** A suggested change. What's listed is read from your own records, so the card shows exactly what approving does. */
function Card({ s, chat, at: [m, k], here, onChange, onGo }: { s: Suggestion; chat: Chat; at: [number, number]; here?: number; onChange: () => void; onGo?: () => void }) {
  const [busy, setBusy] = useState(false)
  const rows = useLiveQuery(async () => {
    if (s.kind === 'tasks') return s.tasks.map((t) => [t.date === ymd() ? 'Today' : shortDay(t.date), t.title])
    if (s.kind === 'idea_draft') return s.shots.map((x) => [SIZE[x.size], x.text])
    if (s.kind === 'routine') return s.sessions.map((x) => [x.name, x.drills.map((d) => d.title).join(', then ')])
    if (s.kind === 'goal_order') return (await db.goals.bulkGet(s.ids)).flatMap((g, i) => g ? [[`${i + 1}`, g.name]] : [])
    if (s.kind !== 'wishlist_order') return []
    return (await db.board.bulkGet(s.ids)).flatMap((w, i) => w ? [[`${i + 1}`, `${w.name}${w.price ? `, KES ${kes(w.price)}` : ''}`]] : [])
  }, [s])
  // The board or job it's for, and the saves it would add, by their own names.
  const about = useLiveQuery(async () => {
    if (s.kind === 'idea_draft') { const i = await db.ideas.get(s.idea); return { name: i?.title, notes: !!i?.brief.trim(), saves: (await db.saves.bulkGet(s.saves)).flatMap((v) => v ? [v.title || v.note || 'Saved link'] : []) } }
    return { name: s.kind === 'tasks' && s.job !== undefined ? (await db.jobs.get(s.job))?.title : undefined, notes: false, saves: [] }
  }, [s])
  const draft = s.kind === 'idea_draft', routine = s.kind === 'routine'
  const replaces = useLiveQuery(async () => routine && s.state === 'open' ? (await currentRoutine())?.title : undefined, [routine, s.state])
  const yes = async () => {
    setBusy(true)
    try {
      const undo = await approve(s)
      await setSuggestion(chat, m, k, 'done')
      vibrate([30, 40, 30])
      toast(s.kind === 'tasks' ? (s.tasks.length === 1 ? 'Task added' : `${s.tasks.length} ${s.job !== undefined ? 'steps' : 'tasks'} added`) : draft ? 'Added to the board' : routine ? 'Saved in You, under Training' : 'Order changed', async () => { await undo(); await setSuggestion(chat, m, k, 'open') })
    } catch { toast('That didn’t save, and nothing was changed. Try again.') } finally { setBusy(false) }
  }
  // A kind this version doesn't know, from a newer RANGE on the other device.
  if (!(s.kind in YES)) return <div className="ai-card"><h3>{(s as Suggestion).title}</h3><p className="small">Update RANGE on this device to see this one.</p></div>
  return (
    <div className="ai-card">
      <h3>{draft && about?.name ? `Draft for ${about.name}` : s.title}</h3>
      {s.kind === 'tasks' && about?.name && <p className="small">Steps for {about.name}</p>}
      {draft && s.brief && <p className="ai-brief">{s.brief}</p>}
      {!!rows?.length && <ul>{rows.map(([a, b], i) => <li key={i} className={s.kind === 'tasks' ? '' : draft || routine ? 'size' : 'nth'}><span>{a}</span><span>{b}</span></li>)}</ul>}
      {!!about?.saves.length && <div><h4>From your library, for the moodboard</h4><ul>{about.saves.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
      {routine && s.state === 'open' && <p className="small">Built only from your saves. You pick the days.{replaces && ` It takes over from “${replaces}”, which stays under Earlier routines.`}</p>}
      {draft && s.state === 'open' && about?.notes && <p className="small">The brief you have now stays underneath.</p>}
      {s.state === 'open'
        ? <div className="row" style={{ gap: 8 }}><button className="btn primary cut stamp" disabled={busy} onClick={yes}>{s.kind === 'tasks' && s.tasks.length === 1 ? 'Add it' : YES[s.kind]}</button>{draft ? <button className="btn" disabled={busy} onClick={onChange}>Change it</button> : <button className="btn" disabled={busy} onClick={() => { void setSuggestion(chat, m, k, 'no'); if (routine) void answerOffer('no', 'routine') }}>Not now</button>}</div>
        : draft && s.state === 'done' && here !== s.idea ? <a className="textbtn" style={{ alignSelf: 'flex-start' }} href={`#/ideas/${s.idea}`} onClick={onGo}>Open the board</a>
        : routine && s.state === 'done' ? <a className="textbtn" style={{ alignSelf: 'flex-start' }} href="#/you/training" onClick={onGo}>Pick the days</a>
        : <span className="small">{s.state === 'done' ? (draft ? 'On the board' : 'Done') : draft ? 'Replaced by a newer draft' : 'Left as it was'}</span>}
    </div>
  )
}

function Chats({ now, onPick }: { now?: number; onPick: (id: number | null) => void }) {
  const chats = useLiveQuery(() => db.chats.orderBy('updatedAt').reverse().toArray(), [])
  const clear = async () => {
    const all = await db.chats.toArray()
    await db.chats.clear()
    onPick(null)
    toast('Chats cleared', () => db.chats.bulkPut(all))
  }
  if (!chats) return <div className="ai-body" />
  return (
    <div className="ai-body" style={{ gap: 0 }}>
      {!chats.length && <p className="ai-text">No chats yet.</p>}
      {chats.map((c) => (
        <div key={c.id} className="row" style={{ gap: 0, borderBottom: '1px solid var(--line)' }}>
          <button className="item" style={{ minWidth: 0 }} aria-current={c.id === now || undefined} onClick={() => onPick(c.id!)}>
            <span className="t"><span className="ai-clip">{c.messages[0]?.text}</span><span className="small" style={{ display: 'block' }}>{new Date(c.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span>
          </button>
          <button className="iconbtn" aria-label={`Delete the chat “${c.messages[0]?.text.slice(0, 60)}”`} onClick={async () => { await db.chats.delete(c.id!); if (c.id === now) onPick(null); toast('Chat deleted', () => db.chats.put(c)) }}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      {chats.length > 1 && <button className="textbtn" style={{ alignSelf: 'flex-start', marginTop: 12 }} onClick={clear}>Clear all chats</button>}
    </div>
  )
}
