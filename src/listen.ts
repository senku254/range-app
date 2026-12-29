/*
  Getting the words (and the picture) out of a tutorial so RANGE can learn from it.

  Two routes:
  - A video file, uploaded or shared from the phone (a screen recording): the sound is pulled out in
    the browser (16 kHz mono, plenty for speech) and up to two dozen stills are taken from across the
    clip. Gemini writes down the sound and Claude looks at the stills.
  - Listen while it plays: an embedded post plays inside another site's frame, and browsers never
    let a page read another site's sound or picture directly. So RANGE records it instead: on the
    laptop by sharing this tab (Chrome asks first), which gives the sound and stills of the video;
    on the phone through the microphone while the video plays out loud, which gives the sound only.
*/

/** One picture from a video: when it was, and the JPEG as base64. */
export interface Still { at: string; data: string }
export const MAX_STILLS = 24
const clockAt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** Big enough to read a menu in, small enough to send two dozen. */
const stillSize = (w: number, h: number) => { const k = Math.min(1, (w > h ? 768 : 480) / w); return [Math.round(w * k), Math.round(h * k)] as const }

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
 * full rate. A recording made without the phone's own sound has a track with nothing on it, which
 * counts as silent.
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
  const out = await off.startRendering(), samples = out.getChannelData(0)
  if (!samples.some((x) => Math.abs(x) > 0.004)) return { ok: false, why: 'silent' }
  return { ok: true, wav: toWav(samples, out.sampleRate), seconds: buf.duration, truncated: buf.duration > MAX_AUDIO_SEC }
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

/** Stills from across a video, one every two and a half seconds or so: 8 at least, 24 at most. Also returns an early one as a thumbnail. */
export async function grabFrames(file: Blob): Promise<{ frames: Still[]; poster?: string }> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
  try {
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('NO_VIDEO')); setTimeout(() => bad(new Error('NO_VIDEO')), 15000) })
    const d = v.duration
    if (!isFinite(d) || !v.videoWidth) return { frames: [] }
    const [w, h] = stillSize(v.videoWidth, v.videoHeight), count = Math.max(8, Math.min(MAX_STILLS, Math.round(d / 2.5)))
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d')!
    const frames: Still[] = []
    for (let i = 0; i < count; i++) {
      const at = Math.min(d - 0.05, (d * (i + 0.5)) / count)
      v.currentTime = at
      await new Promise<void>((ok) => { const t = setTimeout(ok, 3000); v.onseeked = () => { clearTimeout(t); ok() } })
      g.drawImage(v, 0, 0, w, h)
      frames.push({ at: clockAt(at), data: c.toDataURL('image/jpeg', 0.7).split(',')[1] })
    }
    return { frames, poster: `data:image/jpeg;base64,${frames[1].data}` }
  } catch { return { frames: [] } } finally { URL.revokeObjectURL(url) }
}

/** Can this device share a tab's sound? (Desktop Chrome and Edge, not phones.) */
export const canShareTabAudio = () => !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)

/** `watching` = it's taking stills too. */
export interface Recording { stop: () => Promise<{ sound: Blob; stills: Still[] }>; cancel: () => void; source: 'tab' | 'mic'; watching: boolean }

/** Cutting a shared tab down to one part of it. Chrome and Edge on a computer have it; the types don't yet. */
type CropTargets = { fromElement: (el: Element) => Promise<unknown> }

/**
 * Takes a still of the video every couple of seconds while the tab is shared, skipping ones that
 * look the same as the last. When there are too many it drops every other one and slows down, so a
 * long video is covered from end to end.
 */
async function watch(track: MediaStreamTrack, el?: Element | null) {
  const Crop = (globalThis as { CropTarget?: CropTargets }).CropTarget
  // Only the video, not the rest of the screen. Without this the whole tab is in the picture, which still works.
  if (el && Crop) try { await (track as MediaStreamTrack & { cropTo: (t: unknown) => Promise<void> }).cropTo(await Crop.fromElement(el)) } catch { /* another tab was shared */ }
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([track])
  // Not waited for: with nothing on screen yet there's no first frame, and the sound shouldn't wait for one.
  void v.play().catch(() => {})
  const c = document.createElement('canvas'), tiny = document.createElement('canvas')
  tiny.width = tiny.height = 16
  const t0 = Date.now()
  let stills: (Still & { n: number })[] = [], last: Uint8ClampedArray | null = null, every = 1, n = 0
  const take = () => {
    if (!v.videoWidth || n++ % every) return
    const g = tiny.getContext('2d', { willReadFrequently: true })!
    g.drawImage(v, 0, 0, 16, 16)
    const now = g.getImageData(0, 0, 16, 16).data
    if (last && now.reduce((a, x, i) => a + Math.abs(x - last![i]), 0) / now.length < 1.5) return
    last = now;
    [c.width, c.height] = stillSize(v.videoWidth, v.videoHeight)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    stills.push({ n, at: clockAt((Date.now() - t0) / 1000), data: c.toDataURL('image/jpeg', 0.7).split(',')[1] })
    if (stills.length > MAX_STILLS) { stills = stills.filter((_, i) => i % 2 === 0); every *= 2 }
  }
  const timer = setInterval(take, 2000)
  return () => { clearInterval(timer); track.stop(); v.srcObject = null; return stills.map(({ at, data }) => ({ at, data })) }
}

/**
 * Records what's playing. Laptop: this tab's own sound and stills of the video in `el` (Chrome asks
 * you to share the tab with "Also share tab audio" on). Phone, or if you decline: the microphone,
 * with echo cancelling off so it keeps the video's sound instead of filtering it out. `onEnd` runs
 * if the sharing is stopped from the browser's own bar.
 */
export async function startRecording(preferTab: boolean, el?: () => Element | null, onEnd?: () => void): Promise<Recording> {
  let stream: MediaStream | null = null
  let source: Recording['source'] = 'mic'
  let look: Awaited<ReturnType<typeof watch>> | null = null
  if (preferTab && canShareTabAudio()) {
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 10 }, audio: { suppressLocalAudioPlayback: false } as MediaTrackConstraints,
        preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include',
      } as DisplayMediaStreamOptions)
      const audio = display.getAudioTracks(), picture = display.getVideoTracks()[0]
      if (audio.length) { stream = new MediaStream(audio); source = 'tab' }
      if (picture) { picture.addEventListener('ended', () => onEnd?.()); look = await watch(picture, el?.()) }
    } catch { /* declined: use the microphone */ }
  }
  try { stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }) }
  catch (e) { look?.(); throw e }
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
  rec.start(1000)
  let stills: Still[] = []
  const end = () => { stream!.getTracks().forEach((t) => t.stop()); if (look) { stills = look(); look = null } }
  // Stopping twice (a tap landing with the five-minute cut-off) gets the same recording back.
  let stopped: ReturnType<Recording['stop']> | null = null
  return {
    source, watching: !!look,
    cancel: () => { if (rec.state !== 'inactive') try { rec.stop() } catch { /* already stopped */ } end() },
    stop: () => stopped ??= new Promise((ok) => {
      const finish = () => { end(); ok({ sound: new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), stills }) }
      if (rec.state === 'inactive') return finish()
      rec.onstop = finish
      try { rec.stop() } catch { finish() }
    }),
  }
}
