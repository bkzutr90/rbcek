const $ = (s) => document.querySelector(s)
const form = $('#form'), input = $('#username'), status = $('#status'), result = $('#result')

// textContent dipakai di semua data dari Roblox agar aman dari XSS
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter(Boolean))
  return node
}
// Token singkat dari server; dipakai ulang sampai hampir kedaluwarsa
let tok = { v: '', exp: 0 }
async function token() {
  if (Date.now() < tok.exp - 10000) return tok.v
  const r = await fetch('/api/token')
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  tok = { v: d.token, exp: d.exp }
  return tok.v
}
async function api(url, retry = true) {
  const r = await fetch(url, { headers: { 'x-token': await token() } })
  if (r.status === 401 && retry) { tok.exp = 0; return api(url, false) }
  return r
}
const num = (n) => (n == null ? '–' : n.toLocaleString('id-ID'))

// Umur akun berdasarkan selisih kalender: tahun, bulan, hari
function accountAge(from) {
  const now = new Date()
  let y = now.getFullYear() - from.getFullYear()
  let m = now.getMonth() - from.getMonth()
  let d = now.getDate() - from.getDate()
  if (d < 0) { m--; d += new Date(now.getFullYear(), now.getMonth(), 0).getDate() }
  if (m < 0) { y--; m += 12 }
  const total = Math.floor((now - from) / 86400000)
  const parts = [y && `${y} tahun`, m && `${m} bulan`, d && `${d} hari`].filter(Boolean)
  return `${parts.join(' ') || 'Baru dibuat'} (${num(total)} hari)`
}

// "id_id" -> "Indonesia" (nama negara dari kode locale)
function localeName(code) {
  try {
    const [lang, region] = code.split(/[_-]/)
    if (region) return new Intl.DisplayNames(['id'], { type: 'region' }).of(region.toUpperCase())
    return new Intl.DisplayNames(['id'], { type: 'language' }).of(lang)
  } catch { return null }
}

// Offline / Online / Online (sedang bermain [game -> link server]) / Online (di Studio)
function presenceText(u) {
  if (u.presence === 1) return 'Online'
  if (u.presence === 3) return 'Online (di Studio)'
  if (u.presence !== 2) return u.presence === 0 ? 'Offline (atau status disembunyikan)' : 'Tidak diketahui'
  const name = u.game?.name || 'game'
  const label = u.game?.url
    ? el('a', {
        href: u.game.url, target: '_blank', rel: 'noopener', textContent: name,
        title: u.game.server ? 'Gabung ke server ini' : 'Buka halaman game',
      })
    : name
  return el('span', {}, 'Online (sedang bermain ', label, ')')
}

function render(u) {
  const created = new Date(u.created)
  const age = accountAge(created)
  const row = (k, v) => el('div', {}, el('dt', { textContent: k }), el('dd', {}, v))
  const tabs = tabbed(u)
  const stat = (label, value, type) => el('button', {
    type: 'button',
    onclick: () => { tabs.open(type); tabs.node.scrollIntoView({ behavior: 'smooth' }) },
  }, el('strong', { textContent: num(value) }), el('span', { textContent: label }))

  result.replaceChildren(
    el('div', { className: 'stage' },
      u.avatar && el('img', { src: u.avatar, alt: `Avatar ${u.name}` })),
    el('div', { className: 'info' },
      el('h2', { textContent: u.displayName + (u.verified ? ' ✓' : '') }),
      el('p', { className: 'muted', textContent: '@' + u.name }),
      u.banned && el('p', { className: 'banned', textContent: 'Akun ini diblokir' }),
      el('div', { className: 'stats' },
        stat('Teman', u.friends, 'friends'), stat('Pengikut', u.followers, 'followers'), stat('Mengikuti', u.following, 'followings')),
      el('dl', { className: 'facts' },
        row('User ID', u.id),
        row('Dibuat', created.toLocaleDateString('id-ID', { dateStyle: 'long' })),
        row('Umur akun', age),
        u.locale && localeName(u.locale) && row('Lokasi', localeName(u.locale)),
        u.presence != null && row('Status', presenceText(u)),
        u.avatarType && row('Tipe avatar', u.avatarType),
        u.primary && row('Grup utama', u.primary),
        u.official.length && row('Badge Roblox', u.official.join(', ')),
      ),
      el('h3', { textContent: 'Bio' }),
      el('p', { className: 'bio', textContent: u.description || 'Bio kosong atau tidak tersedia.' }),
      el('h3', { textContent: 'Nama pengguna sebelumnya' }),
      el('p', { className: 'bio', textContent: u.history == null ? 'Tidak dapat dimuat.' : u.history.join(', ') || 'Tidak ada.' }),
      el('a', { href: `https://www.roblox.com/users/${u.id}/profile`, target: '_blank', rel: 'noopener', textContent: 'Buka di Roblox' })),
    tabs.node,
  )
}

const TABS = {
  friends: 'Teman', followers: 'Pengikut', followings: 'Mengikuti', groups: 'Grup',
  wearing: 'Dipakai', limited: 'Limited', games: 'Game buatan', favorites: 'Favorit', badges: 'Badge',
}

function card(item) {
  const props = item.user
    ? { type: 'button', onclick: () => { search((input.value = item.user)); scrollTo(0, 0) } }
    : item.url ? { href: item.url, target: '_blank', rel: 'noopener' } : {}
  return el(item.user ? 'button' : 'a', { ...props, className: 'card' },
    item.image ? el('img', { src: item.image, alt: '', loading: 'lazy' }) : el('i'),
    el('span', {}, el('strong', { textContent: item.title }), el('small', { textContent: item.sub ?? '' })))
}

function tabbed(u) {
  const nav = el('nav'), panel = el('div'), cache = {}
  const buttons = Object.entries(TABS).map(([type, label]) =>
    el('button', { type: 'button', textContent: label, onclick: () => open(type) }))
  nav.append(...buttons)

  function build(type) {
    const grid = el('div', { className: 'grid' }), note = el('p', { className: 'muted' })
    const more = el('button', { type: 'button', textContent: 'Muat lagi', hidden: true })
    const box = el('div', {}, grid, note, more)
    if (type === 'groups') {
      grid.append(...(u.groups ?? []).map((g) => card({
        title: g.name,
        sub: `${g.role} (rank ${g.rank}), ${num(g.members)} anggota`,
        url: `https://www.roblox.com/communities/${g.id}`,
      })))
      note.textContent = u.groups?.length ? '' : u.groups ? 'Belum bergabung ke grup.' : 'Grup tidak dapat dimuat.'
      return box
    }
    // Roblox hanya memberi daftar ini kepada pengguna yang login
    if (type === 'followers' || type === 'followings') {
      note.textContent = `Jumlah: ${num(type === 'followers' ? u.followers : u.following)}. Daftar nama hanya bisa dilihat di Roblox setelah login.`
      box.append(el('a', {
        href: `https://www.roblox.com/users/${u.id}/friends#!/${type === 'followers' ? 'followers' : 'following'}`,
        target: '_blank', rel: 'noopener', textContent: 'Lihat di Roblox',
      }))
      return box
    }
    let cursor = '', rap = 0
    async function load() {
      more.disabled = true
      note.textContent = 'Memuat…'
      try {
        const r = await api(`/api/list?${new URLSearchParams({ id: u.id, type, cursor })}`)
        const data = await r.json()
        if (!r.ok) throw new Error(data.error)
        grid.append(...data.items.map(card))
        cursor = data.next
        more.hidden = !cursor
        more.textContent = 'Muat lagi'
        note.textContent = grid.children.length ? '' : 'Tidak ada data yang bisa ditampilkan.'
        if (type === 'limited' && grid.children.length) {
          rap += data.items.reduce((n, i) => n + (Number(i.sub.replace(/\D/g, '')) || 0), 0)
          note.textContent = `Total RAP yang sudah dimuat: ${num(rap)}`
        }
      } catch (e) {
        note.textContent = e.message
        more.hidden = false
        more.textContent = 'Coba lagi'
      }
      more.disabled = false
    }
    more.onclick = load
    load()
    return box
  }

  function open(type) {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', Object.keys(TABS)[i] === type))
    panel.replaceChildren((cache[type] ??= build(type)))
  }
  // Tidak ada tab yang dibuka otomatis: biarkan pengguna yang memilih
  panel.append(el('p', { className: 'muted hint', textContent: 'Pilih salah satu tab di atas untuk melihat isinya.' }))
  return { node: el('div', { className: 'tabs' }, nav, panel), open }
}

// Notifikasi pojok kiri bawah: muncul berulang terus (fade in, tahan, fade out, jeda, ulang).
// Isinya bergantian dari daftar global (server) akun yang baru dicari siapa pun.
const toast = el('div', { className: 'toast', role: 'status' })
document.body.append(toast)
let seen = [], idx = 0, toastTimer

// Sensor nama: 2 huruf awal + 1 huruf akhir tetap, sisanya jadi bintang (Player -> Pl***r)
function mask(name = '') {
  const c = Array.from(name)
  if (c.length <= 3) return c.length ? c[0] + '*'.repeat(c.length - 1) : ''
  return c.slice(0, 2).join('') + '*'.repeat(c.length - 3) + c[c.length - 1]
}

function fill(u) {
  toast.replaceChildren(
    u?.head ? el('img', { src: u.head, alt: '' }) : el('i'),
    el('span', {},
      el('strong', { textContent: u ? u.displayName : 'Belum ada' }),
      el('small', { textContent: u ? 'Telah di-stalking👀' : 'yang di-stalking👀' })))
}

function cycle() {
  clearTimeout(toastTimer)
  fill(seen.length ? seen[idx++ % seen.length] : null)
  toast.classList.add('show')
  toastTimer = setTimeout(() => {
    toast.classList.remove('show')
    toastTimer = setTimeout(cycle, 2500)
  }, 3500)
}

// Ambil daftar global dari server, ulangi tiap 15 detik agar perangkat lain ikut terlihat
async function pull() {
  try {
    const r = await api('/api/recent')
    const { items } = await r.json()
    if (Array.isArray(items) && items.length) seen = items
  } catch {}
}
setInterval(pull, 15000)

function notify(u) {
  // Server sudah mengirim nama tersensor; hasil pencarian sendiri disensor di sini dengan cara yang sama
  const item = { displayName: mask(u.displayName), head: u.head }
  const same = (x) => (x.head || x.displayName) === (item.head || item.displayName)
  seen = [item, ...seen.filter((x) => !same(x))].slice(0, 10)
  idx = 0
  toast.classList.remove('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(cycle, 400)
}
pull().then(() => setTimeout(cycle, 300))

async function search(name) {
  const button = form.querySelector('button')
  button.disabled = true
  status.textContent = 'Mencari akun…'
  result.replaceChildren()
  try {
    const r = await api('/api/user?username=' + encodeURIComponent(name))
    const data = await r.json()
    if (!r.ok) throw new Error(data.error)
    render(data)
    notify(data)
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

// Hitung kunjungan sekali per sesi tab (untuk statistik owner di /admin.html)
try {
  if (!sessionStorage.getItem('hit')) {
    sessionStorage.setItem('hit', '1')
    fetch('/api/hit', { method: 'POST', keepalive: true }).catch(() => {})
  }
} catch {}
