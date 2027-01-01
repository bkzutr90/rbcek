import './akun-extra.css'
import { toast } from './toast.js'
// Video tutorial ID Discord: Vite menyalinnya ke hasil build, jadi diputar dari website sendiri
import tutorHp from './tutor_hp.mp4'
import tutorPc from './tutor_pc.mp4'

const $ = (s) => document.querySelector(s)
const app = $('#app')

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

// Jalankan aksi tombol: nonaktifkan tombol, tampilkan pesan, tangkap error
async function run(btn, msg, fn) {
  btn.disabled = true
  toast.loading(msg)
  try { await fn() } catch (e) { toast.error(netError(e)) } finally { toast.done(); btn.disabled = false }
}
// Baca JSON jawaban; lempar Error berisi pesan server bila gagal
async function must(r) {
  const d = await r.json()
  if (!r.ok) {
    if (d.appeal) askAppeal(d.error, d.appeal)
    throw Object.assign(new Error(d.error), { data: d })
  }
  return d
}
function copyBtn(text) {
  const b = el('button', { type: 'button', className: 'ghost', textContent: 'Salin' })
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); toast.ok('Tersalin ✓') } catch { toast.error('Gagal menyalin, salin manual.') }
  })
  return b
}
const codeBox = (text) => el('div', { className: 'codebox flat' }, el('code', { textContent: text }), copyBtn(text))
const extLink = (href, text) => el('a', { href, target: '_blank', rel: 'noopener', textContent: text })
const checkRow = (label, checked) => {
  const input = el('input', { type: 'checkbox', checked })
  return Object.assign(el('label', { className: 'dc-skip' }, input, label), { input })
}

// Kontak owner untuk kendala pembayaran
const OWNER_DISCORD = 'https://discord.com/users/473850235727249439'
const ownerLink = (text = 'Hubungi owner di Discord') =>
  el('a', { href: OWNER_DISCORD, target: '_blank', rel: 'noopener', textContent: text })

let state = { user: null, price: 15000, payReady: false }
let timers = []
const clearTimers = () => { timers.forEach(clearInterval); timers = [] }

async function load() {
  clearTimers()
  try {
    const r = await api('/api/auth?action=me')
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    state = d
  } catch (e) { toast.error(netError(e)); return }
  if (!state.user) { pending = null; dcPending = false }
  document.querySelectorAll('.acct-label').forEach((n) => (n.textContent = state.user ? state.user.name : 'Masuk'))
  if (state.user && resumeSearch()) return
  state.user ? renderMember() : renderGuest(new URLSearchParams(location.search).get('mode') === 'daftar' ? 'register' : 'login')
  // Pembayaran yang selesai saat halaman ditutup ikut diproses begitu akun dibuka lagi
  if (state.user && state.payReady) checkPayment().then((ok) => { if (!ok && document.referrer.startsWith('https://tako.id')) startPolling() })
  const appealCookie = /(?:^|;\s*)banding=([^;]+)/.exec(document.cookie)?.[1]
  if (appealCookie) {
    document.cookie = 'banding=; Max-Age=0; Path=/'
    const msg = /(?:^|;\s*)blokir=([^;]+)/.exec(document.cookie)?.[1]
    if (!state.user) askAppeal(decodeURIComponent(msg || ''), appealCookie)
  }
  const blocked = /(?:^|;\s*)blokir=([^;]+)/.exec(document.cookie)?.[1]
  if (blocked) {
    document.cookie = 'blokir=; Max-Age=0; Path=/'
    if (!state.user) toast.error(decodeURIComponent(blocked), 15000)
  }
  if (!state.user && new URLSearchParams(location.search).get('discord') === 'gagal') toast.error('Login Discord gagal. Coba lagi.')
}

// Login dari popup pengecek: kembali ke pencarian tadi (berlaku 15 menit, sekali pakai)
function resumeSearch(key = 'next-cek') {
  try {
    const next = JSON.parse(sessionStorage.getItem(key))
    sessionStorage.removeItem(key)
    if (!next?.q || Date.now() - next.t > 900000) return false
    location.replace('/?u=' + encodeURIComponent(next.q))
    return true
  } catch { return false }
}

// ---------- Belum masuk: Masuk / Daftar ----------
// Daftar hanya lewat Discord. Form username + password hanya untuk akun yang sudah ada.
function renderGuest(mode) {
  document.body.classList.remove('dash')
  const isLogin = mode === 'login'
  const ref = new URLSearchParams(location.search).get('ref')
  const discordBtn = (text) => el('a', { className: 'dc-btn', href: '/api/discord' + (ref ? '?ref=' + encodeURIComponent(ref) : ''), textContent: text })
  const swap = el('p', { className: 'switch' }, isLogin ? 'Belum punya akun? ' : 'Sudah punya akun? ', el('button', { type: 'button', className: 'linkbtn', textContent: isLogin ? 'Daftar Sekarang ›' : 'Login ›', onclick: () => renderGuest(isLogin ? 'register' : 'login') }))

  if (!isLogin) {
    shell('Daftar', 'Buat akun gratis dengan Discord. Khusus pengguna 16+.',
      ...(state.discordLogin
        ? [discordBtn('Daftar dengan Discord'), el('p', { className: 'muted fine', textContent: 'Satu orang satu akun. Dengan lanjut, kamu menyatakan berusia 16 tahun ke atas.' })]
        : [el('p', { className: 'muted', textContent: 'Pendaftaran sedang tidak tersedia. Coba lagi nanti.' })]),
      swap)
    return
  }

  const user = el('input', { name: 'username', placeholder: 'Username', 'ariaLabel': 'Username', autocomplete: 'username', maxLength: 20, required: true, spellcheck: false, autocapitalize: 'none' })
  const pass = el('input', { name: 'password', type: 'password', placeholder: 'Password', ariaLabel: 'Password', autocomplete: 'current-password', maxLength: 72, required: true })
  const eye = el('button', { type: 'button', className: 'eye', textContent: 'Lihat', onclick: () => { const hide = pass.type === 'text'; pass.type = hide ? 'password' : 'text'; eye.textContent = hide ? 'Lihat' : 'Tutup' } })
  const btn = el('button', { className: 'go', textContent: 'Login Sekarang' })
  const remember = checkRow('Ingat Saya', true)
  const forgot = el('button', { type: 'button', className: 'linkbtn', textContent: 'Lupa Password?', onclick: () => renderForgot() })
  const form = el('form', {}, el('div', { className: 'field' }, user), el('div', { className: 'field' }, pass, eye), el('div', { className: 'acct-row' }, remember, forgot), btn)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(btn, 'Masuk…', async () => {
      await must(await post('login', { username: user.value, password: pass.value, remember: remember.input.checked }))
      await load()
    })
  })
  const discord = state.discordLogin ? [el('p', { className: 'or', textContent: 'atau masuk dengan' }), discordBtn('Login dengan Discord')] : []
  shell('Login', 'Masuk untuk mengakses dashboard dan fitur lainnya', form, ...discord, swap)
  user.focus({ preventScroll: true })
}

function shell(title, sub, ...content) {
  document.body.classList.add('auth')
  const feature = (icon, text) => el('li', {}, el('i', { textContent: icon }), text)
  app.replaceChildren(
    el('div', { className: 'welcome' },
      el('a', { className: 'auth-brand', href: '/' }, el('b', { textContent: 'ROBLOX CHECKER' }), el('small', { textContent: 'by Ferrsyz' })),
      el('img', { src: '/login-art.webp', alt: '' }),
      el('h2', {}, 'Selamat Datang di ', el('em', { textContent: 'Roblox Checker!' })),
      el('p', { textContent: 'Cek informasi akun Roblox dengan cepat dan mudah. Dapatkan detail akun hanya dalam hitungan detik!' }),
      el('ul', {}, feature('⚡', 'Real-Time Results'), feature('🛡️', 'Aman & Terpercaya'), feature('🚀', 'Proses Cepat'), feature('🎧', 'Support 24/7'))),
    el('div', { className: 'auth-card' },
      el('h1', {}, title + ' ', el('em', { textContent: 'Akun' })), el('p', { className: 'muted', textContent: sub }), ...content))
}

// ---------- Lupa password: akun tidak punya email, jadi lewat bio Roblox atau DM Discord ----------
function renderForgot(method = state.mailReady ? 'email' : 'roblox') {
  const tab = (label, m) => el('button', { type: 'button', textContent: label, onclick: () => renderForgot(m) })
  const tabs = el('nav', {}, ...(state.mailReady ? [tab('Lewat email', 'email')] : []), tab('Lewat bio Roblox', 'roblox'), ...(state.discordBot ? [tab('Lewat Discord', 'discord')] : []))
  const order = [...(state.mailReady ? ['email'] : []), 'roblox', 'discord']
  tabs.children[order.indexOf(method)]?.setAttribute('aria-pressed', 'true')
  const back = el('button', { type: 'button', className: 'linkbtn', textContent: '← Kembali ke Masuk', onclick: () => renderGuest('login') })
  const user = el('input', { name: 'username', placeholder: 'Username akun ini', autocomplete: 'username', maxLength: 20, required: true, spellcheck: false, autocapitalize: 'none' })
  const rb = el('input', { placeholder: 'Username Roblox yang tertaut', maxLength: 20, required: true, spellcheck: false, autocapitalize: 'none' })
  const btn = el('button', { textContent: { roblox: 'Minta kode', discord: 'Kirim kode ke DM', email: 'Kirim kode ke email' }[method] })
  const form = el('form', {}, user, ...(method === 'roblox' ? [rb] : []), btn)
  const note = el('p', { className: 'muted fine', textContent: method === 'roblox'
    ? 'Hanya untuk akun yang username Robloxnya sudah diverifikasi. Kamu akan menempel kode di bio Roblox untuk membuktikan akun ini milikmu.'
    : method === 'email' ? 'Kode 6 digit dikirim ke email yang sudah diverifikasi di akun ini.'
    : 'Hanya untuk akun yang sudah menautkan Discord. Kode 6 digit dikirim lewat DM dari bot.' })
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(btn, 'Memproses…', async () => {
      const d = await must(await post('forgot', { username: user.value, method, roblox: rb.value }))
      renderForgotStep(method, user.value.trim().toLowerCase(), d.code)
      if (method === 'email') toast.ok('Jika akun ini punya email terverifikasi, kode sudah dikirim.', 6000)
      if (method === 'discord') toast.ok('Jika akun ini punya Discord tertaut, kode sudah dikirim ke DM.', 6000)
    })
  })
  shell('Lupa', 'Atur ulang password', tabs, form, note, el('p', { className: 'muted fine' }, back))
  user.focus()
}

function renderForgotStep(method, name, code) {
  const pass = el('input', { type: 'password', placeholder: 'Password baru (min. 6 karakter)', autocomplete: 'new-password', maxLength: 72, required: true })
  const dcCode = el('input', { placeholder: 'Kode 6 digit', inputMode: 'numeric', maxLength: 6, required: true, autocomplete: 'one-time-code' })
  const btn = el('button', { textContent: 'Atur password baru' })
  const form = el('form', {}, ...(method !== 'roblox' ? [dcCode] : []), pass, btn)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(btn, 'Memeriksa…', async () => {
      await must(await post('reset', { username: name, password: pass.value, code: dcCode.value }))
      await load()
      toast.ok('Password diperbarui dan kamu sudah masuk.')
    })
  })
  const intro = method === 'roblox'
    ? [el('p', { className: 'muted', textContent: 'Tempel kode ini di Bio akun Roblox-mu, simpan, lalu isi password baru:' }), codeBox(code),
       el('p', { className: 'muted fine' }, extLink('https://www.roblox.com/my/account#!/info', 'Buka pengaturan Roblox'), '. Kode berlaku 15 menit dan boleh dihapus dari bio setelah berhasil.')]
    : [el('p', { className: 'muted', textContent: `Masukkan kode dari ${method === 'email' ? 'email (cek juga Spam)' : 'DM Discord'} dan password barumu. Kode berlaku 10 menit.` })]
  shell('Lupa', 'Atur ulang password', ...intro, form, el('p', { className: 'muted fine' }, el('button', { type: 'button', className: 'linkbtn', textContent: '← Mulai ulang', onclick: () => renderForgot(method) })))
}

// ---------- Sudah masuk: profil ----------
function renderMember() {
  const u = state.user
  const head = el('section', { className: 'box' },
    el('div', { className: 'acct-row' },
      el('div', {},
        el('h2', { textContent: u.name }),
        el('span', { className: u.premium ? 'pill pill-on' : 'pill', textContent: u.owner ? 'Premium · Owner' : u.permanent ? 'Premium · Permanen' : u.premium ? `Premium s/d ${dateOnly(u.premiumUntil)}` : 'Gratis' })),
      el('button', { className: 'ghost', textContent: 'Keluar', onclick: async () => { await post('logout').catch(() => {}); await load() } })))

  const stalkBox = el('section', { className: 'box', id: 'stalk-box' })
  const help = el('section', { className: 'box acct-row' },
    el('div', {}, el('h3', { textContent: 'Ada kendala pembayaran?' }), el('span', { className: 'muted fine', textContent: 'Premium belum aktif atau lupa menulis kode? Kirim bukti bayar ke owner.' })),
    el('a', { className: 'ghost help-btn', href: OWNER_DISCORD, target: '_blank', rel: 'noopener', textContent: 'Chat owner di Discord' }))
  renderDashboard(u, head, stalkBox, help)
  renderStalks(stalkBox)
}

let tab = { '#premium': 'premium', '#atur': 'atur', '#bonus': 'bonus' }[location.hash] || 'profil'
function renderDashboard(u, head, stalkBox, help) {
  document.body.classList.remove('auth')
  document.body.classList.add('dash')
  
  const panes = {
    profil: el('div', {}, el('p', { className: 'box muted', textContent: u.roblox ? 'Memuat profil…' : 'Pasang username Roblox di menu Pengaturan untuk menampilkan profilmu.' })),
    stalk: el('div', {}, stalkBox),
    premium: el('div', {}, ...[premiumNotice(u), u.owner ? null : premiumBox(u), u.premium ? apiCard() : card('API developer (Premium)', sample('GET data akun Roblox pakai kunci API-mu', 'Bisa dibatasi dengan whitelist IP')), help].filter(Boolean)),
    atur: el('div', {}, head, emailBox(u), u.discord && !u.roblox?.verified ? el('section', { className: 'box' }, el('h3', { textContent: 'ID Discord kamu' }), el('p', { textContent: `${u.discord.id} (tertaut ✓)` })) : null, robloxBox(u), ...(u.roblox?.verified ? [notifyBox(u)] : []), securityBox(u)),
  }
  panes.favorit = el('div', {}, favCard(u), watchCard(u), bulkCard(u), historyCard())
  panes.bonus = el('div', {}, bonusCard(u), testiCard())
  // Email wajib: selama belum ada, dashboard dibuka di Pengaturan
  if (state.mailReady && !u.email) tab = 'atur'
  const names = { profil: 'Profil', stalk: 'Stalk', favorit: 'Favorit', premium: 'Premium', bonus: 'Kode Redeem', atur: 'Pengaturan' }
  const buttons = []
  const show = (k) => {
    tab = k
    for (const key in panes) panes[key].hidden = key !== k
    buttons.forEach((n) => n.setAttribute('aria-pressed', String(n.dataset.tab === k)))
  }
  const btn = (k) => { const n = el('button', { type: 'button', textContent: names[k] + (k === 'stalk' && !state.user.premium ? ' 🔒' : ''), onclick: () => show(k) }); n.dataset.tab = k; buttons.push(n); return n }
  const link = (text, href) => el('a', { href, textContent: text })
  const side = el('aside', { className: 'side' },
    el('a', { className: 'side-brand', href: '/' }, el('img', { src: '/icon-192.png', alt: '' }), el('span', {}, el('b', { textContent: 'Roblox Checker' }), el('small', { textContent: 'by Ferrsyz' }))),
    el('nav', {}, btn('profil'), link('Cek Akun', '/'), link('Pengumuman', '/#pengumuman'), link('FAQ', '/privasi'), link('Discord', 'https://discord.gg/NE3Pnd8Qed'), link('Bantuan', '/support')),
    el('p', { className: 'side-status', textContent: 'Server online' }))
  const hero = el('div', {}, heroCard({ name: u.roblox?.name || u.name, displayName: u.roblox?.name || u.name }))
  const tabs = el('div', { className: 'tabs' }, ...Object.keys(names).map(btn))
  app.replaceChildren(side, el('div', { className: 'dash-main' }, ...[hero, onboarding(u, show), redeemNotice(show), tabs].filter(Boolean), ...Object.values(panes)))
  show(tab)
  if (u.roblox) loadProfile(u, hero, panes)
}

// Panduan 3 langkah untuk akun baru. Hilang sendiri setelah semuanya selesai.
function onboarding(u, show) {
  if (u.owner) return null
  const open = () => { show('atur'); document.querySelector('.tabs')?.scrollIntoView({ behavior: 'smooth' }) }
  const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick })

  const claim = button('Klaim trial 3 hari', () => run(claim, 'Mengaktifkan trial…', async () => {
    await must(await post('trial'))
    await load()
    toast.ok('Trial Premium 3 hari aktif! 🎉')
  }))
  const steps = [
    { title: 'Verifikasi akun Roblox', note: 'Tempel kode di bio untuk membuktikan akun itu milikmu.', done: u.roblox?.verified === true, action: () => button('Verifikasi', open) },
    // Langkah Discord dilewati kalau bot belum diatur di server
    (state.discordBot || u.discord) && { title: 'Tautkan Discord', note: 'Supaya bisa menerima DM dari bot.', done: Boolean(u.discord), action: () => u.roblox?.verified && button('Tautkan', open) },
    // Sudah Premium atau sudah pernah trial = langkah ini selesai
    { title: 'Klaim trial Premium', note: 'Gratis 3 hari, satu kali per akun.', done: u.premium || u.trial?.used === true, action: () => u.trial?.available && claim },
  ].filter(Boolean)

  const done = steps.filter((s) => s.done).length
  if (done === steps.length) return null
  const current = steps.find((s) => !s.done)
  return el('section', { className: 'box onboard' },
    el('h3', { textContent: `Mulai di sini (${done} dari ${steps.length} selesai)` }),
    el('ol', {}, ...steps.map((s) => el('li', { className: s.done ? 'done' : s === current ? 'current' : '' },
      el('div', {}, el('b', { textContent: (s.done ? '✓ ' : '') + s.title }), el('span', { className: 'muted fine', textContent: s.note })),
      // Trial tetap bisa diklaim walau Discord belum ditautkan
      !s.done && (s === current || s === steps.at(-1)) && s.action()))))
}

// Alert saat ada kode redeem aktif. Kodenya hanya dibagikan di server Discord.
function redeemNotice(show) {
  if (!state.redeemActive) return null
  const box = el('section', { className: 'box notice acct-row' },
    el('span', { textContent: '🎁 Ada kode redeem Premium yang masih aktif! Join server Discord kami untuk mendapatkan kodenya.' }),
    el('div', { className: 'acct-row' },
      el('a', { className: 'ghost help-btn', href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener', textContent: 'Join Discord' }),
      el('button', { type: 'button', textContent: 'Masukkan kode', onclick: () => show('bonus') })))
  box.setAttribute('role', 'alert')
  return box
}

// Verifikasi kepemilikan: kode unik ditempel di bio Roblox, server membacanya sebelum username disimpan
let pending = null // { name, id, code, until }

function robloxBox(u) {
  const rb = u.roblox
  const box = el('section', { className: 'box' }, el('h3', { textContent: 'Username Roblox' }))
  if (pending) {
    const verify = el('button', { type: 'button', className: 'primary', textContent: 'Saya sudah menempel, verifikasi' })
    verify.addEventListener('click', () => run(verify, 'Memeriksa bio Roblox…', async () => {
      try {
        await must(await post('roblox-verify'))
      } catch (e) {
        if (/kedaluwarsa/i.test(e.message)) { pending = null; renderMember() }
        throw e
      }
      pending = null
      if (resumeSearch('verify-cek')) return // datang dari popup pengecek: lanjutkan pencarian tadi
      await load()
      toast.ok('Akun Roblox terverifikasi ✓')
    }))
    box.append(
      el('p', {}, 'Buktikan akun ', el('b', { textContent: pending.name }), ' milik kamu:'),
      el('ol', { className: 'steps' },
        el('li', {}, el('span', {}, 'Salin kode ini:'), codeBox(pending.code)),
        el('li', {}, el('span', {}, 'Buka ', extLink('https://www.roblox.com/my/account#!/info', 'pengaturan Roblox'), ', tempel kode di kolom Bio (boleh bersama teks lain), lalu simpan.')),
        el('li', {}, el('span', { textContent: 'Kembali ke sini dan klik tombol verifikasi.' }))),
      el('div', { className: 'acct-row' }, verify, el('button', { type: 'button', className: 'ghost', textContent: 'Batal', onclick: () => { pending = null; renderMember() } })),
      el('p', { className: 'muted fine', textContent: 'Kode berlaku 15 menit. Setelah berhasil, kode di bio boleh dihapus.' }))
    return box
  }

  if (rb) box.append(el('div', { className: 'acct-row' }, el('strong', { textContent: rb.name }),
    el('span', { className: rb.verified ? 'pill pill-on' : 'pill warn', textContent: rb.verified ? '✓ Terverifikasi' : 'Belum diverifikasi' })))
  box.append(el('p', { className: 'muted fine', textContent: !rb
    ? 'Akun Roblox yang ingin kamu pantau. Kamu akan diminta menempel kode di bio Roblox untuk membuktikan akun itu milikmu. Satu username Roblox hanya bisa dipasang di satu akun.'
    : rb.verified
      ? 'Bisa diganti 7 hari sekali; hitungan dimulai sejak username disimpan. Mengganti username butuh verifikasi bio lagi.'
      : 'Tautan ini dibuat sebelum ada verifikasi. Verifikasi dulu supaya catatan stalk hanya bisa dilihat pemilik asli; tanpa itu, orang lain yang berhasil memverifikasi akun Roblox yang sama akan mengambil alih username ini.' }))

  const input = el('input', { value: rb?.name || '', placeholder: 'Username Roblox', maxLength: 20, spellcheck: false, autocapitalize: 'none', 'aria-label': 'Username Roblox' })
  const btn = el('button', { textContent: !rb ? 'Lanjut' : rb.verified ? 'Ganti' : 'Verifikasi' })
  const form = el('form', { className: 'inline' }, input, btn)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(btn, 'Memeriksa akun Roblox…', async () => {
      const d = await must(await post('roblox', { roblox: input.value }))
      if (d.pending) { pending = { ...d.pending, until: Date.now() + d.pending.ttl * 1000 }; renderMember() }
      else await load()
    })
  })
  box.append(form)
  return box
}

async function renderStalks(box) {
  const u = state.user
  const title = el('h3', { textContent: 'Siapa yang men-stalk akunmu 👀' })
  if (!u.roblox) {
    box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Simpan username Roblox dulu di atas untuk mulai mencatat.' }))
    return
  }
  if (!u.roblox.verified) {
    box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Verifikasi kepemilikan akun Roblox di atas dulu. Catatan stalk hanya ditampilkan ke pemilik yang terbukti.' }))
    return
  }
  if (!u.premium) {
    const teaser = el('p', { className: 'teaser' })
    box.replaceChildren(title, teaser, lockedPreview(), ...[trialBox(u)].filter(Boolean), payBox())
    api('/api/auth?action=stalks').then((r) => r.json()).then((d) => {
      if (d.week > 0) teaser.textContent = `👀 ${num(d.week)} kali akunmu dicek minggu ini. Buka Premium untuk lihat kapan dan dari mana.`
      else if (d.count > 0) teaser.textContent = `👀 Akunmu sudah dicek ${num(d.count)} kali.`
    }).catch(() => {})
    return
  }

  box.replaceChildren(title, el('p', { className: 'muted', textContent: 'Memuat…' }))
  const draw = async () => {
    try {
      const r = await api('/api/auth?action=stalks')
      const d = await r.json()
      if (r.status === 402 || r.status === 403) return load() // Premium habis atau belum terverifikasi
      if (!r.ok) throw new Error(d.error)
      box.replaceChildren(title, stalkTable(d))
    } catch (e) { toast.error(netError(e)) }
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

const longDate = (d) => d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const card = (title, ...c) => el('section', { className: 'box' }, el('h3', { textContent: title }), ...c)

function heroCard(d) {
  const created = d.created ? new Date(d.created) : null
  const state = d.banned ? 'Diblokir' : d.presence == null ? null : d.presence === 0 ? 'Offline' : 'Online'
  return el('section', { className: 'hero-card' },
    el('div', { className: 'ava' }, safeImg(d.avatar) && el('img', { src: d.avatar, alt: `Avatar ${d.name}` })),
    el('div', { className: 'who' },
      el('h2', { textContent: d.displayName + (d.verified ? ' ✓' : '') }),
      el('p', { textContent: '@' + d.name }),
      state && el('span', { className: state === 'Online' ? 'pill pill-on' : 'pill', textContent: state }),
      d.id && el('p', { className: 'muted fine', textContent: `User ID: ${d.id}` })),
    created && el('div', { className: 'joined' }, el('small', { textContent: 'Tanggal gabung' }), el('strong', { textContent: longDate(created) }), el('small', { textContent: accountAge(created) })))
}

async function loadProfile(u, hero, panes) {
  try {
    const r = await api('/api/user?' + new URLSearchParams({ id: u.roblox.id, self: '1' }))
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    const created = new Date(d.created)
    const stat = (label, value, cls) => el('div', { className: 'box stat ' + cls }, el('strong', { textContent: num(value) }), el('span', { textContent: label }))
    const rows = [['Username', d.name], ['User ID', String(d.id)], ['Akun dibuat', longDate(created)], ['Lokasi', d.locale && localeName(d.locale)], ['Tipe avatar', d.avatarType], ['Grup utama', d.primary], ['Terverifikasi di situs', u.roblox.verified ? 'Ya' : 'Belum'],
      ['Nama sebelumnya', d.history == null ? (d.banned ? 'Tidak tersedia (akun dibanned).' : 'Tidak dapat dimuat.') : d.history.join(', ') || 'Tidak ada'],
      ['Status', presenceText(d)]]
    hero.replaceChildren(heroCard(d))
    panes.profil.replaceChildren(
      el('div', { className: 'kpi3' }, stat('Teman', d.friends, 'blue'), stat('Pengikut', d.followers, 'purple'), stat('Mengikuti', d.following, 'green')),
      card('Informasi akun',
        el('p', { className: 'muted fine', textContent: 'Tentang saya' }),
        el('p', { className: 'bio', textContent: d.description || 'Bio kosong atau tidak tersedia.' }),
        el('dl', { className: 'facts' }, ...rows.filter(([, v]) => v).map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', {}, v)))),
        el('a', { href: `https://www.roblox.com/users/${d.id}/profile`, target: '_blank', rel: 'noopener', textContent: 'Buka di Roblox' })))
  } catch (e) {
    panes.profil.replaceChildren(card('Profil gagal dimuat', el('p', { className: 'muted', textContent: netError(e) }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Coba lagi', onclick: () => loadProfile(u, hero, panes) })))
  }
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
    el('div', {}, el('strong', { textContent: d.owner || d.premiumUntil >= 1e14 ? 'Selamanya' : dateOnly(d.premiumUntil) }), el('span', { textContent: 'Premium sampai' })))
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
  return el('div', {}, kpis, insights(d.items), filters, count, ipBox, result,
    el('p', { className: 'muted fine', textContent: 'IP ditampilkan sebagian dan lokasi hanya perkiraan tingkat kota, demi privasi pengunjung. Catatan disimpan 30 hari.' }))
}

// Pratinjau terkunci: hanya garis kosong yang diburamkan, bukan data asli
// Contoh isi fitur terkunci, semua datanya karangan
function sample(...lines) {
  return el('details', { className: 'sample' }, el('summary', { textContent: '🔒 Lihat contoh' }),
    ...lines.map((t) => el('p', { textContent: t })),
    el('p', { className: 'muted fine' }, 'Ini hanya contoh. ', el('a', { href: '#premium', textContent: 'Buka dengan Premium', onclick: () => document.querySelector('[data-tab="premium"]')?.click() })))
}

// Perbandingan paket di atas tombol beli
function compareTable() {
  const rows = [
    ['Cek akun', 'Terbatas per bulan', 'Tanpa batas'],
    ['Username lama', '1, disamarkan', 'Semua'],
    ['Daftar teman', '6 pertama', 'Semua + cari'],
    ['Stalk', 'Jumlah saja', 'Waktu, lokasi, perangkat'],
    ['Notifikasi stalk', '🔒', '✓'],
    ['Pantau akun', '🔒', '5 akun'],
    ['Cek banyak', '🔒', '20 sekaligus'],
    ['API developer', '🔒', '✓'],
  ]
  return el('div', { className: 'table-wrap compare' }, el('table', {},
    el('thead', {}, el('tr', {}, ...['Fitur', 'Gratis', 'Premium'].map((t) => el('th', { textContent: t })))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((t) => el('td', { textContent: t })))))))
}

function lockedPreview() {
  return el('div', { className: 'locked' },
    el('div', { className: 'ghosts', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')),
    el('div', { className: 'veil' },
      el('strong', { textContent: '🔒 Fitur Premium' }),
      el('span', { className: 'muted', textContent: `Lihat jumlah stalk, IP (sebagian), lokasi, jam, dan perangkat — ${rupiah(state.price)}/bulan.` })))
}

// Trial gratis 3 hari, 1x per akun
function trialBox(u) {
  if (!u.trial?.available) return null
  const btn = el('button', { type: 'button', className: 'primary', textContent: 'Klaim trial Premium 3 hari' })
  btn.addEventListener('click', () => run(btn, 'Mengaktifkan trial…', async () => {
    await must(await post('trial'))
    await load()
    toast.ok('Trial Premium 3 hari aktif! 🎉')
  }))
  return el('div', { className: 'paybox' },
    el('h3', { textContent: '🎁 Coba Premium gratis 3 hari' }),
    el('p', { className: 'muted fine', textContent: 'Satu kali per akun, tanpa bayar dan tanpa kartu. Semua fitur Premium terbuka selama 3 hari.' }),
    btn)
}

// Angka hemat dihitung dari harga di api/_paket.js, jadi ikut berubah kalau harga diganti
// Kartu paket sekaligus jadi pilihan; pilihannya tetap tersimpan saat halaman digambar ulang
let chosenPlan = 'minggu'
function planCards(onPick) {
  const plans = state.plans || []
  const get = (key) => plans.find((p) => p.key === key)
  const week = get('minggu'), month = get('bulan'), year = get('tahun')
  const perDay = (p) => p.price / p.days
  const off = (price, normal) => Math.round((1 - price / normal) * 100)
  const promo = (p) => {
    if (p === year && month && perDay(year) < perDay(month)) {
      return { badge: '🔥 Termurah per hari', deal: `Hemat ${off(year.price, month.price * 12)}% (${rupiah(month.price * 12 - year.price)}) dibanding bayar bulanan 12×` }
    }
    if (p === month && week && perDay(month) < perDay(week)) {
      return { badge: '⭐ Pas buat rutin', deal: `Hemat ${off(perDay(month), perDay(week))}% per hari dibanding mingguan` }
    }
    if (p === week) return { badge: '👀 Coba dulu', deal: 'Modal paling kecil untuk mulai' }
    return {}
  }
  const cards = [...plans].reverse().map((p) => {
    const { badge, deal } = promo(p)
    const card = el('button', { type: 'button', className: 'plan', onclick: () => pick(p.key) },
      ...(badge ? [el('em', { textContent: badge })] : []),
      el('span', { textContent: p.label }), el('strong', { textContent: rupiah(p.price) }),
      el('small', { textContent: `${p.days} hari · ±${rupiah(Math.round(perDay(p)))}/hari` }),
      ...(deal ? [el('small', { className: 'deal', textContent: deal })] : []))
    return card
  })
  const list = [...plans].reverse()
  const pick = (key) => {
    chosenPlan = key
    cards.forEach((c, i) => c.setAttribute('aria-pressed', String(list[i].key === key)))
    onPick?.(list[i(key)])
  }
  const i = (key) => list.findIndex((p) => p.key === key)
  if (list.length) pick(i(chosenPlan) >= 0 ? chosenPlan : list[0].key)
  return el('div', { className: 'plans' }, ...cards)
}

function payBox() {
  if (!state.payReady) return el('div', { className: 'paybox' }, compareTable(), planCards(),
    el('p', { className: 'muted' }, 'Pembayaran belum diaktifkan di server. ', ownerLink()))

  const text = (label, props) => {
    const input = el('input', props)
    return Object.assign(el('label', {}, label, input), { input })
  }
  const email = text('Email (untuk data pembayaran Tako)', { type: 'email', autocomplete: 'email', maxLength: 100, placeholder: 'kamu@email.com' })
  const gift = text('Hadiahkan ke (opsional)', { type: 'text', maxLength: 21, placeholder: 'username akun website', autocapitalize: 'none' })

  const pay = el('button', { type: 'button', className: 'paybtn', textContent: 'Bayar via QRIS' })
  const plans = planCards((p) => { if (p) pay.textContent = `Bayar ${rupiah(p.price)} via QRIS` })
  pay.addEventListener('click', () => run(pay, 'Membuat pembayaran…', async () => {
    const d = await must(await api('/api/tako?action=create', { method: 'POST', body: JSON.stringify({ plan: chosenPlan, method: 'qris', email: email.input.value, gift: gift.input.value }) }))
    startPolling()
    location.href = d.paymentUrl // tab yang sama, supaya tidak diblokir sebagai popup
  }))
  const check = el('button', { type: 'button', className: 'ghost', textContent: 'Sudah bayar? Cek status' })
  check.addEventListener('click', async () => {
    check.disabled = true
    if (!(await checkPayment())) toast.info('Pembayaran belum terdeteksi. Tunggu sebentar lalu cek lagi.', 5000)
    check.disabled = false
  })

  return el('div', { className: 'paybox' },
    el('p', { className: 'pitch' }, el('b', { textContent: 'Penasaran siapa yang cek akunmu? ' }), 'Buka semuanya dengan Premium. Makin panjang paketnya, makin murah per harinya.'),
    compareTable(),
    plans,
    email, gift,
    el('div', { className: 'payact' }, pay, check),
    el('p', { className: 'muted fine' }, 'Premium aktif otomatis setelah pembayaran berhasil. Belum aktif? ', ownerLink(), ' dengan bukti bayar.'))
}

// true bila ada pembayaran yang baru saja mengaktifkan Premium (milik sendiri atau hadiah)
async function checkPayment() {
  try {
    const d = await must(await api('/api/tako?action=check', { method: 'POST', body: '{}' }))
    if (!d.activated) return false
    clearTimers()
    await load()
    toast.ok('Pembayaran diterima, Premium aktif! 🎉')
    return true
  } catch (e) { console.error(netError(e)); return false }
}

// Setelah tombol bayar diklik, cek status tiap 10 detik (maksimal 10 menit)
function startPolling() {
  clearTimers()
  const stop = Date.now() + 600000
  timers.push(setInterval(() => (Date.now() > stop ? clearTimers() : checkPayment()), 10000))
}

// ---------- Ringkasan & grafik stalk (dihitung dari catatan yang sudah ada) ----------
const NS = 'http://www.w3.org/2000/svg'
function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
  if (text != null) n.textContent = text
  return n
}
const pad2 = (n) => String(n).padStart(2, '0')
const wibDay = (t) => new Date(t + 7 * 3600e3).toISOString().slice(0, 10)
const shortDay = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1)

function barChart({ values, labels, titles, label, every = 1, peak = false }) {
  const W = 640, H = 190, L = 34, R = 8, T = 10, B = 26
  const top = Math.max(2, Math.ceil(Math.max(...values, 1) / 2) * 2)
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const slot = (W - L - R) / values.length, bw = Math.max(3, slot * 0.7)
  const max = Math.max(...values)
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label })
  for (const v of [0, top / 2, top])
    s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, num(Math.round(v))))
  values.forEach((n, i) => {
    const x = L + slot * i + (slot - bw) / 2
    const bar = svg('rect', { x, y: y(n), width: bw, height: Math.max(0, y(0) - y(n)), rx: 3, class: peak && n === max && n > 0 ? 'bar peak' : 'bar' })
    bar.append(svg('title', {}, titles[i]))
    s.append(bar)
    if (i % every === 0) s.append(svg('text', { x: x + bw / 2, y: H - 8, class: 'tick', 'text-anchor': 'middle' }, labels[i]))
  })
  return s
}

let chartDays = 14
function insights(items) {
  const now = Date.now()
  const perDay = new Map(), city = new Map(), dev = new Map(), who = new Map()
  const hours = Array(24).fill(0)
  for (const v of items) {
    bump(perDay, wibDay(v.t))
    hours[new Date(v.t + 7 * 3600e3).getUTCHours()]++
    bump(city, [v.city, countryName(v.country)].filter(Boolean).join(', ') || 'Tidak diketahui')
    bump(dev, v.device || 'Tidak diketahui')
    bump(who, `${v.ip} · ${v.device}`)
  }
  const repeat = [...who].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])
  const peakH = hours.indexOf(Math.max(...hours))
  const kpi = (value, label) => el('div', {}, el('strong', { textContent: value }), el('span', { textContent: label }))
  const kpis = el('div', { className: 'kpis' },
    kpi(num(perDay.get(wibDay(now)) || 0), 'Hari ini'),
    kpi(num(items.filter((v) => v.t >= now - 7 * 86400e3).length), '7 hari terakhir'),
    kpi(`${pad2(peakH)}.00–${pad2((peakH + 1) % 24)}.00`, 'Jam tersibuk (WIB)'),
    kpi(num(repeat.length), 'Pengunjung berulang'))

  // Grafik harian dengan pilihan 7 / 14 / 30 hari
  const dayChart = el('div', {})
  const navBtns = [7, 14, 30].map((n) => el('button', { type: 'button', textContent: `${n} hari`, onclick: () => { chartDays = n; drawDays() } }))
  const drawDays = () => {
    navBtns.forEach((b, i) => b.setAttribute('aria-pressed', String([7, 14, 30][i] === chartDays)))
    const days = Array.from({ length: chartDays }, (_, i) => wibDay(now - (chartDays - 1 - i) * 86400e3))
    dayChart.replaceChildren(barChart({
      values: days.map((d) => perDay.get(d) || 0), labels: days.map(shortDay), every: chartDays <= 7 ? 1 : chartDays <= 14 ? 2 : 4,
      titles: days.map((d) => `${shortDay(d)}: ${num(perDay.get(d) || 0)} stalk`), label: 'Grafik stalk per hari (WIB)',
    }))
  }
  drawDays()
  const panel = (title, ...kids) => el('div', { className: 'panel' }, el('h3', { textContent: title }), ...kids)
  const list = (m, empty = 'Belum ada data.') => {
    const rows = [...m].sort((a, b) => b[1] - a[1]).slice(0, 5)
    return rows.length ? el('ol', {}, ...rows.map(([k, n]) => el('li', {}, el('span', { textContent: k }), el('b', { textContent: `${num(n)}×` })))) : el('p', { className: 'muted fine', textContent: empty })
  }
  const hoursChart = barChart({
    values: hours, labels: hours.map(pad2), every: 3, peak: true,
    titles: hours.map((n, h) => `${pad2(h)}.00–${pad2((h + 1) % 24)}.00 WIB: ${num(n)} stalk`), label: 'Grafik stalk per jam (WIB)',
  })
  const repeatMap = new Map(repeat)
  return el('div', {}, kpis,
    el('div', { className: 'panel' }, el('div', { className: 'bar-head' }, el('h3', { textContent: 'Stalk per hari' }), el('nav', {}, ...navBtns)), dayChart),
    panel('Jam tersibuk (WIB)', hoursChart),
    el('div', { className: 'tops' }, panel('Kota teratas', list(city)), panel('Perangkat teratas', list(dev))),
    panel('Pengunjung berulang', list(repeatMap, 'Belum ada pengunjung yang kembali.'),
      el('p', { className: 'muted fine', textContent: 'Dikenali dari IP sebagian + perangkat yang sama, jadi hanya perkiraan. Dihitung dari catatan terakhir (maks. 300, disimpan 30 hari).' })))
}

// ---------- Notifikasi stalk ke Discord ----------
let dcPending = false

function notifyBox(u) {
  const box = el('section', { className: 'box' }, el('h3', { textContent: 'Notifikasi stalk ke Discord' }))
  if (!u.premium) {
    box.append(el('p', { className: 'muted fine', textContent: 'Dapat pesan di Discord setiap ada yang mengecek akunmu. Khusus Premium.' }),
      sample('🔔 Seseorang baru saja mengecek akunmu', 'Perangkat: Android · Lokasi perkiraan: Bandung'))
    discordLink(box, u)
    return box
  }
  const n = u.notify
  const on = checkRow('Aktifkan notifikasi', n.on)
  const hook = el('input', { type: 'url', placeholder: n.webhook ? 'Webhook tersimpan (tempel yang baru untuk mengganti)' : 'https://discord.com/api/webhooks/…', autocomplete: 'off', spellcheck: false, 'aria-label': 'URL webhook Discord' })
  const dm = checkRow('Kirim juga lewat DM Discord', n.dm)
  dm.input.disabled = !u.discord
  const save = el('button', { type: 'button', textContent: 'Simpan' })
  const test = el('button', { type: 'button', className: 'ghost', textContent: 'Kirim tes' })
  const body = (extra = {}) => ({ on: on.input.checked, dm: dm.input.checked, ...(hook.value.trim() && { webhook: hook.value.trim() }), ...extra })
  const send = (btn, msg, extra) => run(btn, msg, async () => { await must(await post('notify', body(extra))); await load(); toast.ok(extra?.test ? 'Pesan tes terkirim ke Discord.' : 'Pengaturan notifikasi tersimpan.') })
  save.addEventListener('click', () => send(save, 'Menyimpan…'))
  test.addEventListener('click', () => send(test, 'Mengirim tes…', { test: true }))
  const clearHook = n.webhook && el('button', { type: 'button', className: 'ghost', textContent: 'Hapus webhook', onclick: (e) => run(e.target, 'Menghapus…', async () => { await must(await post('notify', { on: on.input.checked && n.dm, dm: n.dm, webhook: '' })); await load() }) })

  box.append(
    el('p', { className: 'muted fine', textContent: 'Isi webhook channel Discord-mu (Pengaturan Channel → Integrasi → Webhook) dan/atau tautkan ID Discord untuk DM. Pesan berisi waktu, IP sebagian, lokasi perkiraan, dan perangkat. Maksimal 6 notifikasi per menit.' }),
    on, hook, ...(clearHook ? [clearHook] : []), dm)

  discordLink(box, u)
  box.append(el('div', { className: 'actions' }, save, test))
  return box
}

// Popup video tutorial ID Discord (tombol ?). Ditempel di body supaya tidak ikut hilang saat halaman digambar ulang.
function openIdTutorial() {
  const video = el('video', { controls: true, playsInline: true, preload: 'metadata' })
  const tabs = [['hp', 'HP'], ['pc', 'PC']].map(([key, label]) =>
    el('button', { type: 'button', className: 'ghost', textContent: label, onclick: () => show(key) }))
  const show = (key) => {
    video.src = key === 'hp' ? tutorHp : tutorPc
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(key === ['hp', 'pc'][i])))
  }
  const dialog = el('dialog', { className: 'tutor' },
    el('div', { className: 'tutor-head' }, el('h3', { textContent: 'Cara melihat ID Discord' }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Tutup', onclick: () => dialog.close() })),
    el('div', { className: 'tutor-tabs' }, ...tabs),
    video)
  dialog.addEventListener('close', () => { video.pause(); dialog.remove() })
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close() }) // klik di luar kotak
  show(/android|iphone|ipad|ipod/i.test(navigator.userAgent) ? 'hp' : 'pc')
  document.body.append(dialog)
  dialog.showModal()
}

// Tautan ID Discord: tersedia untuk semua akun (dipakai /akun di bot, reset password, dan DM notifikasi)
function discordLink(box, u) {
  if (!state.discordBot && !u.discord) return
  if (u.discord) {
    box.append(el('p', { className: 'muted fine' }, `Discord tertaut: ${u.discord.id} `,
      el('button', { type: 'button', className: 'linkbtn', textContent: 'Putuskan', onclick: (e) => run(e.target, 'Memutuskan…', async () => { await must(await post('discord-unlink')); await load() }) })))
  } else {
    const id = el('input', { placeholder: 'ID Discord (angka)', inputMode: 'numeric', maxLength: 25, autocomplete: 'off', 'aria-label': 'ID Discord' })
    const code = el('input', { placeholder: 'Kode 6 digit dari DM', inputMode: 'numeric', maxLength: 6, autocomplete: 'one-time-code' })
    const ask = el('button', { type: 'button', className: 'ghost', textContent: dcPending ? 'Kirim ulang kode' : 'Kirim kode ke DM' })
    const ok = el('button', { type: 'button', className: 'ghost', textContent: 'Verifikasi' })
    ask.addEventListener('click', () => run(ask, 'Mengirim kode…', async () => { await must(await post('discord-start', { id: id.value })); dcPending = true; renderMember(); toast.ok('Kode dikirim ke DM Discord-mu.') }))
    ok.addEventListener('click', () => run(ok, 'Memeriksa…', async () => { await must(await post('discord-verify', { code: code.value })); dcPending = false; await load(); toast.ok('Discord tertaut ✓') }))
    const help = el('button', { type: 'button', className: 'help-badge', textContent: '?', title: 'Cara melihat ID Discord', onclick: openIdTutorial })
    help.setAttribute('aria-label', 'Tutorial cara melihat ID Discord')
    box.append(el('p', { className: 'muted fine id-label' }, 'ID Discord kamu ', help), el('div', { className: 'inline-row' }, id, ask), ...(dcPending ? [el('div', { className: 'inline-row' }, code, ok)] : []),
      el('p', { className: 'muted fine', textContent: 'Untuk DM: kamu harus satu server dengan bot dan mengizinkan DM dari anggota server. ID Discord juga dipakai untuk command /akun di bot dan reset password.' }))
  }
}

// ---------- Pengingat & riwayat Premium ----------
const daysLeft = (u) => Math.ceil((u.premiumUntil - Date.now()) / 86400e3)

function premiumNotice(u) {
  if (u.owner || u.permanent) return null
  let text
  if (u.premium && daysLeft(u) <= 7) text = `Premium kamu berakhir dalam ${Math.max(daysLeft(u), 1)} hari (${dateOnly(u.premiumUntil)}). Perpanjang supaya catatan stalk tidak terkunci.`
  else if (!u.premium && u.premiumUntil > 0) text = `Premium kamu berakhir pada ${dateOnly(u.premiumUntil)}. Perpanjang untuk membuka lagi fitur stalk.`
  else return null
  const go = el('button', { type: 'button', textContent: 'Perpanjang', onclick: () => { const d = document.getElementById('renew'); if (d) d.open = true; (d || document.getElementById('stalk-box'))?.scrollIntoView({ behavior: 'smooth', block: 'center' }) } })
  return el('section', { className: 'box notice acct-row' }, el('span', { textContent: '⏰ ' + text }), go)
}

function premiumBox(u) {
  if (!u.premium && !(u.premiumUntil > 0)) {
    const q = state.quota
    return el('section', { className: 'box' }, el('h3', { textContent: 'Premium: cek tanpa batas' }),
      el('p', { textContent: q && !q.unlimited ? `Paket gratis: sisa ${q.left} dari ${q.limit} cek bulan ini.${q.bonus ? ` Verifikasi akun Roblox di Pengaturan untuk tambah ${q.bonus}x.` : ''}` : '' }),
      el('p', { className: 'muted fine', textContent: 'Premium membuka cek akun tanpa batas, catatan stalk, dan notifikasi Discord.' }),
      checkinButton(),
      ...[trialBox(u)].filter(Boolean), payBox())
  }
  const box = el('section', { className: 'box' }, el('h3', { textContent: 'Premium' }))
  box.append(el('p', { className: u.premium ? '' : 'muted', textContent: u.permanent ? 'Aktif permanen' : u.premium ? `Aktif sampai ${dateOnly(u.premiumUntil)} · sisa ${num(Math.max(daysLeft(u), 0))} hari` : `Berakhir pada ${dateOnly(u.premiumUntil)}` }))
  if (u.premium && !u.permanent) box.append(el('details', { id: 'renew', className: 'fold renew' }, el('summary', { textContent: '⭐ Perpanjang atau hadiahkan Premium' }), payBox()))
  const hist = el('div', {}, el('p', { className: 'muted fine', textContent: 'Memuat riwayat…' }))
  box.append(el('h3', { className: 'sub', textContent: 'Riwayat pembayaran' }), hist)
  api('/api/auth?action=payments').then(must).then((d) => {
    if (!d.items.length) return hist.replaceChildren(el('p', { className: 'muted fine', textContent: 'Belum ada riwayat. Hanya pembayaran sejak fitur ini aktif yang tercatat.' }))
    const PER = 5, pages = Math.ceil(d.items.length / PER)
    const VIA = { owner: 'Manual (owner)', trial: 'Trial gratis', hadiah: 'Hadiah', voucher: 'Kode redeem', referral: 'Bonus ajak teman', saweria: 'Saweria', tako: 'Tako' }
    const show = (page) => {
      const nav = (label, to, off) => el('button', { type: 'button', className: 'ghost', textContent: label, disabled: off, onclick: () => show(to) })
      hist.replaceChildren(
        el('div', { className: 'table-wrap' }, el('table', {},
          el('thead', {}, el('tr', {}, ...['Tanggal', 'Jumlah', 'Durasi', 'Via'].map((h) => el('th', { textContent: h })))),
          el('tbody', {}, ...d.items.slice(page * PER, (page + 1) * PER).map((p) => el('tr', {}, el('td', { textContent: dateOnly(p.t) }), el('td', { textContent: p.amount ? rupiah(p.amount) : '–' }), el('td', { textContent: p.permanent ? 'Permanen' : p.revoked ? 'Dicabut' : p.days ? `+${p.days} hari` : `+${p.months} bulan` }), el('td', { textContent: VIA[p.via] || p.via || '–' })))))),
        pages > 1 ? el('div', { className: 'pager' }, nav('‹ Sebelumnya', page - 1, page === 0), el('span', { className: 'muted fine', textContent: `${page + 1} / ${pages}` }), nav('Berikutnya ›', page + 1, page === pages - 1)) : '')
    }
    show(0)
  }).catch((e) => hist.replaceChildren(el('p', { className: 'muted fine', textContent: netError(e) })))
  return box
}

// ---------- Perangkat yang login (dimuat saat dibuka) ----------
function devicesFold() {
  const list = el('div', {}, el('p', { className: 'muted', textContent: 'Memuat…' }))
  const out = el('button', { type: 'button', className: 'ghost', textContent: 'Keluar dari semua perangkat lain' })
  const fill = async () => {
    try {
      const { items } = await must(await api('/api/auth?action=sessions'))
      list.replaceChildren(...items.map((d) => el('p', {},
        el('b', { textContent: d.device + (d.current ? ' (perangkat ini)' : '') }), el('br'),
        el('span', { className: 'muted fine', textContent: `${d.place} • ${new Date(d.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}` }))))
    } catch (e) { list.replaceChildren(el('p', { className: 'muted', textContent: netError(e) })) }
  }
  out.addEventListener('click', () => run(out, 'Memproses…', async () => {
    await must(await post('sessions-revoke'))
    await fill()
    toast.ok('Perangkat lain sudah keluar.')
  }))
  const fold = el('details', { className: 'fold' }, el('summary', { textContent: 'Perangkat yang login' }), list, out)
  fold.addEventListener('toggle', () => { if (fold.open) fill() })
  return fold
}

// ---------- Keamanan: ganti password & hapus akun ----------
function securityBox(u) {
  const pw = (ph, ac) => el('input', { type: 'password', placeholder: ph, autocomplete: ac, maxLength: 72, required: true })
  const cur = pw('Password saat ini', 'current-password'), next = pw('Password baru (min. 6 karakter)', 'new-password'), again = pw('Ulangi password baru', 'new-password')
  const chBtn = el('button', { textContent: 'Ganti password' })
  const chForm = el('form', {}, cur, next, again, chBtn)
  chForm.addEventListener('submit', (e) => {
    e.preventDefault()
    if (next.value !== again.value) { toast.error('Password baru dan pengulangannya tidak sama.'); return }
    run(chBtn, 'Menyimpan…', async () => {
      await must(await post('password', { current: cur.value, next: next.value }))
      await load()
      toast.ok('Password diganti. Perangkat lain otomatis keluar.')
    })
  })

  if (u.noPass) { cur.required = false; cur.hidden = true; chBtn.textContent = 'Buat password' }
  const box = el('section', { className: 'box' }, el('h3', { textContent: 'Keamanan' }),
    el('details', { className: 'fold' }, el('summary', { textContent: u.noPass ? 'Buat password' : 'Ganti password' }), chForm),
    devicesFold())
  if (u.owner) return box.appendChild(el('p', { className: 'muted fine', textContent: 'Akun owner tidak bisa dihapus dari sini.' })), box

  const dpw = pw('Password', 'current-password')
  const confirm = el('input', { placeholder: 'Ketik HAPUS untuk konfirmasi', autocomplete: 'off', required: true })
  const delBtn = el('button', { className: 'danger', textContent: 'Hapus akun permanen' })
  if (u.noPass) { dpw.required = false; dpw.hidden = true }
  const delForm = el('form', {}, el('p', { className: 'muted fine', textContent: 'Akun, tautan Roblox, Discord, dan sisa Premium akan dihapus permanen dan tidak bisa dikembalikan.' }), dpw, confirm, delBtn)
  delForm.addEventListener('submit', (e) => {
    e.preventDefault()
    if (confirm.value.trim() !== 'HAPUS') { toast.error('Ketik HAPUS (huruf besar) untuk melanjutkan.'); return }
    run(delBtn, 'Menghapus akun…', async () => {
      await must(await post('delete', { password: dpw.value }))
      await load()
      toast.ok('Akunmu sudah dihapus.')
    })
  })
  box.append(el('details', { className: 'fold' }, el('summary', { className: 'danger-text', textContent: 'Hapus akun' }), delForm))
  return box
}

load()

// Akun diblokir (login ditolak): banding dikirim lewat halaman /support
function askAppeal(message, token) {
  try { sessionStorage.setItem('banding', JSON.stringify({ message, token })) } catch {}
  location.href = '/suspended'
}

// Nama tampilan + foto, diambil sekali lalu disimpan selama halaman terbuka
const people = {}
async function loadPeople(names, redraw) {
  if (names.every((n) => people[n.toLowerCase()])) return
  try {
    Object.assign(people, (await must(await api('/api/auth?action=cards'))).items)
    redraw()
  } catch {} // gagal: kartu tetap tampil dengan username saja
}

function personRow(name, button, note = '') {
  const p = people[name.toLowerCase()]
  const user = p?.name || name
  return el('div', { className: 'person' },
    el('a', { href: '/?u=' + encodeURIComponent(user) },
      p?.head ? el('img', { src: p.head, alt: '', width: 52, height: 52 }) : el('i'),
      el('span', {}, el('b', { textContent: p?.displayName || user }), el('small', { textContent: `@${user}${note}` }))),
    button)
}

function checkinButton() {
  const b = el('button', { type: 'button', className: 'ghost', textContent: '📅 Check-in harian (3x = +1 cek)' })
  b.addEventListener('click', () => run(b, 'Memproses…', async () => {
    const d = await must(await post('checkin'))
    state.quota = d.quota
    toast.ok(d.bonus ? `Kuota +1! Sisa ${d.quota.left} cek.` : `Check-in tersimpan. ${d.left}x lagi untuk bonus.`)
  }))
  return b
}

function bulkCard(u) {
  if (!u.premium) return card('Cek banyak (Premium)', el('p', { className: 'muted', textContent: 'Cek sampai 20 username sekaligus dengan Premium.' }),
    sample('contoh_satu: dibuat 2019, 120 teman', 'contoh_dua: dibuat 2021, banned', 'Hasil bisa diunduh sebagai CSV'))
  const input = el('textarea', { rows: 5, placeholder: 'Satu username per baris (maks. 20)', ariaLabel: 'Daftar username' })
  const go = el('button', { type: 'submit', textContent: 'Cek semua' })
  const out = el('div')
  const form = el('form', { className: 'plain' }, input, go)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(go, 'Mengecek…', async () => {
      const { items } = await must(await post('bulk', { names: input.value.split(/[\s,]+/).filter(Boolean) }))
      const rows = [['Username', 'Nama tampilan', 'User ID', 'Dibuat', 'Banned', 'Teman', 'Pengikut'],
        ...items.map((i) => i.found ? [i.name, i.displayName, i.id, i.created?.slice(0, 10), i.banned == null ? '' : i.banned ? 'Ya' : 'Tidak', i.friends, i.followers] : [i.name, 'Tidak ditemukan'])]
      // Awalan ' mencegah nama yang diawali = + - @ dijalankan sebagai rumus di Excel
      const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`
      const csv = '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
      out.replaceChildren(
        el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'cek-akun.csv', textContent: '⬇ Unduh CSV' }),
        el('div', { className: 'table-wrap' }, el('table', {}, el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v) => el('td', { textContent: v ?? '–' }))))))))
    })
  })
  return card('Cek banyak', form, out)
}

function apiCard() {
  return card('API developer',
    el('p', { className: 'muted', textContent: 'Kelola kunci API, whitelist IP, dan baca dokumentasinya.' }),
    el('a', { href: '/docs', textContent: 'Buka halaman API' }))
}

function historyCard() {
  const list = el('div', {}, el('p', { className: 'muted', textContent: 'Memuat…' }))
  const clear = el('button', { type: 'button', className: 'ghost', textContent: 'Hapus riwayat' })
  const empty = () => list.replaceChildren(el('p', { className: 'muted', textContent: 'Belum ada riwayat.' }))
  api('/api/auth?action=history').then(must).then(({ items }) => {
    if (!items.length) return empty()
    list.replaceChildren(...items.map((h) => el('p', {}, el('a', { href: '/?u=' + encodeURIComponent(h.name), textContent: '@' + h.name }),
      el('span', { className: 'muted fine', textContent: ' • ' + new Date(h.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) }))))
  }).catch((e) => list.replaceChildren(el('p', { className: 'muted', textContent: netError(e) })))
  clear.addEventListener('click', () => run(clear, 'Menghapus…', async () => { await must(await post('history-clear')); empty() }))
  return card('Riwayat pencarian', el('p', { className: 'muted fine', textContent: 'Hanya kamu yang bisa melihat ini.' }), list, clear)
}

function testiCard() {
  // Bintang dipilih dengan klik; nilai awal 5
  let value = 5
  const stars = el('div', { className: 'stars', role: 'group', ariaLabel: 'Nilai' })
  const paint = () => [...stars.children].forEach((b, i) => { b.classList.toggle('on', i < value); b.ariaPressed = String(i + 1 === value) })
  for (let n = 1; n <= 5; n++) stars.append(el('button', { type: 'button', textContent: '★', ariaLabel: `${n} bintang`, onclick: () => { value = n; paint() } }))
  paint()
  const text = el('textarea', { rows: 3, minLength: 10, maxLength: 200, required: true, placeholder: 'Ceritakan pengalamanmu (10–200 karakter)', ariaLabel: 'Ulasan' })
  const go = el('button', { type: 'submit', textContent: 'Kirim ulasan' })
  const form = el('form', { className: 'plain' }, stars, text, go)
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    run(go, 'Mengirim…', async () => {
      await must(await post('testimonial', { text: text.value, rating: value }))
      showMine({ text: text.value.trim(), rating: value, approved: false, t: Date.now() })
      toast.ok('Terkirim! Premium 3 hari masuk setelah disetujui owner.')
    })
  })
  const box = card('🎁 Gratis 3 hari Premium', el('p', { textContent: 'Ceritakan pengalamanmu dengan jelas dan jujur. Begitu disetujui, 3 hari Premium langsung masuk ke akunmu.' }), el('p', { className: 'muted fine', textContent: 'Wajib disetujui dulu. Hadiah 1x per akun Roblox.' }), el('p', { className: 'muted fine', textContent: 'Di halaman depan, username-mu disensor di bagian tengah dan foto avatar Roblox-mu ditampilkan.' }), form)
  // Sudah pernah mengulas: form diganti jejak ulasannya
  const showMine = (t) => box.replaceChildren(
    el('h3', { textContent: 'Kamu sudah memberikan ulasan' }),
    el('p', { className: 'my-stars', textContent: '★'.repeat(t.rating) + '☆'.repeat(5 - t.rating), ariaLabel: `${t.rating} dari 5 bintang`, role: 'img' }),
    el('p', { className: 'my-review', textContent: t.text }),
    el('p', { className: 'muted fine', textContent: new Date(t.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) + ' • ' +
      (!t.approved ? 'Menunggu persetujuan owner' : t.bonus ? 'Disetujui, 3 hari Premium sudah masuk' : 'Disetujui') }))
  form.hidden = true // jangan sempat tampil sebelum status ulasan diketahui
  api('/api/auth?action=my-testimonial').then(must).then(({ item }) => { if (item) showMine(item); else form.hidden = false })
    .catch(() => { form.hidden = false }) // gagal memuat: server tetap menolak ulasan ganda
  return box
}

function favCard(u) {
  const list = el('div', {})
  const input = el('input', { placeholder: 'Username Roblox', maxLength: 20 })
  const save = (btn, name, on) => run(btn, 'Menyimpan…', async () => {
    u.favs = (await must(await post('fav', { name, on }))).favs
    input.value = ''
    draw()
    loadPeople(u.favs, draw)
  })
  const draw = () => list.replaceChildren(...(u.favs?.length
    ? u.favs.map((n) => {
      const del = el('button', { type: 'button', className: 'ghost', textContent: 'Hapus' })
      del.addEventListener('click', () => save(del, n, false))
      return personRow(n, del)
    })
    : [el('p', { className: 'muted', textContent: 'Belum ada favorit.' })]))
  const add = el('button', { type: 'button', className: 'ghost', textContent: 'Tambah' })
  add.addEventListener('click', () => save(add, input.value, true))
  draw()
  loadPeople(u.favs || [], draw)
  return card('Akun favorit', el('div', { className: 'acct-row' }, input, add), list)
}

// Satu baris riwayat; tanda format Discord dibuang, isinya dipasang sebagai teks biasa
function logEntry({ t, notes }) {
  const clean = (s) => s.replace(/```\n?|\*\*|<|>/g, '').replace(/\\(.)/g, '$1')
  return el('div', {},
    el('p', { className: 'muted', textContent: new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) }),
    ...notes.map((n) => el('p', { textContent: clean(n), style: 'white-space:pre-wrap;overflow-wrap:anywhere' })))
}

function bonusCard(u) {
  const input = el('input', { placeholder: 'Kode redeem', maxLength: 20 })
  const use = el('button', { type: 'button', className: 'ghost', textContent: 'Pakai' })
  use.addEventListener('click', () => run(use, 'Memeriksa kode…', async () => {
    const d = await must(await post('redeem', { code: input.value }))
    await load() // sekalian memperbarui alert kode redeem
    toast.ok(`Premium bertambah ${d.days} hari.`)
  }))
  const link = `${location.origin}/akun?mode=daftar&ref=${u.name}`
  const copy = el('button', { type: 'button', className: 'ghost', textContent: 'Salin tautan' })
  copy.addEventListener('click', () => navigator.clipboard.writeText(link).then(() => toast.ok('Tautan disalin.'), () => toast.error('Gagal menyalin.')))
  return el('div', {},
    card('Pakai kode redeem',
      el('p', { className: 'muted' }, '🎁 Mau kode redeem Premium gratis? Gabung server Discord kami dan pantau giveaway-nya! ',
        el('a', { href: 'https://discord.gg/NE3Pnd8Qed', target: '_blank', rel: 'noopener', textContent: 'Join Discord ›' })),
      el('div', { className: 'acct-row' }, input, use)),
    card('Ajak teman', el('p', { className: 'muted', textContent: 'Kamu dapat 3 hari Premium saat teman yang daftar lewat tautan ini pertama kali membayar.' }), el('p', { textContent: link }), copy))
}

function emailBox(u) {
  if (!state.mailReady) return null
  const email = el('input', { type: 'email', placeholder: 'Email kamu', value: u.email || '', maxLength: 100, autocomplete: 'email' })
  const pass = u.noPass ? null : el('input', { type: 'password', placeholder: 'Password akun', autocomplete: 'current-password', maxLength: 72 })
  const code = el('input', { placeholder: 'Kode 6 digit', inputMode: 'numeric', maxLength: 6, autocomplete: 'one-time-code' })
  const send = el('button', { type: 'button', className: 'ghost', textContent: 'Kirim kode' })
  const verify = el('button', { type: 'button', className: 'ghost', textContent: 'Verifikasi' })
  const step = el('div', { className: 'acct-row', hidden: true }, code, verify)
  send.addEventListener('click', () => run(send, 'Mengirim…', async () => {
    await must(await post('email-send', { email: email.value, password: pass?.value }))
    step.hidden = false
    toast.ok('Kode dikirim. Cek juga folder Spam.')
  }))
  verify.addEventListener('click', () => run(verify, 'Memeriksa…', async () => {
    u.email = (await must(await post('email-verify', { code: code.value }))).email
    await load()
    toast.ok('Email terverifikasi ✓')
  }))
  return card(u.email ? 'Email (terverifikasi ✓)' : 'Email (wajib)',
    el('p', { className: 'muted', textContent: u.email ? 'Dipakai untuk reset password. Bisa diganti dengan verifikasi ulang.' : 'Pasang email supaya password bisa dipulihkan kalau lupa.' }),
    el('div', { className: 'acct-row' }, email, pass, send), step)
}

function watchCard(u) {
  if (!u.premium) return card('Pantau akun (Premium)', el('p', { className: 'muted', textContent: 'Dapat DM Discord saat akun yang kamu pantau berubah.' }),
    sample('🔔 contoh_satu mengganti display name', '🔔 contoh_dua sedang online'))
  const list = el('div', {})
  const input = el('input', { placeholder: 'Username Roblox', maxLength: 20 })
  const save = (btn, body) => run(btn, 'Menyimpan…', async () => {
    u.watch = (await must(await post('watch', body))).watch
    input.value = ''
    draw()
    loadPeople(u.watch.map((w) => w.name), draw)
  })
  const draw = () => list.replaceChildren(...(u.watch || []).map((w) => {
    const del = el('button', { type: 'button', className: 'ghost', textContent: 'Berhenti' })
    del.addEventListener('click', () => save(del, { remove: w.id }))
    const box = el('div', { hidden: true })
    const log = el('button', { type: 'button', className: 'ghost', textContent: 'Riwayat' })
    log.addEventListener('click', () => {
      if (!box.hidden) { box.hidden = true; return }
      run(log, 'Memuat…', async () => {
        const { items } = await must(await post('watch', { history: w.id }))
        box.replaceChildren(...(items.length ? items.map(logEntry) : [el('p', { className: 'muted', textContent: 'Belum ada perubahan tercatat.' })]))
        box.hidden = false
      })
    })
    return el('div', {}, personRow(w.name, el('div', { className: 'acct-row' }, log, del), w.banned ? ' · banned' : ''), box)
  }))
  const mode = el('select', {}, el('option', { value: 'instant', textContent: 'DM langsung' }), el('option', { value: 'daily', textContent: 'Ringkasan harian (sekitar 19.00 WIB)' }))
  mode.value = u.watchMode || 'instant'
  mode.addEventListener('change', async () => {
    mode.disabled = true
    try { u.watchMode = (await must(await post('watch', { mode: mode.value }))).mode }
    catch (e) { mode.value = u.watchMode || 'instant'; toast.error(netError(e)) }
    mode.disabled = false
  })
  const add = el('button', { type: 'button', className: 'ghost', textContent: 'Pantau' })
  add.addEventListener('click', () => save(add, { name: input.value }))
  draw()
  loadPeople((u.watch || []).map((w) => w.name), draw)
  return card('Pantau akun (Premium)', el('p', { className: 'muted', textContent: 'Maksimal 5 akun. Kamu dikirimi DM Discord saat username, display name, avatar, bio, jumlah teman, status online, game, atau status banned berubah.' }), el('div', { className: 'acct-row' }, input, add), el('label', { className: 'muted' }, 'Cara dikabari ', mode), list)
}
