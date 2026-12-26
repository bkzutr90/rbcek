// Tampilkan testimoni yang sudah disetujui di halaman depan
;(async () => {
  try {
    const after = document.querySelector('.announce')
    if (!after) return
    const t = await (await fetch('/api/token')).json()
    const { items } = await (await fetch('/api/auth?action=testimonials', { headers: { 'x-token': t.token } })).json()
    if (!items?.length) return
    const make = (tag, props = {}, ...c) => { const n = Object.assign(document.createElement(tag), props); n.append(...c); return n }
    after.after(make('section', { className: 'announce' }, make('h2', { textContent: '💬 Testimoni' }),
      ...items.map((i) => make('p', {}, make('b', { textContent: `${i.name} ${'★'.repeat(i.rating)}` }), make('br'), make('span', { textContent: i.text })))))
  } catch {}
})()
