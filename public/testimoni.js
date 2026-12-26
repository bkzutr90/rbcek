// Carousel testimoni yang sudah disetujui, bergulir otomatis
;(async () => {
  try {
    const after = document.querySelector('.teaser')
    if (!after) return
    const cta = Object.assign(document.createElement('a'), { className: 'testi-cta', href: '/akun#bonus' })
    cta.innerHTML = '<b>🎁 Mau Premium gratis 3 hari?</b><span>Tulis testimonimu. Kalau disetujui, Premium langsung aktif →</span>'
    after.after(cta)
    const t = await (await fetch('/api/token')).json()
    const { items } = await (await fetch('/api/auth?action=testimonials', { headers: { 'x-token': t.token } })).json()
    if (!items?.length) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    const n = items.length
    const card = (i, idx) => {
      const c = make('article', { className: 'testi-card' },
        make('header', {},
          i.head ? make('img', { src: i.head, alt: '', width: 56, height: 56 }) : make('i', { textContent: '👤' }),
          make('b', { textContent: i.name }),
          make('span', { textContent: '★'.repeat(i.rating) + '☆'.repeat(5 - i.rating), ariaLabel: `${i.rating} dari 5 bintang`, role: 'img' })),
        make('p', { textContent: i.text }))
      c.dataset.i = idx
      return c
    }
    // Daftar digandakan supaya bisa berputar terus tanpa ujung
    const copies = n > 1 ? Math.ceil((2 * n + 5) / n) : 1
    const track = make('div', { className: 'testi-track' }, ...Array.from({ length: copies * n }, (_, k) => card(items[k % n], k % n)))
    const view = make('div', { className: 'testi-view', tabIndex: 0 }, track)
    const dots = make('div', { className: 'testi-dots' })
    const section = make('section', { className: 'testi', ariaLabel: 'Testimoni' }, view, dots)
    cta.before(section) // carousel dulu, ajakan di bawahnya

    const MID = 2 // urutan kartu yang berada di tengah
    for (let k = 0; n > 1 && k < MID; k++) track.prepend(track.lastElementChild)
    const width = () => track.firstElementChild.offsetWidth
    const step = () => n > 1 ? track.children[1].offsetLeft - track.children[0].offsetLeft : width()
    const base = () => n > 1 ? view.clientWidth / 2 - step() * MID - width() / 2 : (view.clientWidth - width()) / 2
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const place = (x, animate) => {
      track.style.transition = animate && !still ? 'transform .6s ease' : 'none'
      track.style.transform = `translateX(${x}px)`
    }
    let active = 0, busy = false
    const mark = (center) => {
      ;[...track.children].forEach((c, k) => c.classList.toggle('mid', k === center))
      ;[...dots.children].forEach((d, k) => d.classList.toggle('on', k === active))
    }
    const move = (by) => {
      if (busy || !by || n < 2) return
      busy = true
      active = (active + by + n) % n
      if (by < 0) {
        for (let k = 0; k < -by; k++) track.prepend(track.lastElementChild)
        place(base() + by * step(), false)
        track.offsetWidth // paksa browser memakai posisi awal sebelum animasi
        mark(MID)
        place(base(), true)
      } else {
        mark(MID + by)
        place(base() - by * step(), true)
      }
      setTimeout(() => {
        for (let k = 0; k < by; k++) track.append(track.firstElementChild)
        place(base(), false)
        mark(n > 1 ? MID : 0)
        busy = false
      }, still ? 0 : 620)
    }
    if (n > 1) dots.append(...items.map((_, i) => make('button', { type: 'button', ariaLabel: `Testimoni ${i + 1}`, onclick: () => {
      let by = (i - active + n) % n
      if (by > n / 2) by -= n // ambil arah terdekat
      move(by)
    } })))
    place(base(), false)
    mark(n > 1 ? MID : 0)
    addEventListener('resize', () => place(base(), false))

    // Geser dengan jari atau mouse, dan tombol panah keyboard
    let startX = null
    view.addEventListener('pointerdown', (e) => { startX = e.clientX })
    addEventListener('pointerup', (e) => {
      if (startX === null) return
      const dx = e.clientX - startX
      startX = null
      if (Math.abs(dx) > 40) move(dx < 0 ? 1 : -1)
    })
    addEventListener('pointercancel', () => { startX = null })
    view.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1) })

    // Berhenti sebentar saat kursor di atasnya, sedang disentuh, atau difokus keyboard
    let paused = false
    for (const e of ['pointerenter', 'touchstart', 'focusin']) section.addEventListener(e, () => { paused = true }, { passive: true })
    for (const e of ['pointerleave', 'touchend', 'touchcancel', 'focusout']) section.addEventListener(e, () => { paused = false }, { passive: true })
    if (!still) setInterval(() => { if (!paused && !document.hidden) move(1) }, 3500)
  } catch {} // gagal: halaman tetap normal tanpa testimoni
})()
