import './tiket-admin.css'
import { toast } from './toast.js'
import './admin.css'
const $ = (s) => document.querySelector(s)
const login = $('#login'), keyInput = $('#key'), dash = $('#dash')

// Semua data dipasang lewat textContent/append, jadi aman dari XSS
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c != null && c !== false))
  return node
}
const btn = (text, onclick, cls = '') => el('button', { type: 'button', className: 'ghost ' + cls, textContent: text, onclick })
const date = (t) => (t ? new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '–')
const plan = (u) => (u.owner ? 'Owner' : u.permanent && u.premium ? 'Permanen' : u.premium ? 'Premium s/d ' + date(u.premiumUntil) : 'Gratis')
const rupiah = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID')

async function api(path = '', body) {
  const r = await fetch('/api/users' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-owner-key': sessionStorage.getItem('ownerKey') || '', ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (r.status === 401) { sessionStorage.removeItem('ownerKey'); login.hidden = false; dash.hidden = true; document.body.classList.remove('in') }
  if (!r.ok) throw new Error(d.error || `Server membalas HTTP ${r.status}.`)
  return d
}

let users = [], unmatched = []
const view = { q: '', filter: 'all', sort: 'new', page: 0 }
const PER_PAGE = 15
const FILTERS = {
  all: ['Semua', () => true],
  premium: ['Premium', (u) => u.premium],
  free: ['Gratis', (u) => !u.premium],
  expiring: ['Habis ≤ 7 hari', (u) => u.premium && !u.permanent && u.premiumUntil - Date.now() < 7 * 86400e3],
  trial: ['Pernah trial', (u) => u.trial],
  roblox: ['Roblox terverifikasi', (u) => u.roblox?.verified],
  discord: ['Discord tertaut', (u) => u.discord],
  banned: ['Diblokir', (u) => u.banned],
}
const SORTS = {
  new: ['Terbaru', (a, b) => b.created - a.created],
  old: ['Terlama', (a, b) => a.created - b.created],
  name: ['Nama A–Z', (a, b) => a.name.localeCompare(b.name)],
  end: ['Premium paling cepat habis', (a, b) => (a.premium ? a.premiumUntil : Infinity) - (b.premium ? b.premiumUntil : Infinity) || 0],
}

function filtered() {
  const q = view.q.trim().toLowerCase()
  return users
    .filter(FILTERS[view.filter][1])
    .filter((u) => !q || [u.name, u.roblox?.name, u.discord, u.code].some((v) => String(v || '').toLowerCase().includes(q)))
    .sort(SORTS[view.sort][1])
}

let vouchers = [], tickets = [], announce = null, testimonials = [], adminLog = [], linked = new URLSearchParams(location.search).get('u')
const ACTIONS = { 'testi-bonus': 'Bonus ulasan', redeem: 'Pakai kode redeem', 'voucher-edit': 'Edit kode redeem', 'voucher-delete': 'Hapus kode redeem', voucher: 'Buat kode redeem', ban: 'Blokir', unban: 'Buka blokir', 'appeal-reject': 'Tolak banding', 'appeal-reply': 'Balas banding', days: 'Tambah Premium', permanent: 'Premium permanen', revoke: 'Cabut Premium', delete: 'Hapus akun', password: 'Reset password', logout: 'Keluarkan perangkat', 'unlink-roblox': 'Lepas Roblox', 'unlink-discord': 'Lepas Discord', 'reset-trial': 'Reset trial' }
let tab = 'users', lastCode = ''
const sheet = (head, rows, empty) => (rows.length
  ? el('div', { className: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {}, ...head.map((t) => el('th', { textContent: t })))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c instanceof Node ? c : String(c))))))))
  : el('p', { className: 'muted', textContent: empty }))

const voucherPanel = () => {
  const days = el('input', { type: 'number', min: 1, max: 365, value: 7 }), valid = el('input', { type: 'number', min: 1, max: 365, value: 30 })
  const max = el('input', { type: 'number', min: 1, max: 10000, value: 1 })
  const custom = el('input', { type: 'text', maxLength: 20, placeholder: 'Kosongkan = acak', className: 'code' })
  const make = btn('Buat kode', async () => {
    try {
      const { code } = await api('', { action: 'voucher', code: custom.value, days: days.value, valid: valid.value, max: max.value })
      lastCode = code
      await load()
    } catch (e) { toast.error(e.message) }
  }, 'make')
  const send = async (body, ok) => {
    try {
      await api('', body)
      await load()
      toast.ok(ok)
    } catch (e) { toast.error(e.message) }
  }
  const edit = (v) => {
    const d = prompt(`Hari Premium untuk ${v.code}:`, v.days)
    if (d === null) return
    const left = Math.max(1, Math.ceil((v.exp - Date.now()) / 86400e3))
    const valid = prompt('Berlaku berapa hari lagi?', left)
    if (valid === null) return
    const quota = prompt(`Kuota (orang), sudah terpakai ${v.used}:`, v.max)
    if (quota !== null) send({ action: 'voucher-edit', code: v.code, days: d, valid, max: quota }, `Kode ${v.code} diubah.`)
  }
  const remove = (v) => {
    if (!confirm(`Hapus kode ${v.code}?`)) return
    if (lastCode === v.code) lastCode = ''
    send({ action: 'voucher-delete', code: v.code }, `Kode ${v.code} dihapus.`)
  }
  const actions = (v) => el('div', { className: 'row-actions' }, btn('Edit', () => edit(v)), btn('Hapus', () => remove(v), 'danger'))

  return el('div', {},
    el('div', { className: 'voucher-form' }, el('label', {}, el('span', { textContent: 'Kode custom (opsional)' }), custom), el('label', {}, el('span', { textContent: 'Hari Premium' }), days), el('label', {}, el('span', { textContent: 'Berlaku (hari)' }), valid), el('label', {}, el('span', { textContent: 'Kuota (orang)' }), max), make),
    lastCode ? el('p', { className: 'new-code' }, 'Kode baru: ', el('b', { textContent: lastCode }), ' ', btn('Salin', () => navigator.clipboard.writeText(lastCode).then(() => toast.ok('Kode disalin.'), () => toast.error('Gagal menyalin.')))) : '',
    sheet(['Kode', 'Hari', 'Terpakai', 'Status', 'Aksi'], vouchers.map((v) => [v.code, v.days, `${v.used}/${v.max}`, v.used >= v.max ? 'Kuota habis' : 'Aktif sampai ' + date(v.exp), actions(v)]), 'Belum ada kode redeem.'))
}
// Gaya dan pager sama dengan tabel pengguna, 5 baris per halaman
let donationPage = 0
const unmatchedTable = () => {
  const nav = el('div', { className: 'bar' }), wrap = el('div', { className: 'scroll' })
  const draw = () => {
    const pages = Math.max(1, Math.ceil(unmatched.length / 5))
    donationPage = Math.min(donationPage, pages - 1)
    const head = el('tr', {}, ...['Waktu', 'Donatur', 'Jumlah', 'Pesan', ''].map((t) => el('th', { textContent: t })))
    const body = unmatched.slice(donationPage * 5, (donationPage + 1) * 5).map((p) => el('tr', {},
      el('td', { textContent: date(p.t) }),
      el('td', { textContent: p.name || '–' }),
      el('td', { textContent: rupiah(p.amount) }),
      el('td', { textContent: p.message || '–' }),
      el('td', {}, btn('Hapus', () => confirm(`Hapus donasi ${rupiah(p.amount)} dari ${p.name} dari daftar ini?`) && ticketAct({ action: 'unmatched-delete', id: p.id })))))
    wrap.replaceChildren(el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)))
    const prev = btn('◀', () => { donationPage--; draw() }), next = btn('▶', () => { donationPage++; draw() })
    prev.disabled = donationPage === 0
    next.disabled = donationPage >= pages - 1
    nav.replaceChildren(prev, el('span', { className: 'muted', textContent: `Halaman ${donationPage + 1}/${pages} • ${unmatched.length} donasi` }), next)
  }
  draw()
  return el('div', {}, nav, wrap)
}

const logPanel = () => sheet(['Waktu', 'Tindakan', 'Target', 'Catatan'],
  adminLog.map((x) => [new Date(x.t).toLocaleString('id-ID'), ACTIONS[x.action] || x.action, x.target, x.note || '–']), 'Belum ada aktivitas.')

const ticketAct = async (body) => {
  try { await api('', body); await load(); toast.ok('Tersimpan ✓') } catch (e) { toast.error(e.message) }
}
// Kotak balas di halaman, pengganti prompt(). Draf disimpan supaya tidak hilang saat panel digambar ulang.
const drafts = {}
const QUICK = [
  ['Sedang dicek', 'Halo, laporanmu sedang kami cek. Mohon ditunggu ya.'],
  ['Minta detail', 'Bisa jelaskan lebih detail? Sertakan username yang dicek, waktu kejadian, dan pesan error yang muncul.'],
  ['Coba muat ulang', 'Coba tekan Ctrl + F5 atau keluar lalu masuk lagi, kemudian kabari kami hasilnya.'],
  ['Sudah selesai', 'Masalahnya sudah kami perbaiki. Silakan dicoba lagi, terima kasih sudah melapor.'],
  ['Blokir: akun alt', 'Akunmu diblokir karena terdeteksi sebagai akun alt. Silakan pakai akun pertamamu.'],
]
const replyBox = (key, send) => {
  const input = el('textarea', { rows: 3, maxLength: 1000, placeholder: 'Tulis balasan…', value: drafts[key] || '', oninput: () => { drafts[key] = input.value } })
  const submit = () => { const text = input.value.trim(); if (!text) return input.focus(); delete drafts[key]; send(text) }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() })
  const quick = el('select', { ariaLabel: 'Balasan cepat', onchange: () => { if (quick.value) { input.value = drafts[key] = quick.value; input.focus() } quick.selectedIndex = 0 } },
    el('option', { value: '', textContent: 'Balasan cepat…' }), ...QUICK.map(([label, text]) => el('option', { value: text, textContent: label })))
  return el('div', { className: 'tk-reply' }, quick, input, el('div', {}, el('button', { type: 'button', className: 'tk-send', textContent: 'Kirim balasan', onclick: submit })))
}

let tkFilter = 'Semua'
const tkOpen = new Set()
function ticketPanel() {
  const root = el('div', { className: 'tk' })
  const draw = () => {
    const count = (f) => tickets.filter((t) => f === 'Semua' || t.status === f).length
    const chips = el('div', { className: 'tk-filter' }, ...['Semua', 'Pending', 'Processing', 'Resolved'].map((f) =>
      el('button', { type: 'button', className: f === tkFilter ? 'on' : '', textContent: `${f} (${count(f)})`, onclick: () => { tkFilter = f; draw() } })))
    const rows = tickets.filter((t) => tkFilter === 'Semua' || t.status === tkFilter)
    root.replaceChildren(chips, ...(rows.length ? rows.map(ticketCard) : [el('p', { className: 'muted', textContent: 'Tidak ada tiket.' })]))
  }
  draw()
  return root
}
function ticketCard(t) {
  const card = el('details', { open: tkOpen.has(t.id) },
    el('summary', {},
      el('span', { className: 'tk-title' }, el('b', { textContent: t.username }), el('small', { textContent: `${t.category} • ${t.id}` })),
      el('span', { className: 'tk-badge ' + t.status, textContent: t.status })),
    el('p', { className: 'tk-meta', textContent: `Dibuat ${date(t.created)} • Email: ${t.email || '–'} • Akun website: ${t.account || '–'}` }),
    el('div', { className: 'tk-thread' }, ...t.msgs.map((m) => el('div', { className: 'tk-msg ' + m.from },
      el('small', { textContent: `${m.from === 'owner' ? 'Kamu' : t.username} • ${new Date(m.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}` }),
      el('p', { textContent: m.text })))),
    replyBox(t.id, (text) => ticketAct({ action: 'ticket-reply', id: t.id, text })),
    el('div', { className: 'tk-foot' },
      el('div', { className: 'tk-status' }, ...['Pending', 'Processing', 'Resolved'].map((status) =>
        el('button', { type: 'button', className: status === t.status ? 'on' : '', textContent: status, onclick: () => ticketAct({ action: 'ticket-status', id: t.id, status }) }))),
      el('button', { type: 'button', className: 'tk-del', textContent: 'Hapus tiket', onclick: () => { if (confirm(`Hapus tiket ${t.id}?`)) ticketAct({ action: 'ticket-delete', id: t.id }) } })))
  card.addEventListener('toggle', () => (card.open ? tkOpen.add(t.id) : tkOpen.delete(t.id)))
  return card
}

// Semua banding di satu tempat, jadi tidak perlu mencari akunnya dulu
const waiting = (u) => !u.appeal.rejected && u.appeal.msgs.at(-1)?.from === 'user'
const appeals = () => users.filter((u) => u.banned && u.appeal?.msgs?.length).sort((a, b) => b.appeal.msgs.at(-1).t - a.appeal.msgs.at(-1).t)
function appealPanel() {
  const act = (u, action, extra = {}) => ticketAct({ username: u.name, action, ...extra })
  return el('div', { className: 'tk' }, ...(appeals().length ? appeals().map((u) => {
    const card = el('details', { open: tkOpen.has(u.name) || waiting(u) },
      el('summary', {},
        el('span', { className: 'tk-title' }, el('b', { textContent: u.name }), el('small', { textContent: `Alasan blokir: ${u.banReason || '–'}` })),
        el('span', { className: 'tk-badge ' + (waiting(u) ? 'Pending' : 'Processing'), textContent: u.appeal.rejected ? 'Ditolak' : waiting(u) ? 'Menunggu balasan' : 'Sudah dibalas' })),
      el('div', { className: 'tk-thread' }, ...u.appeal.msgs.map((m) => el('div', { className: 'tk-msg ' + m.from },
        el('small', { textContent: `${m.from === 'owner' ? 'Kamu' : u.name} • ${new Date(m.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}` }),
        el('p', { textContent: m.text })))),
      replyBox('banding:' + u.name, (text) => act(u, 'appeal-reply', { text })),
      el('div', { className: 'tk-foot' },
        el('button', { type: 'button', textContent: 'Buka blokir', onclick: () => { if (confirm(`Buka blokir ${u.name}?`)) act(u, 'unban') } }),
        el('button', { type: 'button', className: 'tk-del', textContent: 'Tolak banding', onclick: () => { if (confirm(`Tolak banding ${u.name}?`)) act(u, 'appeal-reject') } })))
    card.addEventListener('toggle', () => (card.open ? tkOpen.add(u.name) : tkOpen.delete(u.name)))
    return card
  }) : [el('p', { className: 'muted', textContent: 'Belum ada banding.' })]))
}

// Satu baris = satu pengumuman, format "Judul | isi"
function announcePanel() {
  const input = el('textarea', { rows: 6, placeholder: 'Judul | isi pengumuman', value: drafts.announce ?? (announce || []).map((i) => `${i.title} | ${i.text}`).join('\n'), oninput: () => { drafts.announce = input.value } })
  const save = async () => {
    const items = input.value.split('\n').map((l) => { const [title, ...rest] = l.split('|'); return { title: title.trim(), text: rest.join('|').trim() } })
    delete drafts.announce
    await ticketAct({ action: 'announce-save', items })
  }
  return el('div', { className: 'tk' }, el('div', { className: 'tk-reply' },
    el('p', { className: 'muted', textContent: 'Satu baris satu pengumuman: Judul | isi. Kosongkan semua untuk kembali ke teks bawaan.' }), input,
    el('div', {}, el('button', { type: 'button', className: 'tk-send', textContent: 'Simpan pengumuman', onclick: save }))),
    el('div', {}, el('button', { type: 'button', textContent: '💾 Backup sekarang', onclick: async () => {
      try { const d = await api('', { action: 'backup-now' }); toast.ok(`Backup terkirim: ${d.count} data`) } catch (e) { toast.error(e.message) }
    } })))
}

const testiPanel = () => el('div', { className: 'tk' }, ...(testimonials.length ? testimonials.map((t) => el('details', { open: true },
  el('summary', {}, el('span', { className: 'tk-title' }, el('b', { textContent: `${t.name} ${'★'.repeat(t.rating)}` })), el('span', { className: 'tk-badge ' + (t.approved ? 'Resolved' : 'Pending'), textContent: t.approved ? 'Tampil' : 'Menunggu' })),
  el('p', { className: 'tk-meta', textContent: t.text }),
  el('div', { className: 'tk-foot' },
    t.approved ? el('span') : el('button', { type: 'button', textContent: 'Setujui (+3 hari Premium)', onclick: () => ticketAct({ action: 'testi-approve', name: t.name }) }),
    el('button', { type: 'button', className: 'tk-del', textContent: 'Hapus', onclick: () => ticketAct({ action: 'testi-delete', name: t.name }) })))) : [el('p', { className: 'muted', textContent: 'Belum ada ulasan.' })]))

function tabbed(panels) {
  const names = { users: `Pengguna (${users.length})`, voucher: `Kode Redeem (${vouchers.length})`, tiket: `Tiket (${tickets.filter((t) => t.status === 'Pending').length} pending)`, banding: `Banding (${appeals().filter(waiting).length} pending)`, pengumuman: 'Pengumuman', testimoni: `Ulasan (${testimonials.filter((t) => !t.approved).length} baru)`, log: `Log admin (${adminLog.length})` }
  const bar = el('div', { className: 'utabs' })
  const show = (key) => {
    tab = key
    for (const k in panels) panels[k].hidden = k !== key
    const left = bar.scrollLeft // posisi geser dipertahankan saat tab digambar ulang
    bar.replaceChildren(...Object.entries(names).map(([k, label]) => btn(label, () => show(k), k === key ? 'on' : '')))
    bar.scrollLeft = left
  }
  show(tab)
  // Mouse biasa: roda scroll menggeser tab ke samping
  bar.addEventListener('wheel', (e) => { if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { bar.scrollLeft += e.deltaY; e.preventDefault() } }, { passive: false })
  requestAnimationFrame(() => bar.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
  return [bar, ...Object.values(panels)]
}

async function load() {
  toast.loading('Memuat…')
  try {
    ;({ users, unmatched, log: adminLog = [], vouchers = [], tickets = [], announce = null, testimonials = [] } = await api())
    if (linked) { const n = linked; linked = null; openUser(n) }
    toast.done()
    login.hidden = true
    dash.hidden = false
    document.body.classList.add('in')
    render()
  } catch (e) { toast.error(e.message) }
}

const table = el('div', { className: 'scroll' })
const pager = el('div', { className: 'bar' })

function renderTable() {
  const rows = filtered()
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE))
  view.page = Math.min(view.page, pages - 1)
  const head = el('tr', {}, ...['Username', 'Paket', 'Roblox', 'Discord', 'Daftar', ''].map((t) => el('th', { textContent: t })))
  const body = rows.slice(view.page * PER_PAGE, (view.page + 1) * PER_PAGE).map((u) => el('tr', {},
    el('td', { textContent: u.name + (u.banned ? ' 🚫' : '') }),
    el('td', { textContent: plan(u) }),
    el('td', { textContent: u.roblox ? u.roblox.name + (u.roblox.verified ? ' ✅' : '') : '–' }),
    el('td', { textContent: u.discord ? 'Tertaut' : '–' }),
    el('td', { textContent: date(u.created) }),
    el('td', {}, btn('Kelola', () => openUser(u.name)))))
  table.replaceChildren(rows.length ? el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)) : el('p', { className: 'muted', textContent: ' Tidak ada akun yang cocok.' }))
  const prev = btn('◀', () => { view.page--; renderTable() }), next = btn('▶', () => { view.page++; renderTable() })
  prev.disabled = view.page === 0
  next.disabled = view.page >= pages - 1
  pager.replaceChildren(prev, el('span', { className: 'muted', textContent: `Halaman ${view.page + 1}/${pages} • ${rows.length} akun` }), next)
}

function render() {
  const week = Date.now() - 7 * 86400e3
  const kpis = [
    ['Total akun', users.length], ['Baru 7 hari', users.filter((u) => u.created >= week).length],
    ...['premium', 'expiring', 'trial', 'roblox', 'discord', 'banned'].map((k) => [FILTERS[k][0], users.filter(FILTERS[k][1]).length]),
  ]
  const search = el('input', { type: 'search', placeholder: 'Cari username, Roblox, ID Discord, kode RBC…', value: view.q, oninput: (e) => { view.q = e.target.value; view.page = 0; renderTable() } })
  const select = (map, key) => el('select', { onchange: (e) => { view[key] = e.target.value; view.page = 0; renderTable() } },
    ...Object.entries(map).map(([v, [label]]) => el('option', { value: v, textContent: label, selected: view[key] === v })))

  dash.replaceChildren(
    el('div', { className: 'hero' }, el('h2', { textContent: 'Manajemen user' }), el('p', { textContent: 'Cari, saring, dan kelola akun terdaftar.' })),
    el('div', { className: 'kpis' }, ...kpis.map(([label, n]) => el('div', { className: 'kpi' }, el('b', { textContent: n }), el('span', { className: 'muted', textContent: label })))),
    ...tabbed({
      users: el('div', {},
        el('div', { className: 'bar' }, search, select(FILTERS, 'filter'), select(SORTS, 'sort'), btn('Muat ulang', load), btn('Unduh CSV', downloadCsv)),
        pager, table,
        unmatched.length ? el('h3', { textContent: 'Donasi yang belum cocok ke akun' }) : '',
        unmatched.length ? unmatchedTable() : ''),
      voucher: el('div', {}, voucherPanel()),
      tiket: el('div', {}, ticketPanel()),
      banding: el('div', {}, appealPanel()),
      pengumuman: el('div', {}, announcePanel()),
      testimoni: el('div', {}, testiPanel()),
      log: el('div', {}, logPanel()),
    }))
  renderTable()
}

function downloadCsv() {
  // Awalan ' mencegah isi sel dijalankan sebagai rumus di Excel
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`
  const rows = [['username', 'paket', 'premium_sampai', 'roblox', 'discord_id', 'daftar', 'diblokir'],
    ...filtered().map((u) => [u.name, plan(u), u.premium && !u.permanent ? date(u.premiumUntil) : '', u.roblox?.name, u.discord, date(u.created), u.banned ? 'ya' : ''])]
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' })), download: 'pengguna.csv' })
  a.click()
  URL.revokeObjectURL(a.href)
}

const dialog = el('dialog')
dash.after(dialog)

async function openUser(name, note = '') {
  let d
  try { d = await api('?user=' + encodeURIComponent(name)) } catch (e) { toast.error(e.message); return }
  const u = d.user
  const msg = el('p', { textContent: note })
  const act = async (action, ask, extra = {}) => {
    if (ask && !confirm(ask)) return
    toast.loading('Memproses…')
    try {
      const r = await api('', { username: u.name, action, ...extra })
      if (r.deleted) { dialog.close(); await load(); toast.ok(`Akun ${u.name} dihapus.`); return }
      await load()
      await openUser(u.name, r.password ? `Password baru: ${r.password} (hanya tampil sekali, salin sekarang)` : '')
      toast.ok(r.password ? 'Password baru dibuat, salin dari kotak akun.' : 'Tersimpan ✓')
    } catch (e) { toast.error(e.message) }
  }
  const days = el('input', { type: 'number', min: 1, max: 36500, value: 30, 'aria-label': 'Jumlah hari' })
  const info = [
    ['Paket', plan(u)], ['Daftar', date(u.created)], ['Status', u.banned ? 'Diblokir' : 'Aktif'],
    ...(u.banned ? [['Alasan blokir', u.banReason || '–'], ...(u.altOf ? [['Akun alt dari', u.altOf]] : []), ...(u.appeal ? [...u.appeal.msgs.map((m) => [m.from === 'owner' ? 'Balasanmu' : 'Banding', m.text]), ...(u.appeal.rejected ? [['Status banding', 'Ditolak']] : [])] : [])] : []),
    ['Roblox', u.roblox ? `${u.roblox.name} (${u.roblox.id})${u.roblox.verified ? ' ✅' : ' belum verifikasi'}` : '–'],
    ['ID Discord', u.discord || '–'], ['Kode bayar', u.code], ['Trial', u.trial ? 'Dipakai ' + date(u.trial) : 'Belum'],
    ['Notifikasi', u.notify ? 'Aktif' : 'Nonaktif'], ['Akun Roblox dicek', d.checks + ' kali'],
  ]
  const history = d.payments.map((p) => el('li', { textContent: `${date(p.t)} • ${p.via} • ${p.revoked ? 'dicabut' : p.permanent ? 'permanen' : p.days ? p.days + ' hari' : p.months + ' bulan'}${p.amount ? ' • ' + rupiah(p.amount) : ''}` }))

  dialog.replaceChildren(...[
    el('div', { className: 'dlg-head' }, el('h3', { textContent: u.name }), btn('Tutup ✕', () => dialog.close())),
    el('dl', {}, ...info.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
    msg,
    !u.owner && el('div', { className: 'bar' }, days,
      btn('Tambah hari Premium', () => act('days', `Tambah ${days.value} hari Premium untuk ${u.name}?`, { days: days.value })),
      btn('Jadikan permanen', () => act('permanent', `Jadikan ${u.name} Premium permanen?`)),
      btn('Cabut Premium', () => act('revoke', `Cabut Premium ${u.name}?`), 'danger')),
    !u.owner && el('div', { className: 'bar' },
      btn('Reset password', () => act('password', `Buat password baru untuk ${u.name}? Password lama tidak berlaku.`)),
      btn('Keluarkan semua perangkat', () => act('logout', `Keluarkan ${u.name} dari semua perangkat?`)),
      u.roblox && btn('Lepas Roblox', () => act('unlink-roblox', `Lepas akun Roblox dari ${u.name}?`)),
      u.discord && btn('Lepas Discord', () => act('unlink-discord', `Lepas Discord dari ${u.name}?`)),
      u.trial > 0 && btn('Reset trial', () => act('reset-trial', `Izinkan ${u.name} klaim trial lagi?`)),
      u.banned ? btn('Buka blokir', () => act('unban')) : u.appeal && !u.appeal.rejected && btn('Terima banding', () => act('unban', `Buka blokir ${u.name}?`)),
      u.appeal && !u.appeal.rejected && btn('Tolak banding', () => act('appeal-reject', `Tolak banding ${u.name}?`)),
      btn('Blokir akun', () => {
        const reason = prompt(`Blokir ${u.name}? Dia tidak bisa masuk.\nAlasan (opsional, akan terlihat oleh pengguna saat mencoba masuk):`)
        if (reason !== null) act('ban', null, { reason }) // Batal = tidak jadi diblokir
      }, 'danger'),
      btn('Hapus akun', () => { if (prompt(`Hapus permanen. Ketik "${u.name}" untuk konfirmasi:`) === u.name) act('delete') }, 'danger')),
    u.banned && el('div', { className: 'tk' }, el('h4', { textContent: 'Balas banding' }), replyBox('banding:' + u.name, (text) => act('appeal-reply', null, { text }))),
    el('h4', { textContent: 'Riwayat Premium' }),
    history.length ? el('ul', {}, ...history) : el('p', { className: 'muted', textContent: 'Belum ada.' }),
  ].filter(Boolean))
  if (!dialog.open) dialog.showModal()
}

login.addEventListener('submit', (e) => {
  e.preventDefault()
  sessionStorage.setItem('ownerKey', keyInput.value)
  keyInput.value = ''
  load()
})
if (sessionStorage.getItem('ownerKey')) load()
