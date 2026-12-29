/* What other apps share to RANGE. Loaded into the service worker by vite.config.ts.
   A link or text goes straight on to the start-up address. A video is kept here until RANGE has saved it, because
   a page can't be handed a file while it opens. src/shared.ts picks it up. */
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method === 'POST' && u.origin === self.location.origin && u.pathname === '/share') e.respondWith(keepShared(e.request))
})
async function keepShared(request) {
  const open = (q) => Response.redirect(`/?${new URLSearchParams(q)}`, 303)
  try {
    const form = await request.formData()
    const text = ['share_title', 'share_text', 'share_url'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v).join('\n')
    const files = form.getAll('media').filter((f) => typeof f !== 'string' && f.size)
    if (!files.length) return open({ share_text: text })
    const cache = await caches.open('range-shared'), key = String(Date.now())
    await Promise.all(files.map((f, i) => cache.put(`/shared/${key}/${i}`, new Response(f, { headers: { 'Content-Type': f.type || 'video/mp4' } }))))
    // Last, so a share that ran out of room halfway is never picked up.
    await cache.put(`/shared/${key}`, Response.json({ text, names: files.map((f) => f.name) }))
    return open({ shared: key })
  } catch { return open({ shared: 'lost' }) }
}
