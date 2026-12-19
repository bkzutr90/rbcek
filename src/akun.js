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
  document.querySelectorAll('.acct-label').forEach((n) => (n.textContent = state.user ? state.user.name : 'Masuk'))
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
  app.replaceChildren(head, robloxBox(u), ...(u.roblox ? [profileBox(u)] : []), stalkBox, help)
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

// ---------- Profil Roblox (tampilan seperti hasil di halaman pengecek) ----------
const safeImg = (u) => typeof u === 'string' && u.startsWith('https://')
const num = (n) => (n == null ? '–' : Number(n).toLocaleString('id-ID'))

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

function localeName(code) {
  try {
    const [lang, region] = code.split(/[_-]/)
    if (region) return new Intl.DisplayNames(['id'], { type: 'region' }).of(region.toUpperCase())
    return new Intl.DisplayNames(['id'], { type: 'language' }).of(lang)
  } catch { return null }
}

function presenceText(u) {
  if (u.presence === 1) return 'Online'
  if (u.presence === 3) return 'Online (di Studio)'
  if (u.presence !== 2) return u.presence === 0 ? 'Offline (atau status disembunyikan)' : 'Tidak diketahui'
  const name = u.game?.name || 'game'
  const label = u.game?.url
    ? el('a', { href: u.game.url, target: '_blank', rel: 'noopener', textContent: name, title: u.game.server ? 'Gabung ke server ini' : 'Buka halaman game' })
    : name
  return el('span', {}, 'Online (sedang bermain ', label, ')')
}

function profileBox(u) {
  const title = el('h3', { textContent: 'Profil Roblox' })
  const box = el('section', { className: 'box' }, title, el('p', { className: 'muted', textContent: 'Memuat profil…' }))
  const run = async () => {
    try {
      const r = await api('/api/user?' + new URLSearchParams({ id: u.roblox.id, self: '1' }))
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      box.replaceChildren(title, profileCard(d))
    } catch (e) {
      const retry = el('button', { type: 'button', className: 'ghost', textContent: 'Coba lagi', onclick: () => { box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Memuat profil…' })); run() } })
      box.replaceChildren(title, el('p', { className: 'muted', textContent: netError(e) }), retry)
    }
  }
  run()
  return box
}

function profileCard(d) {
  const created = new Date(d.created)
  const row = (k, v) => (v ? el('div', {}, el('dt', { textContent: k }), el('dd', {}, v)) : null)
  const stat = (label, value) => el('div', {}, el('strong', { textContent: num(value) }), el('span', { textContent: label }))
  return el('div', { className: 'profile' },
    el('div', { className: 'stage' }, safeImg(d.avatar) && el('img', { src: d.avatar, alt: `Avatar ${d.name}` })),
    el('div', { className: 'info' },
      el('h2', { textContent: d.displayName + (d.verified ? ' ✓' : '') }),
      el('p', { className: 'muted', textContent: '@' + d.name }),
      d.banned && el('p', { className: 'banned', textContent: 'Akun ini diblokir' }),
      el('div', { className: 'stats' }, stat('Teman', d.friends), stat('Pengikut', d.followers), stat('Mengikuti', d.following)),
      el('dl', { className: 'facts' },
        row('User ID', String(d.id)),
        row('Dibuat', created.toLocaleDateString('id-ID', { dateStyle: 'long' })),
        row('Umur akun', accountAge(created)),
        d.locale && localeName(d.locale) ? row('Lokasi', localeName(d.locale)) : null,
        row('Status', d.presence != null ? presenceText(d) : 'Tidak diketahui (data status tidak tersedia)'),
        row('Tipe avatar', d.avatarType),
        row('Grup utama', d.primary),
        d.official?.length ? row('Badge Roblox', d.official.join(', ')) : null,
        row('Grup', d.groups ? `${num(d.groups.length)} grup` : 'Tidak dapat dimuat')),
      el('h3', { textContent: 'Bio' }),
      el('p', { className: 'bio', textContent: d.description || 'Bio kosong atau tidak tersedia.' }),
      el('h3', { textContent: 'Nama pengguna sebelumnya' }),
      el('p', { className: 'bio', textContent: d.history == null ? 'Tidak dapat dimuat.' : d.history.join(', ') || 'Tidak ada.' }),
      el('a', { href: `https://www.roblox.com/users/${d.id}/profile`, target: '_blank', rel: 'noopener', textContent: 'Buka di Roblox' })))
}

// ---------- Daftar stalk: filter hari/tanggal/bulan/tahun + detail IP ----------
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const WEEKDAYS = [['1', 'Senin'], ['2', 'Selasa'], ['3', 'Rabu'], ['4', 'Kamis'], ['5', 'Jumat'], ['6', 'Sabtu'], ['0', 'Minggu']]
const dateTimeY = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
// Pecah waktu ke tahun/bulan/tanggal/hari menurut WIB (UTC+7), apa pun zona waktu perangkat
const wib = (t) => { const x = new Date(t + 7 * 3600e3); return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), wd: x.getUTCDay() } }
const dms = (v, pos, neg) => {
  const a = Math.abs(v), deg = Math.floor(a), min = Math.floor((a - deg) * 60), sec = ((a - deg) * 60 - min) * 60
  return `${v.toFixed(4)} (${deg}° ${min}' ${sec.toFixed(2)}" ${v >= 0 ? pos : neg})`
}

// Pilihan filter & baris terpilih dipertahankan saat daftar diperbarui otomatis tiap 30 detik
const FILTER_DEFAULT = { y: '', m: '', d: '', wd: '', sort: 'new' }
let flt = { ...FILTER_DEFAULT }
let picked = null

function stalkTable(d) {
  const kpis = el('div', { className: 'kpis' },
    el('div', {}, el('strong', { textContent: d.count.toLocaleString('id-ID') }), el('span', { textContent: 'Kali di-stalk' })),
    el('div', {}, el('strong', { textContent: d.owner ? 'Selamanya' : dateOnly(d.premiumUntil) }), el('span', { textContent: 'Premium sampai' })))
  if (!d.items.length)
    return el('div', {}, kpis, el('p', { className: 'hint muted', textContent: 'Belum ada yang men-stalk sejak username disimpan. Halaman ini diperbarui otomatis.' }))

  const ipBox = el('div', { className: 'ipd', hidden: true })
  const result = el('div', {})
  const count = el('p', { className: 'muted fine filter-count' })
  let rows = []

  // ----- Detail satu catatan (mirip panel detail IP di /admin) -----
  const detail = (v, scroll) => {
    const row = (label, value) => el('div', {}, el('span', { textContent: label }), el('b', { textContent: value || '–' }))
    const hasMap = v.lat != null && v.lon != null
    const close = el('button', { type: 'button', className: 'ipd-close', textContent: '✕', title: 'Tutup', onclick: () => { picked = null; ipBox.hidden = true; ipBox.replaceChildren(); mark() } })
    ipBox.replaceChildren(
      el('div', { className: 'ipd-head' }, el('h3', { textContent: `Detail IP: ${v.ip}` }), close),
      el('div', { className: 'ipd-body' },
        el('div', { className: 'ipd-rows' },
          row('Waktu:', dateTimeY(v.t)), row('IP:', v.ip), row('Negara:', countryName(v.country)), row('Provinsi:', v.region), row('Kota:', v.city),
          row('Latitude:', hasMap ? dms(v.lat, 'N', 'S') : ''), row('Longitude:', hasMap ? dms(v.lon, 'E', 'W') : ''), row('Perangkat:', v.device)),
        el('div', { className: 'ipd-side' },
          hasMap
            ? el('iframe', { className: 'ipd-map', title: 'Peta lokasi perkiraan', loading: 'lazy', referrerPolicy: 'no-referrer',
                src: `https://www.openstreetmap.org/export/embed.html?bbox=${v.lon - 0.6}%2C${v.lat - 0.4}%2C${v.lon + 0.6}%2C${v.lat + 0.4}&layer=mapnik&marker=${v.lat}%2C${v.lon}` })
            : el('div', { className: 'ipd-map ipd-nomap muted', textContent: 'Peta tidak tersedia.' }))),
      el('p', { className: 'muted ipd-note', textContent: 'IP hanya tersimpan sebagian dan lokasi hanya perkiraan tingkat kota (±10 km), jadi tidak cukup untuk mengidentifikasi seseorang.' }))
    ipBox.hidden = false
    if (scroll) ipBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  const mark = () => rows.forEach(([v, tr]) => tr.classList.toggle('sel', v.t === picked))
  const choose = (v) => { picked = v.t; mark(); detail(v, true) }

  // ----- Filter -----
  const matches = (v) => {
    const w = wib(v.t)
    return (flt.y === '' || w.y === Number(flt.y)) && (flt.m === '' || w.m === Number(flt.m)) &&
      (flt.d === '' || w.d === Number(flt.d)) && (flt.wd === '' || w.wd === Number(flt.wd))
  }
  const apply = () => {
    const list = d.items.filter(matches).sort((a, b) => (flt.sort === 'old' ? a.t - b.t : b.t - a.t))
    count.textContent = `Menampilkan ${list.length.toLocaleString('id-ID')} dari ${d.items.length.toLocaleString('id-ID')} catatan (waktu WIB).`
    rows = list.map((v) => [v, el('tr', { className: 'clickable', title: 'Klik untuk detail IP & peta', onclick: () => choose(v) },
      el('td', { textContent: dateTimeY(v.t) }),
      el('td', { className: 'ip' }, el('button', { type: 'button', className: 'ip-link', textContent: v.ip, title: 'Lihat detail IP' })),
      el('td', { textContent: place(v) }),
      el('td', { textContent: v.device }))])
    result.replaceChildren(list.length
      ? el('div', { className: 'table-wrap' }, el('table', {},
          el('thead', {}, el('tr', {}, ...['Waktu', 'IP', 'Lokasi', 'Perangkat'].map((h) => el('th', { textContent: h })))),
          el('tbody', {}, ...rows.map((r) => r[1]))))
      : el('p', { className: 'hint muted', textContent: 'Tidak ada catatan pada filter ini.' }))
    mark()
    const cur = list.find((v) => v.t === picked)
    if (cur) detail(cur, false); else { ipBox.hidden = true; ipBox.replaceChildren() }
  }

  const years = [...new Set(d.items.map((v) => wib(v.t).y))].sort((a, b) => b - a)
  const selects = {}
  const field = (key, label, options) => {
    const s = el('select', {}, el('option', { value: '', textContent: label }), ...options.map(([v, t]) => el('option', { value: String(v), textContent: t })))
    s.setAttribute('aria-label', label)
    s.value = flt[key]
    s.addEventListener('change', () => { flt[key] = s.value; apply() })
    selects[key] = s
    return s
  }
  const sortSel = el('select', {}, el('option', { value: 'new', textContent: 'Terbaru dulu' }), el('option', { value: 'old', textContent: 'Terlama dulu' }))
  sortSel.setAttribute('aria-label', 'Urutan')
  sortSel.value = flt.sort
  sortSel.addEventListener('change', () => { flt.sort = sortSel.value; apply() })
  const reset = el('button', { type: 'button', className: 'ghost', textContent: 'Reset', onclick: () => {
    flt = { ...FILTER_DEFAULT }
    Object.values(selects).forEach((s) => (s.value = ''))
    sortSel.value = 'new'
    apply()
  } })
  const filters = el('div', { className: 'filters' },
    field('wd', 'Semua hari', WEEKDAYS),
    field('d', 'Semua tanggal', Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)])),
    field('m', 'Semua bulan', MONTHS.map((n, i) => [i, n])),
    field('y', 'Semua tahun', years.map((y) => [y, String(y)])),
    sortSel, reset)

  apply()
  return el('div', {}, kpis, filters, count, ipBox, result,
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
