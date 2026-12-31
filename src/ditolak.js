// Halaman saat Discord lain mencoba membuat akun di perangkat yang sudah punya akun.
// Datanya dititipkan server lewat cookie sebentar (10 menit), bukan lewat URL.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter(Boolean))
  return node
}

function read() {
  try { return JSON.parse(decodeURIComponent(/(?:^|;\s*)altinfo=([^;]+)/.exec(document.cookie)[1])) } catch { return null }
}

const d = read()
if (!d?.akun) location.replace('/akun')
else {
  const field = (label, value) => el('div', {}, el('dt', { textContent: label }), el('dd', {}, value))
  document.getElementById('app').append(
    el('section', { className: 'box kartu' },
      el('h1', { textContent: '🚫 Percobaan akun alt ditolak' }),
      el('dl', {},
        field('Discord yang dipakai', `@${d.dc} (${d.id})`),
        field('Akun di perangkat ini', el('strong', { textContent: d.akun }))),
      el('p', { className: 'muted fine', textContent: new Date(d.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) })),
    el('p', {}, 'Satu orang hanya boleh punya satu akun. Masuk lagi ke akun ', el('b', { textContent: d.akun }), ' pakai username dan password, atau pakai Discord yang dulu.'),
    el('p', { className: 'muted fine', textContent: 'Mau login lewat Discord lama? Ganti dulu akun di aplikasi atau browser Discord.' }),
    el('div', { className: 'aksi' },
      el('a', { className: 'ghost help-btn', href: '/akun', textContent: 'Login ke akun lama' }),
      el('a', { className: 'ghost help-btn', href: '/support', textContent: 'Ini bukan akun saya' })))
}
