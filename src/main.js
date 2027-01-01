import { toast } from './toast.js'
const $ = (s) => document.querySelector(s)
const form = $('#form'), input = $('#username'), result = $('#result')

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
const tr = (s) => window.t?.(s) ?? s
const num = (n) => (n == null ? '–' : n.toLocaleString(window.getLang?.() === 'en' ? 'en-US' : 'id-ID'))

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
    if (region) return new Intl.DisplayNames([window.getLang?.() || 'id'], { type: 'region' }).of(region.toUpperCase())
    return new Intl.DisplayNames([window.getLang?.() || 'id'], { type: 'language' }).of(lang)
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

// ---- Bagikan hasil: salin link + kartu gambar ----
const canShareFiles = (() => {
  try { return Boolean(navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] })) } catch { return false }
})()
const shareUrl = (u) => `${location.origin}/?u=${encodeURIComponent(u.name)}`

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true } catch {}
  const ta = el('textarea', { value: t })
  ta.style.cssText = 'position:fixed;opacity:0'
  document.body.append(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  return ok
}

function rr(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r)
  g.closePath()
}
function clip(g, text, max) {
  let t = String(text)
  if (g.measureText(t).width <= max) return t
  while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

// Kartu 1200x630 (rasio pratinjau Discord/WhatsApp). Avatar diambil lewat /api/img agar canvas tidak "tainted".
async function makeCard(u) {
  const W = 1200, H = 630, F = 'Onest, system-ui, sans-serif'
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const g = c.getContext('2d')
  await Promise.all([document.fonts.load(`700 48px ${F}`), document.fonts.load(`400 24px ${F}`)]).catch(() => {})

  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#050918'); bg.addColorStop(1, '#10265e')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  const glow = g.createRadialGradient(270, 300, 20, 270, 300, 380)
  glow.addColorStop(0, 'rgba(77,141,255,.35)'); glow.addColorStop(1, 'rgba(77,141,255,0)')
  g.fillStyle = glow; g.fillRect(0, 0, W, H)

  rr(g, 60, 90, 420, 420, 28)
  g.fillStyle = 'rgba(13,22,52,.85)'; g.fill()
  g.strokeStyle = '#22346c'; g.lineWidth = 2; g.stroke()
  if (u.avatar) {
    try {
      const r = await api('/api/img?url=' + encodeURIComponent(u.avatar))
      if (!r.ok) throw new Error('img')
      g.drawImage(await createImageBitmap(await r.blob()), 60, 90, 420, 420)
    } catch {}
  }

  const X = 540, MAXW = W - X - 60
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'
  g.font = `700 54px ${F}`; g.fillStyle = '#eef3ff'
  g.fillText(clip(g, u.displayName + (u.verified ? ' ✓' : ''), MAXW), X, 170)
  g.font = `400 28px ${F}`; g.fillStyle = '#95a5d1'
  g.fillText(clip(g, '@' + u.name, MAXW), X, 214)
  if (u.banned) { g.font = `700 24px ${F}`; g.fillStyle = '#ff6b6b'; g.fillText(tr('Akun diblokir'), X, 250) }

  const boxes = [['Teman', u.friends], ['Pengikut', u.followers], ['Mengikuti', u.following]]
  const bw = Math.floor((MAXW - 32) / 3)
  boxes.forEach(([label, v], i) => {
    const x = X + i * (bw + 16)
    rr(g, x, 270, bw, 104, 16)
    g.fillStyle = 'rgba(13,22,52,.85)'; g.fill(); g.strokeStyle = '#22346c'; g.lineWidth = 2; g.stroke()
    g.font = `700 40px ${F}`; g.fillStyle = '#eef3ff'
    g.fillText(clip(g, num(v), bw - 24), x + 18, 326)
    g.font = `400 20px ${F}`; g.fillStyle = '#95a5d1'
    g.fillText(tr(label), x + 18, 358)
  })

  const created = new Date(u.created)
  const facts = [
    ['User ID', String(u.id)],
    ['Dibuat', created.toLocaleDateString('id-ID', { dateStyle: 'long' })],
    ['Umur akun', accountAge(created)],
  ]
  facts.forEach(([k, v], i) => {
    const y = 438 + i * 44
    g.font = `400 24px ${F}`; g.fillStyle = '#95a5d1'; g.fillText(tr(k), X, y)
    g.font = `500 24px ${F}`; g.fillStyle = '#eef3ff'; g.fillText(clip(g, tr(v), MAXW - 170), X + 170, y)
  })

  g.font = `700 22px ${F}`; g.fillStyle = '#4d8dff'; g.textAlign = 'left'
  g.fillText('Roblox account checker', 60, 580)
  g.font = `400 22px ${F}`; g.fillStyle = '#95a5d1'; g.textAlign = 'right'
  g.fillText(location.host, W - 60, 580)

  const blob = await new Promise((res) => c.toBlob(res, 'image/png'))
  if (!blob) throw new Error('canvas')
  return blob
}
const cardBlob = (u) => (u._card ??= makeCard(u).catch((e) => { u._card = null; throw e }))

function action(label, run) {
  const b = el('button', { type: 'button', textContent: label })
  b.onclick = async () => {
    b.disabled = true
    let msg = null
    try { msg = await run() } catch { msg = 'Gagal, coba lagi' }
    if (msg) msg.startsWith('Gagal') ? toast.error(msg) : toast.ok(msg)
    b.disabled = false
  }
  return b
}

function shareActions(u) {
  if (canShareFiles) cardBlob(u).catch(() => {}) // siapkan lebih awal supaya tombol Bagikan langsung jalan
  return el('div', { className: 'actions' },
    action('Salin link', async () => ((await copyText(shareUrl(u))) ? 'Link disalin ✓' : 'Gagal menyalin')),
    action('Unduh kartu', async () => {
      const blob = await cardBlob(u)
      const a = el('a', { href: URL.createObjectURL(blob), download: `roblox-${u.name}.png` })
      document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      return 'Kartu diunduh ✓'
    }),
    canShareFiles && action('Bagikan', async () => {
      const blob = await cardBlob(u)
      try {
        await navigator.share({ files: [new File([blob], `roblox-${u.name}.png`, { type: 'image/png' })], title: `${u.displayName} di Roblox`, text: shareUrl(u) })
      } catch (e) { if (e.name !== 'AbortError') throw e }
      return null
    }))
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
        row('Status', u.presence != null ? presenceText(u) : 'Tidak diketahui (data status tidak tersedia)'),
        u.avatarType && row('Tipe avatar', u.avatarType),
        u.primary && row('Grup utama', u.primary),
        u.official.length && row('Badge Roblox', u.official.join(', ')),
      ),
      el('h3', { textContent: 'Bio' }),
      el('p', { className: 'bio', textContent: u.hidden ? 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.' : u.description || 'Bio kosong atau tidak tersedia.' }),
      el('h3', { textContent: 'Nama pengguna sebelumnya' }),
      el('p', { className: 'bio', textContent: u.hidden ? 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.' : u.history == null ? (u.banned ? 'Tidak tersedia (akun dibanned).' : 'Tidak dapat dimuat.') : u.history.join(', ') || 'Tidak ada.' }),
      u.historyTotal && el('a', { className: 'unlock', href: '/akun#premium', textContent: `🔒 ${u.historyTotal} username lama. Buka semua dengan Premium` }),
      el('a', { href: `https://www.roblox.com/users/${u.id}/profile`, target: '_blank', rel: 'noopener', textContent: 'Buka di Roblox' }),
      shareActions(u)),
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
    const more = el('button', { type: 'button', className: 'more', textContent: 'Muat lagi', hidden: true })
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
    if (u.hidden && ['friends', 'followers', 'followings'].includes(type)) {
      note.textContent = 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.'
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
        if (data.locked && data.total > data.items.length)
          box.append(el('a', { className: 'unlock', href: '/akun#premium', textContent: `🔒 ${num(data.total - data.items.length)} teman lainnya. Buka semua dengan Premium` }))
        else if (type === 'friends' && !data.locked && !box.querySelector('input') && data.items.length)
          box.prepend(el('input', { type: 'search', className: 'friend-search', placeholder: 'Cari di teman yang sudah dimuat', ariaLabel: 'Cari teman',
            oninput: (e) => { const q = e.target.value.toLowerCase(); for (const c of grid.children) c.hidden = !c.textContent.toLowerCase().includes(q) } }))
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
        note.textContent = ''
        toast.error(e.message)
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
const ticker = el('div', { className: 'toast', role: 'status' })
document.body.append(ticker)
let seen = [], idx = 0, toastTimer

// Sensor nama: 2 huruf awal + 1 huruf akhir tetap, sisanya jadi bintang (Player -> Pl***r)
function mask(name = '') {
  const c = Array.from(name)
  if (c.length <= 3) return c.length ? c[0] + '*'.repeat(c.length - 1) : ''
  return c.slice(0, 2).join('') + '*'.repeat(c.length - 3) + c[c.length - 1]
}

function fill(u) {
  ticker.replaceChildren(
    u?.head ? el('img', { src: u.head, alt: '' }) : el('i'),
    el('span', {},
      el('strong', { textContent: u ? u.displayName : 'Belum ada' }),
      el('small', { textContent: u ? 'Telah di-stalking👀' : 'yang di-stalking👀' })))
}

function cycle() {
  clearTimeout(toastTimer)
  fill(seen.length ? seen[idx++ % seen.length] : null)
  ticker.classList.add('show')
  toastTimer = setTimeout(() => {
    ticker.classList.remove('show')
    toastTimer = setTimeout(cycle, 2500)
  }, 3500)
}

// Ambil daftar global dari server, ulangi tiap 60 detik agar perangkat lain ikut terlihat
async function pull() {
  try {
    const r = await api('/api/recent')
    const { items } = await r.json()
    if (Array.isArray(items) && items.length) seen = items
  } catch {}
}
setInterval(() => { if (!document.hidden) pull() }, 60000) // hemat kuota Redis

function notify(u) {
  // Server sudah mengirim nama tersensor; hasil pencarian sendiri disensor di sini dengan cara yang sama
  const item = { displayName: mask(u.displayName), head: u.head }
  const same = (x) => (x.head || x.displayName) === (item.head || item.displayName)
  seen = [item, ...seen.filter((x) => !same(x))].slice(0, 10)
  idx = 0
  ticker.classList.remove('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(cycle, 400)
}
pull().then(() => setTimeout(cycle, 300))

// Menerima username, @username, ID angka, atau link profil Roblox
function parseQuery(raw) {
  const s = String(raw).trim().replace(/^@/, '')
  if (/^\d+$/.test(s)) return { id: s }
  if (/roblox\.com|^https?:\/\//i.test(s)) {
    let url
    try { url = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s) } catch { return { error: 'Link tidak valid.' } }
    if (!/(^|\.)roblox\.com$/i.test(url.hostname)) return { error: 'Hanya link roblox.com yang didukung.' }
    const id = url.pathname.match(/\/users\/(\d+)/i)?.[1] || url.searchParams.get('id')
    if (id && /^\d+$/.test(id)) return { id }
    const username = url.searchParams.get('username')
    if (username) return { username }
    return { error: 'Link tidak dikenali. Contoh: roblox.com/users/123456/profile' }
  }
  return { username: s }
}

async function search(raw) {
  const q = parseQuery(raw)
  if (q.error) { toast.error(q.error); return }
  const button = form.querySelector('button')
  button.disabled = true
  toast.loading('Mencari akun…')
  result.replaceChildren()
  try {
    let r = await api('/api/user?' + new URLSearchParams(q.id ? { id: q.id } : { username: q.username }))
    // Angka saja bisa juga username (mis. "12345"): coba sebagai username bila ID tidak ada
    if (r.status === 404 && q.id && /^\w{3,20}$/.test(q.id)) r = await api('/api/user?' + new URLSearchParams({ username: q.id }))
    const data = await r.json()
    if (data.needLogin) { remember(raw); toast.done(); popup('#login-popup'); return }
    if (data.needVerify) { remember(raw, 'verify-cek'); toast.done(); showQuota({ left: 0, limit: 3, bonus: 4 }); popup('#verify-popup'); return }
    if (data.quotaOut) { toast.done(); showQuota({ limit: 7, left: 0 }); popup('#quota-popup'); return }
    if (!r.ok) throw new Error(data.error)
    showQuota(data.quota)
    render(data)
    notify(data)
    toast.done()
    history.replaceState(null, '', '?u=' + encodeURIComponent(data.name))
  } catch (e) {
    toast.error(e instanceof TypeError || e instanceof SyntaxError
      ? 'Gagal terhubung ke server. Coba lagi.' : e.message)
  } finally {
    button.disabled = false
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault()
  search(input.value.trim())
})
const initial = new URLSearchParams(location.search).get('u') || new URLSearchParams(location.search).get('id')
if (initial) search((input.value = initial))

// Hitung kunjungan sekali per sesi tab (untuk statistik owner di /admin.html)
try {
  if (!sessionStorage.getItem('hit')) {
    sessionStorage.setItem('hit', '1')
    fetch('/api/hit', { method: 'POST', keepalive: true }).catch(() => {})
  }
} catch {}

// Popup login dan kuota habis
for (const dlg of document.querySelectorAll('dialog.popup')) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close() })
}
const popup = (sel) => { const d = $(sel); if (!d.open) d.showModal() }

// Pengumuman kebijakan: muncul saat halaman dibuka, kecuali disembunyikan untuk hari ini.
// Tidak muncul bila halaman langsung menjalankan pencarian (?u=), supaya popup tidak bertumpuk.
{
  const dlg = $('#news-popup'), KEY = 'news-hidden-until', q = new URLSearchParams(location.search)
  let until = 0
  try { until = Number(localStorage.getItem(KEY)) || 0 } catch {}
  dlg.addEventListener('close', () => {
    if ($('#news-skip').checked) try { localStorage.setItem(KEY, String(new Date().setHours(24, 0, 0, 0))) } catch {}
  })
  if (!q.get('u') && !q.get('id') && Date.now() > until)
    setTimeout(() => { if (!document.querySelector('dialog[open]')) dlg.showModal() }, 800)
}

// Ingat pencarian terakhir supaya dilanjutkan setelah login (termasuk lewat Discord)
function remember(q, key = 'next-cek') {
  try { sessionStorage.setItem(key, JSON.stringify({ q, t: Date.now() })) } catch {}
}

function showQuota(q) {
  const node = $('#quota')
  node.hidden = !q
  if (!q) return
  if (q.unlimited) node.textContent = 'Premium aktif: cek tanpa batas.'
  else if (q.bonus) node.replaceChildren(`Sisa cek gratis: ${q.left} dari ${q.limit}. `, el('a', { href: '/akun#atur', textContent: `Verifikasi untuk tambah ${q.bonus}x` }))
  else node.replaceChildren(`Sisa kuota gratis bulan ini: ${q.left} dari ${q.limit}. `, el('a', { href: '/akun#premium', textContent: 'Cek tanpa batas' }))
}

// Tombol akun di pojok: tampilkan username bila sudah masuk
api('/api/auth?action=me')
  .then((r) => r.json())
  .then((d) => {
    showQuota(d.quota)
    if (d.user) document.querySelectorAll('.acct-label').forEach((n) => (n.textContent = d.user.name))
  })
  .catch(() => {})

// Indikator server di navbar: hijau hanya bila API benar-benar menjawab
{
  const badge = $('#server')
  const set = (ok) => {
    badge.className = 'server ' + (ok ? 'on' : 'off')
    badge.replaceChildren(el('i'), ok ? 'Server online' : 'Server bermasalah')
  }
  token().then(() => set(true), () => set(false))
}
