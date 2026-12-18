/*
  Getting the words (and the picture) out of a tutorial so RANGE can learn from it.

  Two routes:
  - Upload the video file: the sound is pulled out in the browser (16 kHz mono, plenty for speech)
    and a dozen stills are taken from across the clip. Both go to Gemini, which writes the
    transcript and what the video teaches, including things only shown on screen.
  - Listen while it plays: an embedded post plays inside another site's frame, and browsers never
    let a page read another site's sound directly. So RANGE records it instead: on the laptop by
    sharing this tab's audio (Chrome asks first), on the phone through the microphone while the
    video plays out loud.
*/

export const MAX_AUDIO_SEC = 300 // 5 min of 16 kHz WAV ≈ 9.6 MB, inside Gemini's inline limit
export const MAX_FILE_MB = 300
/** Longest file RANGE decodes on the device. Decoding holds the whole soundtrack in memory, so past this a phone can run out. */
export const MAX_DECODE_SEC = 15 * 60

export type Extracted =
  | { ok: true; wav: Blob; seconds: number; truncated: boolean }
  | { ok: false; why: 'silent' | 'long'; seconds?: number }

/**
 * Pulls the soundtrack out of a video or audio file as 16 kHz mono WAV, the first five minutes at
 * most. The length is checked first, from the file's header, so a long file is turned away before
 * it's read into memory; and the sound is decoded straight to 16 kHz, a third of the memory of
 * full rate.
 */
export async function extractAudio(file: Blob): Promise<Extracted> {
  const length = await probeDuration(file)
  if (length > MAX_DECODE_SEC) return { ok: false, why: 'long', seconds: length }
  let buf: AudioBuffer
  try { buf = await offline(0).decodeAudioData(await file.arrayBuffer()) } catch { return { ok: false, why: 'silent' } }
  const seconds = Math.min(buf.duration, MAX_AUDIO_SEC)
  const off = offline(seconds)
  const src = off.createBufferSource()
  src.buffer = buf
  src.connect(off.destination)
  src.start(0, 0, seconds)
  const out = await off.startRendering()
  return { ok: true, wav: toWav(out.getChannelData(0), out.sampleRate), seconds: buf.duration, truncated: buf.duration > MAX_AUDIO_SEC }
}

/** A mono offline context at 16 kHz, or the lowest rate this browser allows. Decoding in it resamples to that rate. */
function offline(seconds: number): OfflineAudioContext {
  for (const rate of [16000, 22050, 44100]) {
    try { return new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * rate)), rate) } catch { /* rate not allowed here */ }
  }
  throw new Error('NO_AUDIO')
}

/** A file's length in seconds from its header, without reading it all. NaN if the browser can't tell. */
export function probeDuration(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.preload = 'metadata'; v.muted = true
  return new Promise<number>((ok) => {
    const done = (d: number) => { clearTimeout(t); v.removeAttribute('src'); URL.revokeObjectURL(url); ok(d) }
    const t = setTimeout(() => done(NaN), 8000)
    v.onloadedmetadata = () => done(v.duration)
    v.onerror = () => done(NaN)
    v.src = url
  })
}

function toWav(samples: Float32Array, rate: number) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); data.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true)
  data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true)
  str(36, 'data'); data.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true)
  return new Blob([data], { type: 'audio/wav' })
}

/** Stills from across a video, as base64 JPEGs about 480 px wide. Also returns the first one as a thumbnail. */
export async function grabFrames(file: Blob, count = 12): Promise<{ frames: string[]; poster?: string; duration: number }> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
  try {
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('NO_VIDEO')); setTimeout(() => bad(new Error('NO_VIDEO')), 15000) })
    const d = v.duration
    if (!isFinite(d) || !v.videoWidth) return { frames: [], duration: 0 }
    const w = Math.min(480, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d')!
    const frames: string[] = []
    for (let i = 0; i < count; i++) {
      v.currentTime = Math.min(d - 0.05, (d * (i + 0.5)) / count)
      await new Promise<void>((ok) => { const t = setTimeout(ok, 3000); v.onseeked = () => { clearTimeout(t); ok() } })
      g.drawImage(v, 0, 0, w, h)
      frames.push(c.toDataURL('image/jpeg', 0.7).split(',')[1])
    }
    return { frames, poster: frames.length ? `data:image/jpeg;base64,${frames[Math.min(1, frames.length - 1)]}` : undefined, duration: d }
  } catch { return { frames: [], duration: 0 } } finally { URL.revokeObjectURL(url) }
}

/** Can this device share a tab's sound? (Desktop Chrome and Edge, not phones.) */
export const canShareTabAudio = () => !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)

export interface Recording { stop: () => Promise<Blob>; cancel: () => void; source: 'tab' | 'mic' }

/**
 * Records what's playing. Laptop: this tab's own sound (Chrome asks you to share the tab with
 * "Also share tab audio" on). Phone, or if you decline: the microphone, with echo cancelling off
 * so it keeps the video's sound instead of filtering it out.
 */
export async function startRecording(preferTab: boolean): Promise<Recording> {
  let stream: MediaStream | null = null
  let source: Recording['source'] = 'mic'
  if (preferTab && canShareTabAudio()) {
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: true, audio: { suppressLocalAudioPlayback: false } as MediaTrackConstraints,
        preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include',
      } as DisplayMediaStreamOptions)
      const audio = display.getAudioTracks()
      display.getVideoTracks().forEach((t) => t.stop())
      if (audio.length) { stream = new MediaStream(audio); source = 'tab' }
    } catch { /* declined: use the microphone */ }
  }
  if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  rec.start(1000)
  const end = () => stream!.getTracks().forEach((t) => t.stop())
  // Stopping twice (a tap landing with the five-minute cut-off) gets the same recording back.
  let stopped: Promise<Blob> | null = null
  return {
    source,
    cancel: () => { if (rec.state !== 'inactive') try { rec.stop() } catch { /* already stopped */ } end() },
    stop: () => stopped ??= new Promise<Blob>((ok) => {
      const finish = () => { end(); ok(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })) }
      if (rec.state === 'inactive') return finish()
      rec.onstop = finish
      try { rec.stop() } catch { finish() }
    }),
  }
}
