const $ = (s) => document.querySelector(s)
const form = $('#form'), input = $('#username'), status = $('#status'), result = $('#result')

// textContent dipakai di semua data dari Roblox agar aman dari XSS
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter(Boolean))
  return node
}
const num = (n) => (n == null ? '–' : n.toLocaleString('id-ID'))

function render(u) {
  const created = new Date(u.created)
  const years = Math.floor((Date.now() - created) / 31557600000)
  const days = Math.floor((Date.now() - created) / 86400000)
  const row = (k, v) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))

  result.replaceChildren(
    el('div', { className: 'stage' },
      u.avatar && el('img', { src: u.avatar, alt: `Avatar ${u.name}` })),
    el('div', { className: 'info' },
      el('h2', { textContent: u.displayName + (u.verified ? ' ✓' : '') }),
      el('p', { className: 'muted', textContent: '@' + u.name }),
      u.banned && el('p', { className: 'banned', textContent: 'Akun ini diblokir' }),
      el('dl', { className: 'stats' },
        row('Teman', num(u.friends)), row('Pengikut', num(u.followers)), row('Mengikuti', num(u.following))),
      el('dl', { className: 'facts' },
        row('User ID', u.id),
        row('Dibuat', created.toLocaleDateString('id-ID', { dateStyle: 'long' })),
        row('Umur akun', years ? `${years} tahun` : `${days} hari`),
        u.history?.length && row('Nama lama', u.history.join(', '))),
      u.description && el('p', { className: 'bio', textContent: u.description }),
      el('a', { href: `https://www.roblox.com/users/${u.id}/profile`, target: '_blank', rel: 'noopener', textContent: 'Buka di Roblox' })),
    el('div', { className: 'groups' },
      el('h3', { textContent: u.groups ? `Grup (${u.groups.length})` : 'Grup tidak dapat dimuat' }),
      el('ul', {}, ...(u.groups ?? []).map((g) =>
        el('li', {},
          el('a', { href: `https://www.roblox.com/communities/${g.id}`, target: '_blank', rel: 'noopener', textContent: g.name }),
          el('span', { className: 'muted', textContent: g.role }))))),
  )
}

async function search(name) {
  const button = form.querySelector('button')
  button.disabled = true
  status.textContent = 'Mencari akun…'
  result.replaceChildren()
  try {
    const r = await fetch('/api/user?username=' + encodeURIComponent(name))
    const data = await r.json()
    if (!r.ok) throw new Error(data.error)
    render(data)
    status.textContent = ''
    history.replaceState(null, '', '?u=' + encodeURIComponent(data.name))
  } catch (e) {
    status.textContent = e instanceof TypeError || e instanceof SyntaxError
      ? 'Gagal terhubung ke server. Coba lagi.' : e.message
  } finally {
    button.disabled = false
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault()
  search(input.value.trim())
})
const initial = new URLSearchParams(location.search).get('u')
if (initial) search((input.value = initial))
