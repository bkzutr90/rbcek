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
  // Satu baris identitas: lingkaran huruf depan, keterangan, nama, dan status
  const orang = (kelas, label, nama, info, status) => el('li', { className: kelas },
    el('span', { className: 'ava', textContent: nama.replace('@', '').slice(0, 1).toUpperCase(), ariaHidden: 'true' }),
    el('span', { className: 'siapa' },
      el('small', { textContent: label }),
      el('strong', { textContent: nama }),
      info && el('small', { textContent: info })),
    el('em', { textContent: status }))

  document.getElementById('app').append(
    el('section', { className: 'kartu' },
      el('div', { className: 'ikon', textContent: '✕', ariaHidden: 'true' }),
      el('h1', { textContent: 'Akun baru tidak bisa dibuat' }),
      el('p', { className: 'lead', textContent: 'Perangkat ini sudah punya akun, dan satu orang hanya boleh punya satu.' }),
      el('ul', {},
        orang('lama', 'Akun di perangkat ini', d.akun, '', 'Terdaftar'),
        orang('alt', 'Discord yang dicoba', `@${d.dc}`, `ID ${d.id}`, 'Ditolak')),
      el('a', { className: 'utama', href: '/akun', textContent: `Masuk ke ${d.akun}` }),
      el('p', { className: 'tip', textContent: 'Pakai username dan password. Kalau mau lewat Discord lama, ganti dulu akun di aplikasi Discord.' }),
      el('p', { className: 'bawah' },
        el('a', { href: '/support', textContent: 'Ini bukan akun saya' }),
        el('time', { textContent: new Date(d.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) }))))
}
