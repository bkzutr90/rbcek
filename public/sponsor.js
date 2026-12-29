// Slot sponsor. Isi daftar SPONSORS lalu deploy ulang.
// image: taruh file di folder public/ (mis. '/sponsor-toko.webp'), rasio 4:1 (mis. 1200x300).
// until: tanggal terakhir tayang (YYYY-MM-DD); lewat tanggal itu banner hilang sendiri.
;(() => {
  const SPONSORS = [
    // { name: 'Server Contoh', url: 'https://discord.gg/xxxx', image: '/sponsor-contoh.webp', until: '2027-01-31' },
  ]
  const CONTACT = 'https://discord.gg/NE3Pnd8Qed' // tempat calon sponsor menghubungi kamu

  const side = document.querySelector('.home-side')
  if (!side) return
  const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
  const link = (url, props, ...c) => make('a', { href: url, target: '_blank', rel: 'sponsored noopener', ...props }, ...c)

  const active = SPONSORS.filter((s) => !s.until || Date.now() <= Date.parse(s.until + 'T23:59:59+07:00'))
  // Bila sponsor lebih dari satu, tampil bergantian secara acak tiap halaman dibuka
  const s = active[Math.floor(Math.random() * active.length)]
  const banner = s
    ? link(s.url, { className: 'sponsor' }, make('img', { src: s.image, alt: s.name, width: 1200, height: 300 }), make('small', { textContent: 'Sponsor' }))
    : link(CONTACT, { className: 'sponsor sponsor-empty' },
        make('em', { textContent: 'Slot iklan tersedia' }),
        make('b', { textContent: 'Pasang iklan untuk brand-mu disini.' }),
        make('span', { textContent: 'Bannermu tampil di halaman utama, tempat orang datang untuk cek akun.' }),
        make('i', { textContent: 'Hubungi kami →' }))
  side.append(banner) // kolom kanan, di bawah jasa
})()
