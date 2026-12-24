/* Reminders that arrive while RANGE is closed. Loaded into the service worker by vite.config.ts. */
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { /* show the plain reminder below */ }
  e.waitUntil(self.registration.showNotification(d.title || 'RANGE', {
    body: d.body || '', tag: d.tag || 'range', data: { url: d.url || '/' },
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    const c = open.find((w) => new URL(w.url).origin === self.location.origin)
    if (!c) return self.clients.openWindow(url)
    await c.focus()
    // An open RANGE only changes its #/ address, so nothing you were typing elsewhere is lost to a reload.
    c.postMessage({ type: 'range:open', url })
  }))
})
