// Carousel testimoni yang sudah disetujui, bergulir otomatis
;(async () => {
  try {
    const after = document.querySelector('.announce')
    if (!after) return
    const t = await (await fetch('/api/token')).json()
    const { items } = await (await fetch('/api/auth?action=testimonials', { headers: { 'x-token': t.token } })).json()
    if (!items?.length) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    const track = make('div', { className: 'testi-track', tabIndex: 0 }, ...items.map((i) => make('article', { className: 'testi-card' },
      i.head ? make('img', { src: i.head, alt: '', width: 64, height: 64, loading: 'lazy' }) : make('i', { textContent: '👤' }),
      make('div', { className: 'testi-who' }, make('b', { textContent: i.name }),
        make('span', { textContent: '★'.repeat(i.rating) + '☆'.repeat(5 - i.rating), ariaLabel: `${i.rating} dari 5 bintang`, role: 'img' })),
      make('p', { textContent: i.text }))))
    const dots = make('div', { className: 'testi-dots' })
    const section = make('section', { className: 'testi', ariaLabel: 'Testimoni' }, make('h2', { textContent: '💬 Testimoni' }), track, dots)
    after.after(section)

    const cards = [...track.children]
    const step = () => cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : track.clientWidth
    const last = () => Math.max(0, Math.round((track.scrollWidth - track.clientWidth) / step()))
    const current = () => Math.round(track.scrollLeft / step())
    const go = (n) => track.scrollTo({ left: n * step(), behavior: 'smooth' })
    const mark = () => [...dots.children].forEach((d, n) => d.classList.toggle('on', n === current()))
    // Titik hanya sebanyak posisi geser yang ada (tergantung lebar layar)
    const build = () => {
      const n = last() + 1
      dots.replaceChildren(...(n > 1 ? Array.from({ length: n }, (_, i) => make('button', { type: 'button', ariaLabel: `Testimoni ${i + 1}`, onclick: () => go(i) })) : []))
      mark()
    }
    build()
    track.addEventListener('scroll', mark, { passive: true })
    addEventListener('resize', build)

    // Berhenti sebentar saat kursor di atasnya, sedang disentuh, atau difokus keyboard
    let paused = false
    for (const e of ['pointerenter', 'touchstart', 'focusin']) section.addEventListener(e, () => { paused = true }, { passive: true })
    for (const e of ['pointerleave', 'touchend', 'focusout']) section.addEventListener(e, () => { paused = false }, { passive: true })
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      setInterval(() => { if (!paused && !document.hidden && last() > 0) go(current() >= last() ? 0 : current() + 1) }, 3500)
  } catch {} // gagal: halaman tetap normal tanpa testimoni
})()
