// Kotak "Info" di atas penghitung kunjungan: hanya 1 info terbaru dari Discord
;(async () => {
  try {
    const footer = document.querySelector('main footer')
    if (!footer) return
    const { items } = await (await fetch('/api/info')).json()
    const i = items?.[0] // urutan pertama = paling baru
    if (!i) return
    const make = (tag, css, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.style.cssText = css; n.append(...c); return n }
    const box = make('section', 'width:min(560px,100%);margin:20px auto;padding:20px;box-sizing:border-box;text-align:center;background:#14204c;border:1px solid #8fa8ff55;border-radius:24px', { ariaLabel: 'Info' },
      make('h2', 'margin:0 0 10px;font-size:1.15rem', { textContent: 'Info' }),
      make('strong', 'display:block;margin-bottom:6px', { textContent: i.title.replace(/^fitur baru\s*:?\s*/i, '') || i.title }),
      make('p', 'margin:0 0 14px;white-space:pre-line;opacity:.8;font-size:.9rem;line-height:1.5', { textContent: i.text }),
      make('a', 'display:inline-block;padding:9px 18px;font-weight:700;font-size:.88rem;color:#fff;text-decoration:none;background:#5865f2;border-radius:10px', { href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener', textContent: 'Lihat semua di Discord →' }))
    // visitor.js bisa selesai lebih dulu atau belakangan; dua-duanya tetap di bawah kotak ini
    ;(document.querySelector('main .visitors') || footer).before(box)
  } catch {} // gagal: halaman tetap normal
})()
