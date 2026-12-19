const $ = (s) => document.querySelector(s)
const app = $('#app'), status = $('#status')

// textContent / append dipakai untuk semua data agar aman dari XSS
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c != null && c !== false))
  return node
}

// Token singkat dari server (sama seperti di halaman utama)
let tok = { v: '', exp: 0 }
async function token() {
  if (Date.now() < tok.exp - 10000) return tok.v
  const r = await fetch('/api/token')
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  tok = { v: d.token, exp: d.exp }
  return tok.v
}
async function api(url, opts = {}, retry = true) {
  const headers = { 'x-token': await token(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }
  const r = await fetch(url, { ...opts, headers })
  // 401 karena token kedaluwarsa (bukan salah password): ambil token baru, ulangi sekali
  if (r.status === 401 && retry) {
    const d = await r.clone().json().catch(() => ({}))
    if (/kedaluwarsa/i.test(d.error || '')) { tok.exp = 0; return api(url, opts, false) }
  }
  return r
}
const post = (action, body = {}) => api('/api/auth?action=' + action, { method: 'POST', body: JSON.stringify(body) })
const rupiah = (n) => 'Rp' + Number(n).toLocaleString('id-ID')
const dateOnly = (t) => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
const dateTime = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
const countryName = (c) => { try { return c && new Intl.DisplayNames(['id'], { type: 'region' }).of(c) } catch { return c } }
const place = (v) => [v.city, v.region, countryName(v.country)].filter(Boolean).join(', ') || 'Tidak diketahui'
const netError = (e) => (e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server. Coba lagi.' : e.message)

// Kontak owner untuk kendala pembayaran
const OWNER_DISCORD = 'https://discord.com/users/473850235727249439'
const ownerLink = (text = 'Hubungi owner di Discord') =>
  el('a', { href: OWNER_DISCORD, target: '_blank', rel: 'noopener', textContent: text })

let state = { user: null, price: 15000, payUrl: null }
let timers = []
const clearTimers = () => { timers.forEach(clearInterval); timers = [] }

async function load() {
  clearTimers()
  try {
    const r = await api('/api/auth?action=me')
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    state = d
    status.textContent = ''
  } catch (e) { status.textContent = netError(e); return }
  state.user ? renderMember() : renderGuest('login')
}

// ---------- Belum masuk: Masuk / Daftar ----------
function renderGuest(mode) {
  const isLogin = mode === 'login'
  const tab = (label, m) => el('button', { type: 'button', textContent: label, onclick: () => renderGuest(m) })
  const tabs = el('nav', {}, tab('Masuk', 'login'), tab('Daftar', 'register'))
  tabs.children[isLogin ? 0 : 1].setAttribute('aria-pressed', 'true')

  const user = el('input', { id: 'u', name: 'username', placeholder: 'Username', autocomplete: 'username', maxLength: 20, required: true, spellcheck: false, autocapitalize: 'none' })
  const pass = el('input', { id: 'p', name: 'password', type: 'password', placeholder: 'Password', autocomplete: isLogin ? 'current-password' : 'new-password', maxLength: 72, required: true })
  const btn = el('button', { textContent: isLogin ? 'Masuk' : 'Buat akun' })
  const age = el('input', { type: 'checkbox', required: true })
  const ageRow = el('label', { className: 'dc-skip' }, age, 'Saya berusia 16 tahun ke atas')
  // Username owner (dicadangkan) butuh kunci owner saat mendaftar
  const ownerKey = el('input', { type: 'password', placeholder: 'Kunci owner', autocomplete: 'off', hidden: true })
  if (!isLogin) user.addEventListener('input', () => { ownerKey.hidden = user.value.trim().toLowerCase() !== 'bkzutr90' })
  const form = el('form', {}, user, pass, ...(isLogin ? [] : [ownerKey, ageRow]), btn)
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    btn.disabled = true
    status.textContent = isLogin ? 'Masuk…' : 'Membuat akun…'
    try {
      const r = await post(mode, { username: user.value, password: pass.value, age16: !isLogin && age.checked, ownerKey: ownerKey.value })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      await load()
    } catch (err) { status.textContent = netError(err) } finally { btn.disabled = false }
  })

  const hint = el('p', { className: 'muted fine', textContent: isLogin
    ? 'Belum punya akun? Pilih tab Daftar.'
    : 'Khusus pengguna 16+. Username 3–20 karakter (huruf kecil, angka, garis bawah), password minimal 6 karakter.' })
  app.replaceChildren(tabs, form, hint)
  user.focus()
}

// ---------- Sudah masuk: profil ----------
function renderMember() {
  const u = state.user
  const head = el('section', { className: 'box' },
    el('div', { className: 'acct-row' },
      el('div', {},
        el('h2', { textContent: u.name }),
        el('span', { className: u.premium ? 'pill pill-on' : 'pill', textContent: u.owner ? 'Premium · Owner' : u.premium ? `Premium s/d ${dateOnly(u.premiumUntil)}` : 'Gratis' })),
      el('button', { className: 'ghost', textContent: 'Keluar', onclick: async () => { await post('logout').catch(() => {}); await load() } })))

  const stalkBox = el('section', { className: 'box' })
  const help = el('section', { className: 'box acct-row' },
    el('div', {}, el('h3', { textContent: 'Ada kendala pembayaran?' }), el('span', { className: 'muted fine', textContent: 'Premium belum aktif atau lupa menulis kode? Kirim bukti bayar ke owner.' })),
    el('a', { className: 'ghost help-btn', href: OWNER_DISCORD, target: '_blank', rel: 'noopener', textContent: 'Chat owner di Discord' }))
  app.replaceChildren(head, robloxBox(u), stalkBox, help)
  renderStalks(stalkBox)
}

function robloxBox(u) {
  const input = el('input', { value: u.roblox?.name || '', placeholder: 'Username Roblox', maxLength: 20, spellcheck: false, autocapitalize: 'none', 'aria-label': 'Username Roblox' })
  const btn = el('button', { textContent: u.roblox ? 'Ganti' : 'Simpan' })
  const form = el('form', { className: 'inline' }, input, btn)
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    btn.disabled = true
    status.textContent = 'Memeriksa akun Roblox…'
    try {
      const r = await post('roblox', { roblox: input.value })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      await load()
      status.textContent = 'Username Roblox tersimpan.'
    } catch (err) { status.textContent = netError(err) } finally { btn.disabled = false }
  })
  return el('section', { className: 'box' },
    el('h3', { textContent: 'Username Roblox' }),
    el('p', { className: 'muted fine', textContent: 'Akun Roblox yang ingin kamu pantau. Satu username Roblox hanya bisa dipasang di satu akun. Bisa diganti 7 hari sekali; hitungan dimulai sejak username disimpan.' }),
    form)
}

async function renderStalks(box) {
  const u = state.user
  const title = el('h3', { textContent: 'Siapa yang men-stalk akunmu 👀' })
  if (!u.roblox) {
    box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Simpan username Roblox dulu di atas untuk mulai mencatat.' }))
    return
  }
  if (!u.premium) { box.replaceChildren(title, lockedPreview(), payBox()); return }

  box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Memuat…' }))
  const draw = async () => {
    try {
      const r = await api('/api/auth?action=stalks')
      const d = await r.json()
      if (r.status === 402) return load() // Premium habis
      if (!r.ok) throw new Error(d.error)
      box.replaceChildren(title, stalkTable(d))
    } catch (e) { status.textContent = netError(e) }
  }
  await draw()
  timers.push(setInterval(() => { if (!document.hidden) draw() }, 30000))
}

function stalkTable(d) {
  const kpis = el('div', { className: 'kpis' },
    el('div', {}, el('strong', { textContent: d.count.toLocaleString('id-ID') }), el('span', { textContent: 'Kali di-stalk' })),
    el('div', {}, el('strong', { textContent: d.owner ? 'Selamanya' : dateOnly(d.premiumUntil) }), el('span', { textContent: 'Premium sampai' })))
  if (!d.items.length)
    return el('div', {}, kpis, el('p', { className: 'hint muted', textContent: 'Belum ada yang men-stalk sejak username disimpan. Halaman ini diperbarui otomatis.' }))
  const withGeo = d.items.filter((v) => v.lat != null && v.lon != null)
  const map = el('div', { className: 'ipd-map ipd-nomap muted', textContent: withGeo.length ? '' : 'Peta tersedia saat ada data lokasi.' })
  const show = (v) => {
    if (v.lat == null || v.lon == null) return
    map.replaceChildren(el('iframe', { className: 'ipd-map', title: 'Peta lokasi perkiraan', loading: 'lazy', referrerPolicy: 'no-referrer',
      src: `https://www.openstreetmap.org/export/embed.html?bbox=${v.lon - 0.6}%2C${v.lat - 0.4}%2C${v.lon + 0.6}%2C${v.lat + 0.4}&layer=mapnik&marker=${v.lat}%2C${v.lon}` }))
    map.className = 'ipd-mapbox'
  }
  if (withGeo.length) show(withGeo[0])
  const rows = d.items.map((v) => el('tr', { className: v.lat != null ? 'clickable' : '', title: v.lat != null ? 'Klik untuk lihat di peta' : '', onclick: () => show(v) },
    el('td', { textContent: dateTime(v.t) }),
    el('td', { className: 'ip', textContent: v.ip }),
    el('td', { textContent: place(v) }),
    el('td', { textContent: v.device })))
  return el('div', {}, kpis,
    map,
    el('div', { className: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Waktu', 'IP', 'Lokasi', 'Perangkat'].map((h) => el('th', { textContent: h })))),
      el('tbody', {}, ...rows))),
    el('p', { className: 'muted fine', textContent: 'IP ditampilkan sebagian dan lokasi hanya perkiraan tingkat kota, demi privasi pengunjung. Catatan disimpan 30 hari.' }))
}

// Pratinjau terkunci: hanya garis kosong yang diburamkan, bukan data asli
function lockedPreview() {
  return el('div', { className: 'locked' },
    el('div', { className: 'ghosts', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')),
    el('div', { className: 'veil' },
      el('strong', { textContent: '🔒 Fitur Premium' }),
      el('span', { className: 'muted', textContent: `Lihat jumlah stalk, IP (sebagian), lokasi, jam, dan perangkat — ${rupiah(state.price)}/bulan.` })))
}

function payBox() {
  const u = state.user
  const copy = el('button', { type: 'button', className: 'ghost', textContent: 'Salin' })
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(u.code); copy.textContent = 'Tersalin ✓' } catch { copy.textContent = 'Salin manual' }
    setTimeout(() => (copy.textContent = 'Salin'), 1800)
  })
  const pay = state.payUrl
    ? el('a', { className: 'paybtn', href: state.payUrl, target: '_blank', rel: 'noopener', textContent: `Bayar ${rupiah(state.price)} via Saweria` })
    : el('p', { className: 'muted', textContent: 'Pembayaran belum diaktifkan di server (SAWERIA_USER belum diatur).' })
  if (state.payUrl) pay.addEventListener('click', startPolling)

  const check = el('button', { type: 'button', className: 'ghost', textContent: 'Sudah bayar? Cek status' })
  check.addEventListener('click', async () => { check.disabled = true; await refreshPremium(); check.disabled = false })

  return el('div', { className: 'paybox' },
    el('h3', { textContent: `Premium ${rupiah(state.price)} / bulan` }),
    el('ol', { className: 'steps' },
      el('li', {}, el('span', {}, 'Klik tombol bayar di bawah, pilih metode (QRIS, e-wallet, dll).')),
      el('li', {}, el('span', {}, `Isi nominal minimal ${rupiah(state.price)}. Nominal kelipatannya menambah bulan.`)),
      el('li', {}, el('span', {}, 'Tulis kode ini di kolom ', el('b', { textContent: 'Pesan' }), ' agar akunmu dikenali:'),
        el('div', { className: 'codebox' }, el('code', { textContent: u.code }), copy))),
    el('div', { className: 'acct-row' }, pay, check),
    el('p', { className: 'muted fine' }, 'Premium aktif otomatis beberapa detik setelah pembayaran berhasil. Lupa menulis kode atau Premium belum aktif? ', ownerLink(), ' dengan bukti bayar.'))
}

async function refreshPremium() {
  try {
    const r = await api('/api/auth?action=me')
    const d = await r.json()
    if (r.ok && d.user?.premium) { clearTimers(); await load(); status.textContent = 'Premium aktif! 🎉'; return true }
    status.textContent = 'Pembayaran belum terdeteksi. Tunggu sebentar lalu cek lagi.'
  } catch (e) { status.textContent = netError(e) }
  return false
}

// Setelah tombol bayar diklik, cek status tiap 6 detik (maksimal 10 menit)
function startPolling() {
  clearTimers()
  const stop = Date.now() + 600000
  const id = setInterval(async () => {
    if (Date.now() > stop) return clearTimers()
    try {
      const r = await api('/api/auth?action=me')
      const d = await r.json()
      if (r.ok && d.user?.premium) { clearTimers(); await load(); status.textContent = 'Premium aktif! 🎉' }
    } catch {}
  }, 6000)
  timers.push(id)
}

load()
