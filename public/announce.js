// Ganti pengumuman bawaan dengan yang disimpan dari admin
;(async () => {
  try {
    const list = document.querySelector('.announce ol')
    if (!list) return
    const t = await (await fetch('/api/token')).json()
    const { items } = await (await fetch('/api/auth?action=announce', { headers: { 'x-token': t.token } })).json()
    if (!items) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    // Ajakan testimoni tetap di urutan ke-3 walau pengumuman diganti dari admin
    const fixed = list.querySelector('.fixed-news')
    list.replaceChildren(...items.map((i) => make('li', {},
      make('div', {}, make('strong', { textContent: i.title }), make('span', { textContent: i.text })),
      ...(/discord/i.test(i.title + i.text) ? [make('a', { href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener', textContent: 'Join Discord' })] : []))))
    if (fixed) list.insertBefore(fixed, list.children[2] ?? null)
  } catch {} // gagal: teks bawaan tetap tampil
})()

// Di layar lebar kotak pengumuman menggulir sendiri naik-turun; berhenti saat disentuh atau disorot
;(() => {
  const box = document.querySelector('.home-side .announce')
  if (!box) return
  let pos = 0, dir = 1, last = 0, wait = 600, hold = false, touched = -1e9
  // Kursor yang diam di atas kotak tidak menghentikan gulir, kecuali sedang di atas tombol
  box.addEventListener('pointerover', (e) => (hold = !!e.target.closest('a')))
  box.addEventListener('pointerleave', () => (hold = false))
  box.addEventListener('focusin', () => (hold = true))
  box.addEventListener('focusout', () => (hold = false))
  for (const e of ['wheel', 'touchstart', 'touchmove', 'pointerdown']) box.addEventListener(e, () => (touched = performance.now()), { passive: true })
  const step = (t) => {
    const dt = Math.min(t - (last || t), 50)
    last = t
    const max = box.scrollHeight - box.clientHeight
    if (hold || t - touched < 3000) pos = box.scrollTop // lanjut dari posisi yang dipilih pengunjung
    else if (wait > 0) wait -= dt
    else if (max > 4) {
      pos = Math.min(max, Math.max(0, pos + (dir * dt * 18) / 1000)) // 18 px per detik
      box.scrollTop = pos
      if (pos >= max || pos <= 0) { dir = pos <= 0 ? 1 : -1; wait = 2500 }
    }
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
})()

// "Lihat Semua": tampilkan seluruh pengumuman dalam satu jendela
;(() => {
  const box = document.querySelector('.home .announce')
  if (!box) return
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'announce-all', textContent: 'Lihat Semua →' })
  btn.onclick = () => {
    const d = Object.assign(document.createElement('dialog'), { className: 'announce announce-dialog' })
    const close = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Tutup' })
    close.onclick = () => d.close()
    d.onclose = () => d.remove()
    const title = box.querySelector('h2').cloneNode(true)
    title.querySelector('button').remove()
    d.append(title, box.querySelector('ol').cloneNode(true), close)
    document.body.append(d)
    d.showModal()
  }
  box.querySelector('h2').append(btn)
})()
