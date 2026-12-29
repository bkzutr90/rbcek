// Angka di menu Support bila ada balasan admin yang belum dibaca
;(async () => {
  try {
    const ids = JSON.parse(localStorage.getItem('tiket') || '[]'), seen = JSON.parse(localStorage.getItem('tiket-dibaca') || '{}')
    const link = document.querySelector('.tb-links a[href="/support"]')
    if (!ids.length || !link) return
    const t = await (await fetch('/api/token')).json()
    const r = await fetch('/api/auth?action=tickets', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-token': t.token }, body: JSON.stringify({ ids }) })
    const n = (await r.json()).items.filter((x) => x.msgs.some((m) => m.from === 'owner' && m.t > (seen[x.id] || 0))).length
    if (n) link.textContent = `Support (${n})`
  } catch {}
})()
