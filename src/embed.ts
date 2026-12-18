/* Turns a pasted link into something a moodboard can show: an embedded post, a video or an image. */

export type Platform = 'instagram' | 'pinterest' | 'youtube' | 'tiktok' | 'vimeo' | 'image' | 'link'
export interface Embed {
  platform: Platform
  url: string
  /** iframe address, when the platform offers an embed. */
  src?: string
  /** iframe height in px for a column about 320px wide. */
  height?: number
  /** A still to show on small cards (YouTube and direct images only). */
  thumb?: string
  /** Needs resolving first (a pin.it short link). */
  short?: boolean
  label: string
}

export const LABEL: Record<Platform, string> = { instagram: 'IG', pinterest: 'PIN', youtube: 'YT', tiktok: 'TT', vimeo: 'VIMEO', image: 'IMG', link: 'LINK' }

const host = (u: URL) => u.hostname.replace(/^www\.|^m\./, '')

export function parseEmbed(raw: string): Embed | null {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  if (!/^https?:$/.test(u.protocol)) return null
  const h = host(u)
  const url = u.toString()

  // Instagram post, reel or IGTV: /p/CODE, /reel/CODE, /username/p/CODE
  if (h === 'instagram.com' || h.endsWith('.instagram.com')) {
    const m = u.pathname.match(/\/(p|reels?|tv)\/([\w-]+)/)
    if (m) {
      const kind = m[1] === 'reels' ? 'reel' : m[1]
      return { platform: 'instagram', url: `https://www.instagram.com/${kind}/${m[2]}/`, src: `https://www.instagram.com/${kind}/${m[2]}/embed/`, height: kind === 'p' ? 520 : 640, label: kind === 'p' ? 'Instagram post' : 'Instagram reel' }
    }
    return { platform: 'instagram', url, label: 'Instagram' }
  }
  // Pinterest pin: /pin/123 or /pin/some-title--123. Boards can't be embedded without Pinterest's script.
  if (/^([a-z]{2}\.)?pinterest\.[a-z.]+$/.test(h)) {
    const m = u.pathname.match(/\/pin\/(?:[^/]*--)?(\d+)/)
    if (m) return { platform: 'pinterest', url: `https://www.pinterest.com/pin/${m[1]}/`, src: `https://assets.pinterest.com/ext/embed.html?id=${m[1]}`, height: 520, label: 'Pinterest pin' }
    return { platform: 'pinterest', url, label: 'Pinterest board' }
  }
  if (h === 'pin.it') return { platform: 'pinterest', url, short: true, label: 'Pinterest pin' }
  // YouTube: watch?v=, youtu.be/ID, /shorts/ID, /embed/ID
  if (h === 'youtube.com' || h === 'youtu.be' || h === 'music.youtube.com') {
    const id = h === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{6,})/)?.[1]
    if (id && /^[\w-]{6,}$/.test(id)) {
      const short = u.pathname.startsWith('/shorts/')
      return { platform: 'youtube', url, src: `https://www.youtube-nocookie.com/embed/${id}`, height: short ? 560 : 190, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, label: short ? 'YouTube short' : 'YouTube' }
    }
    return { platform: 'youtube', url, label: 'YouTube' }
  }
  if (h === 'tiktok.com' || h.endsWith('.tiktok.com')) {
    const id = u.pathname.match(/\/video\/(\d+)/)?.[1]
    if (id) return { platform: 'tiktok', url, src: `https://www.tiktok.com/embed/v2/${id}`, height: 740, label: 'TikTok' }
    return { platform: 'tiktok', url, label: 'TikTok' }
  }
  if (h === 'vimeo.com') {
    const id = u.pathname.match(/^\/(\d+)/)?.[1]
    if (id) return { platform: 'vimeo', url, src: `https://player.vimeo.com/video/${id}`, height: 190, label: 'Vimeo' }
  }
  if (/\.(jpe?g|png|webp|gif|avif)$/i.test(u.pathname) || h === 'i.pinimg.com') return { platform: 'image', url, thumb: url, label: 'Image' }
  return { platform: 'link', url, label: h }
}

/** Every link in a block of text. */
export const findLinks = (text: string) => [...new Set(text.match(/https?:\/\/[^\s<>"')]+/g) ?? [])]

/** pin.it short links only say where they go when followed, so a tiny helper on the server follows them. */
export async function resolveShort(url: string): Promise<string | null> {
  try {
    const r = await fetch(`/api/pin?url=${encodeURIComponent(url)}`)
    if (!r.ok) return null
    return ((await r.json()) as { url?: string }).url ?? null
  } catch { return null }
}
