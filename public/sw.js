// Tanpa cache data: hanya pesan saat offline
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return
  e.respondWith(fetch(e.request).catch(() => new Response('<meta charset="utf-8"><h1>Kamu sedang offline</h1><p>Sambungkan internet lalu muat ulang.</p>', { headers: { 'Content-Type': 'text/html' } })))
})
