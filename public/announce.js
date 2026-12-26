// Ganti pengumuman bawaan dengan yang disimpan dari admin
;(async () => {
  try {
    const list = document.querySelector('.announce ol')
    if (!list) return
    const t = await (await fetch('/api/token')).json()
    const { items } = await (await fetch('/api/auth?action=announce', { headers: { 'x-token': t.token } })).json()
    if (!items) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    // Ajakan testimoni tetap tampil paling atas walau pengumuman diganti dari admin
    list.replaceChildren(...list.querySelectorAll('.fixed-news'), ...items.map((i) => make('li', {},
      make('div', {}, make('strong', { textContent: i.title }), make('span', { textContent: i.text })),
      ...(/discord/i.test(i.title + i.text) ? [make('a', { href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener', textContent: 'Join Discord' })] : []))))
  } catch {} // gagal: teks bawaan tetap tampil
})()
