// Kotak "Fitur Baru" di beranda. Tidak muncul bila belum ada data.
;(async () => {
  try {
    const side = document.querySelector('.home-side')
    if (!side) return
    const { items } = await (await fetch('/api/info')).json()
    if (!items?.length) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    const box = make('section', { className: 'announce' },
      make('h2', { textContent: '✨ Fitur Baru' }),
      make('ol', {}, ...items.map((i) => make('li', {}, make('div', {},
        make('strong', { textContent: i.title.replace(/^fitur baru\s*:?\s*/i, '') || i.title }),
        make('span', { textContent: i.text }))))))
    side.insertBefore(box, side.querySelector('.jasa-promo'))
  } catch {} // gagal: halaman tetap normal
})()
