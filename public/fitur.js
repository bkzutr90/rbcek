// Kartu "Info" di atas penghitung kunjungan: hanya 1 info terbaru dari Discord
;(async () => {
  try {
    const footer = document.querySelector('main footer')
    if (!footer) return
    const { items } = await (await fetch('/api/info')).json()
    const i = items?.[0]
    if (!i) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    document.head.append(make('style', { textContent: `
.infox{position:relative;box-sizing:border-box;width:min(560px,100%);margin:46px auto 26px;padding:38px 28px 24px;text-align:center;color:#fff;border:2px solid #8b6cff;border-radius:28px;background:radial-gradient(circle at 50% 0,#5a3df066,transparent 60%),linear-gradient(160deg,#241a6b,#0d1245 55%,#1b1666);box-shadow:0 0 32px #7b5cff66,inset 0 0 28px #7b5cff33}
.infox-pill{position:absolute;top:0;left:50%;translate:-50% -50%;display:flex;align-items:center;gap:8px;padding:6px 26px;border:1.5px solid #8b6cff;border-radius:99px;background:#221a68;font-weight:700}
.infox i{display:grid;place-items:center;font:800 14px/1 Georgia,serif;width:20px;height:20px;border-radius:50%;background:#b9a6ff;color:#221a68}
.infox .infox-bubble{position:absolute;top:-24px;left:-12px;width:62px;height:56px;rotate:-12deg;border-radius:18px;font-size:36px;color:#fff;background:linear-gradient(145deg,#a78bfa,#4f35d8);box-shadow:0 8px 24px #6d4aff99}
.infox-bubble::after{content:"";position:absolute;bottom:-8px;left:14px;border:9px solid transparent;border-top-color:#5b41de;border-bottom:0}
.infox h2{margin:0 0 10px;font-size:clamp(1.4rem,5vw,2rem);line-height:1.2}
.infox h2 span{color:#a78bfa}
.infox p{margin:0 0 18px;color:#d5d8f5;line-height:1.5;white-space:pre-line}
.infox-note{display:flex;align-items:center;gap:16px;margin:0 0 18px;padding:14px 20px;text-align:left;border:1px solid #8b6cff66;border-radius:18px;background:#ffffff0f}
.infox-note>em{font-style:normal;font-size:2rem}
.infox-note b{display:block}
.infox-note small{display:block;color:#c3c7ee;font-size:.9rem;white-space:pre-line}
.infox a{display:flex;align-items:center;justify-content:center;gap:14px;max-width:360px;margin:auto;padding:13px 18px;border:1.5px solid #b9a6ff;border-radius:99px;background:linear-gradient(90deg,#5b3df5,#7c5cff);box-shadow:0 0 20px #7b5cff88;color:#fff;font-weight:700;text-decoration:none}
.infox a img{box-sizing:content-box;flex:none;width:30px;height:30px;object-fit:contain;filter:brightness(0) invert(1);padding-right:14px;border-right:1px solid #fff8}
.infox a:hover{filter:brightness(1.15)}` }))
    const judul = (i.title.replace(/^fitur baru\s*:?\s*/i, '') || i.title).split(' ')
    const akhir = judul.length > 1 ? judul.pop() : ''
    // Paragraf pertama = penjelasan. Sisanya masuk kotak mahkota.
    const [isi, ...lain] = i.text.split(/\n\s*\n/)
    const [tebal, ...kecil] = lain.join('\n').split('\n')
    const box = make('section', { className: 'infox', ariaLabel: 'Info' },
      make('i', { className: 'infox-bubble', textContent: 'i', ariaHidden: 'true' }),
      make('div', { className: 'infox-pill' }, make('i', { textContent: 'i', ariaHidden: 'true' }), 'Info'),
      make('h2', {}, judul.join(' ') + ' ', make('span', { textContent: akhir })),
      ...(isi ? [make('p', { textContent: isi })] : []),
      ...(tebal ? [make('div', { className: 'infox-note' }, make('em', { textContent: '👑', ariaHidden: 'true' }),
        make('div', {}, make('b', { textContent: tebal }), make('small', { textContent: kecil.join('\n') })))] : []),
      make('a', { href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener' },
        make('img', { src: '/discord.svg', alt: '' }), 'Lihat semua di Discord →'))
    ;(document.querySelector('main .visitors') || footer).before(box)
  } catch {} // gagal: halaman tetap normal
})()
