import { toast } from './toast.js'
import './admin.css'
const $ = (s) => document.querySelector(s)
const login = $('#login'), keyInput = $('#key'), dash = $('#dash')
const NS = 'http://www.w3.org/2000/svg'

// textContent / append dipakai untuk semua data agar aman dari XSS
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c != null && c !== false))
  return node
}
function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
  if (text != null) n.textContent = text
  return n
}
const num = (n) => n.toLocaleString('id-ID')
const country = (c) => { try { return c && new Intl.DisplayNames(['id'], { type: 'region' }).of(c) } catch { return c } }
const place = (v) => [v.city, v.region, country(v.country)].filter(Boolean).join(', ') || 'Tidak diketahui'
const dms = (v, pos, neg) => {
  const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), sec = ((a - d) * 60 - m) * 60
  return `${v.toFixed(4)} (${d}° ${m}' ${sec.toFixed(2)}" ${v >= 0 ? pos : neg})`
}
const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })

function chart(days) {
  const W = 640, H = 240, L = 36, R = 12, T = 14, B = 28
  const max = Math.max(4, ...days.map((d) => d.hits))
  const top = Math.ceil(max / 4) * 4
  const x = (i) => L + ((W - L - R) / days.length) * (i + 0.5)
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const bw = Math.min(28, ((W - L - R) / days.length) * 0.6)
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Grafik kunjungan harian' })
  for (let g = 0; g <= 4; g++) {
    const v = (top / 4) * g
    s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, num(v)))
  }
  days.forEach((d, i) => {
    const bar = svg('rect', { x: x(i) - bw / 2, y: y(d.hits), width: bw, height: Math.max(0, y(0) - y(d.hits)), rx: 3, class: 'bar' })
    bar.append(svg('title', {}, `${shortDate(d.date)}: ${num(d.hits)} kunjungan, ${num(d.unique)} unik`))
    s.append(bar)
    if (days.length <= 14 || i % 2 === 0) s.append(svg('text', { x: x(i), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, shortDate(d.date)))
  })
  s.append(svg('polyline', { points: days.map((d, i) => `${x(i)},${y(d.unique)}`).join(' '), class: 'line' }))
  days.forEach((d, i) => s.append(svg('circle', { cx: x(i), cy: y(d.unique), r: 3, class: 'dot' })))
  return s
}

// Grafik kunjungan per jam (WIB), jam tersibuk disorot
const pad2 = (h) => String(h % 24).padStart(2, '0')
function hoursChart(hours) {
  const W = 640, H = 200, L = 36, R = 12, T = 12, B = 26
  const max = Math.max(...hours)
  const top = Math.ceil(Math.max(4, max) / 4) * 4
  const peak = max > 0 ? hours.indexOf(max) : -1
  const slot = (W - L - R) / 24, bw = slot * 0.7
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Grafik kunjungan per jam (WIB)' })
  for (let g = 0; g <= 4; g++) {
    const v = (top / 4) * g
    s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, num(v)))
  }
  hours.forEach((n, h) => {
    const x = L + slot * h + (slot - bw) / 2
    const bar = svg('rect', { x, y: y(n), width: bw, height: Math.max(0, y(0) - y(n)), rx: 3, class: h === peak ? 'bar peak' : 'bar' })
    bar.append(svg('title', {}, `${pad2(h)}.00–${pad2(h + 1)}.00 WIB: ${num(n)} kunjungan`))
    s.append(bar)
    if (h % 3 === 0) s.append(svg('text', { x: x + bw / 2, y: H - 8, class: 'tick', 'text-anchor': 'middle' }, pad2(h)))
  })
  return s
}

// Panel detail IP: data awal dari log kunjungan, sisanya (ASN, ISP, koordinat) dari /api/ip
let ipSeq = 0
function showIp(box, v) {
  const seq = ++ipSeq
  const close = el('button', { type: 'button', className: 'ipd-close', textContent: '✕', title: 'Tutup', onclick: () => { ipSeq++; box.hidden = true; box.replaceChildren() } })
  const row = (label, value) => el('div', {}, el('span', { textContent: label }), el('b', { textContent: value || '–' }))
  const paint = (d, state) => {
    if (seq !== ipSeq) return
    const lat = Number(d.latitude), lon = Number(d.longitude)
    const hasMap = d.latitude != null && d.longitude != null && Number.isFinite(lat) && Number.isFinite(lon)
    const info = el('div', { className: 'ipd-rows' },
      row('Desimal:', d.decimal), row('Hostname:', d.hostname), row('ASN:', d.asn ? String(d.asn) : ''), row('ISP:', d.isp),
      row('Negara:', d.country || country(v.country)), row('Provinsi:', d.region || v.region), row('Kota:', d.city || v.city),
      row('Latitude:', hasMap ? dms(lat, 'N', 'S') : ''), row('Longitude:', hasMap ? dms(lon, 'E', 'W') : ''),
      row('Kode pos:', d.postal), row('Zona waktu:', d.timezone))
    const side = el('div', { className: 'ipd-side' },
      hasMap
        ? el('iframe', { className: 'ipd-map', title: 'Peta lokasi IP', loading: 'lazy', referrerPolicy: 'no-referrer',
            src: `https://www.openstreetmap.org/export/embed.html?bbox=${lon - 0.4}%2C${lat - 0.25}%2C${lon + 0.4}%2C${lat + 0.25}&layer=mapnik&marker=${lat}%2C${lon}` })
        : el('div', { className: 'ipd-map ipd-nomap muted', textContent: state === 'loading' ? 'Memuat…' : 'Peta tidak tersedia.' }),
      el('a', { className: 'ipd-bl', href: `https://www.abuseipdb.com/check/${encodeURIComponent(v.ip)}`, target: '_blank', rel: 'noopener', textContent: 'Cek status blacklist' }))
    box.replaceChildren(
      el('div', { className: 'ipd-head' }, el('h3', { textContent: `Detail IP: ${v.ip}` }), close),
      el('div', { className: 'ipd-body' }, info, side),
      el('p', { className: 'muted ipd-note', textContent: state === 'error' ? 'Detail lengkap gagal dimuat; hanya data dari log kunjungan yang ditampilkan. ' : 'Koordinat biasanya mendekati pusat keramaian, bukan alamat sebenarnya, jadi tidak cukup akurat untuk mengidentifikasi individu. Data IP dari ipwho.is.' }))
    box.hidden = false
  }
  paint({ decimal: '', hostname: '', ...v }, 'loading')
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  fetch(`/api/ip?ip=${encodeURIComponent(v.ip)}`, { headers: { 'x-owner-key': sessionStorage.getItem('ownerKey') || '' } })
    .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d })
    .then((d) => paint(d, 'done'))
    .catch(() => paint({ decimal: '', hostname: '' }, 'error'))
}

// ---------- Riwayat per hari dengan filter tanggal/bulan/tahun ----------
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const wibNow = () => new Date(Date.now() + 7 * 3600e3)
const thisMonth = () => ({ d: '', m: String(wibNow().getUTCMonth() + 1), y: String(wibNow().getUTCFullYear()) })
const filters = { log: thisMonth(), akun: thisMonth() } // bertahan saat dashboard digambar ulang
const dayTitle = (date) => new Date(date + 'T00:00:00Z').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const wibTime = (t) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

async function getHistory(params) {
  const r = await fetch('/api/stats?' + new URLSearchParams(params), { headers: { 'x-owner-key': sessionStorage.getItem('ownerKey') || '' } })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  return d
}

function logTable(items) {
  const ipBox = el('div', { className: 'ipd', hidden: true })
  const rows = items.map((v) => el('tr', {},
    el('td', { textContent: wibTime(v.t) }),
    el('td', { className: 'ip' }, v.ip
      ? el('button', { type: 'button', className: 'ip-link', textContent: v.ip, title: 'Lihat detail IP', onclick: () => showIp(ipBox, v) })
      : '–'),
    el('td', { textContent: place(v) }),
    el('td', { textContent: v.device })))
  return el('div', {}, ipBox, el('div', { className: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {}, ...['Jam (WIB)', 'Alamat IP', 'Lokasi', 'Perangkat'].map((t) => el('th', { textContent: t })))),
    el('tbody', {}, ...rows))))
}

function stalkGrid(items) {
  const safeImg = (u) => typeof u === 'string' && u.startsWith('https://')
  return el('div', { className: 'grid' }, ...items.map((u) => el('div', { className: 'stalk' },
    el('a', { className: 'card', href: `https://www.roblox.com/users/profile?username=${encodeURIComponent(u.name)}`, target: '_blank', rel: 'noopener', title: 'Buka profil Roblox' },
      safeImg(u.head) ? el('img', { src: u.head, alt: '', loading: 'lazy' }) : el('i'),
      el('span', {}, el('strong', { textContent: u.displayName || u.name }), el('small', { textContent: `@${u.name} · ${wibTime(u.t)}` }),
        u.by ? el('small', { textContent: `Cek by ${u.by}` }) : '')),
    el('a', { href: `/?u=${encodeURIComponent(u.name)}`, target: '_blank', rel: 'noopener', textContent: 'Cek di checker' }))))
}

function historyPanel(kind, draw) {
  const f = filters[kind]
  const list = el('div', {})
  const note = (textContent) => el('p', { className: 'muted', textContent })
  let seq = 0

  const dayBox = ({ date, count }, open) => {
    const body = el('div', {})
    const box = el('details', { className: 'day' }, el('summary', {}, el('span', { textContent: dayTitle(date) }), el('b', { textContent: num(count) })), body)
    let loaded = false
    box.addEventListener('toggle', async () => {
      if (!box.open || loaded) return
      loaded = true
      body.replaceChildren(note('Memuat…'))
      try {
        body.replaceChildren(draw((await getHistory({ list: kind, date })).items))
      } catch (e) { loaded = false; body.replaceChildren(note(e.message + ' Tutup lalu buka lagi untuk mencoba ulang.')) }
    })
    box.open = open
    return box
  }

  const apply = async () => {
    const my = ++seq
    list.replaceChildren(note('Memuat…'))
    try {
      const { days } = await getHistory({ list: kind, ...f })
      if (my !== seq) return // filter sudah diganti lagi
      list.replaceChildren(...(days.length
        ? [note(`${num(days.reduce((n, x) => n + x.count, 0))} catatan dalam ${num(days.length)} hari.`), ...days.map((x, i) => dayBox(x, i === 0))]
        : [note('Tidak ada data pada filter ini.')]))
    } catch (e) { if (my === seq) list.replaceChildren(note(e.message)) }
  }

  const select = (key, label, options) => {
    const s = el('select', {}, el('option', { value: '', textContent: label }), ...options.map(([v, t]) => el('option', { value: String(v), textContent: t })))
    s.setAttribute('aria-label', label)
    s.value = f[key]
    s.addEventListener('change', () => { f[key] = s.value; apply() })
    return el('label', {}, el('span', { textContent: { d: 'Tanggal', m: 'Bulan', y: 'Tahun' }[key] }), s)
  }
  const year = wibNow().getUTCFullYear()
  const bar = el('div', { className: 'history-filters' },
    select('d', 'Semua tanggal', Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)])),
    select('m', 'Semua bulan', MONTHS.map((n, i) => [i + 1, n])),
    select('y', 'Semua tahun', [[year, String(year)], [year - 1, String(year - 1)]]))
  apply()
  return el('div', {}, bar, list)
}

function top(list, pick) {
  const count = new Map()
  for (const v of list) { const k = pick(v); count.set(k, (count.get(k) ?? 0) + 1) }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 5)
}

function render(data, range) {
  const total = data.days.reduce((n, d) => n + d.hits, 0)
  const uniq = data.days.reduce((n, d) => n + d.unique, 0)
  const today = data.days[data.days.length - 1]
  const stat = (label, value) => el('div', {}, el('strong', { textContent: num(value) }), el('span', { textContent: label }))
  const ranges = el('nav', {}, ...[7, 14, 30].map((n) =>
    el('button', { type: 'button', textContent: n + ' hari', onclick: () => load(n) })))
  ranges.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', [7, 14, 30][i] === range))

  const topList = (title, items) => el('div', {}, el('h3', { textContent: title }),
    items.length ? el('ol', {}, ...items.map(([k, n]) => el('li', {}, el('span', { textContent: k }), el('b', { textContent: num(n) })))) : el('p', { className: 'muted', textContent: 'Belum ada data.' }))

  const hours = data.hours ?? Array(24).fill(0)
  const accounts = data.accounts ?? []
  const hoursTotal = hours.reduce((a, b) => a + b, 0), hoursMax = Math.max(...hours)
  const peakHour = hours.indexOf(hoursMax)
  const peakText = hoursTotal
    ? `Paling ramai pukul ${pad2(peakHour)}.00–${pad2(peakHour + 1)}.00 WIB (${num(hoursMax)} kunjungan, ${Math.round((hoursMax / hoursTotal) * 100)}% dari ${num(hoursTotal)}). Dihitung sejak fitur ini dipasang.`
    : 'Belum ada data jam kunjungan. Dihitung sejak fitur ini dipasang.'

  const spark = (vals) => {
    const max = Math.max(1, ...vals)
    const s = svg('svg', { viewBox: '0 0 80 30', class: 'spark', 'aria-hidden': 'true' })
    s.append(svg('polyline', { points: vals.map((v, i) => `${(i / Math.max(1, vals.length - 1)) * 80},${28 - (v / max) * 26}`).join(' ') }))
    return s
  }
  const kpi = (tone, label, value, vals) => el('div', { className: 'kpi ' + tone }, el('span', { textContent: label }), el('strong', { textContent: num(value) }), vals && spark(vals))
  const users = el('strong', { textContent: '…' }), premium = el('small', { textContent: ' ' })
  fetch('/api/users', { headers: { 'x-owner-key': sessionStorage.getItem('ownerKey') || '' } })
    .then(async (r) => { const d = await r.json(); if (!r.ok) throw 0
      users.textContent = num(d.users.length); premium.textContent = num(d.users.filter((u) => u.premium).length) + ' Premium' })
    .catch(() => { users.textContent = '–'; premium.textContent = 'Gagal dimuat' })
  const box = (id, title, ...kids) => el('div', { className: 'panel', id }, el('h3', { textContent: title }), ...kids)
  const empty = (t) => el('p', { className: 'muted', textContent: t })
  const link = (href, text, tone) => el('a', { href, className: 'quick ' + tone, textContent: text })

  dash.replaceChildren(
    el('div', { className: 'hero', id: 'atas' }, el('h2', { textContent: 'Selamat datang, Owner!' }),
      el('p', { textContent: 'Pantau kunjungan dan kelola pengguna Cek Akun Roblox.' })),
    el('div', { className: 'kpis4' },
      el('div', { className: 'kpi blue' }, el('span', { textContent: 'Total pengguna' }), users, premium),
      kpi('green', 'Kunjungan hari ini', today.hits, data.days.map((d) => d.hits)),
      kpi('purple', 'Unik hari ini', today.unique, data.days.map((d) => d.unique)),
      kpi('orange', `Kunjungan ${range} hari`, total)),
    el('div', { className: 'cols wide' },
      el('div', { className: 'panel', id: 'grafik' }, el('div', { className: 'bar-head' }, el('h3', { textContent: 'Grafik kunjungan' }), ranges), chart(data.days),
        el('p', { className: 'legend muted' }, el('i', { className: 'k-bar' }), 'Kunjungan ', el('i', { className: 'k-line' }), 'Unik')),
      box('aktivitas', 'Aktivitas terbaru', ...(data.recent.length ? data.recent.slice(0, 5).map((v) => el('p', { className: 'act' },
        el('b', { textContent: place(v) }), el('small', { textContent: `${v.device}, ${new Date(v.t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` }))) : [empty('Belum ada kunjungan.')]))),
    el('div', { className: 'cols three' },
      box('top', 'Top 10 akun dicek', accounts.length ? el('ol', { className: 'rank' }, ...accounts.slice(0, 10).map((a) => el('li', {},
        el('a', { href: `/?u=${encodeURIComponent(a.name)}`, target: '_blank', rel: 'noopener', textContent: a.name }), el('b', { textContent: `${num(a.n)}×` })))) : empty('Belum ada data.')),
      box('status-server', 'Status server', el('p', { className: 'ring ' + (data.persistent ? '' : 'warn'), textContent: data.persistent ? 'Online' : 'Tanpa Redis' }),
        empty(data.persistent ? 'Data tersimpan di Redis.' : 'Data hilang saat server restart.')),
      box('aksi', 'Aksi cepat', el('div', { className: 'quicks' }, link('/admin/user_info', 'Kelola pengguna', 'green'),
        link('#log', 'Lihat log', 'orange'), link('/', 'Buka situs', 'blue')))),
    el('div', { className: 'tops panel' },
      topList(`Negara teratas (${range} hari)`, (data.countries ?? []).slice(0, 8).map(([c, n]) => [c === '??' ? 'Tidak diketahui' : country(c) || c, n])),
      topList('Kota teratas', top(data.recent, (v) => v.city || 'Tidak diketahui'))),
    box('jam', 'Jam tersibuk (WIB)', hoursChart(hours), el('p', { className: 'muted note', textContent: peakText })),
    box('log', 'Kunjungan per hari', historyPanel('log', logTable)),
    box('dicek', 'Akun yang dicek per hari', historyPanel('akun', stalkGrid)),
    backupPanel(),
  )
  const first = !document.body.classList.contains('in')
  document.body.classList.add('in')
  if (first && location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView())
  dash.hidden = false
}

// Backup manual: aksinya sama dengan yang ada di Manajemen user (file terenkripsi dikirim ke webhook)
function backupPanel() {
  const info = el('p', { className: 'muted', textContent: 'Kirim cadangan terenkripsi ke webhook Discord. Berisi akun, kode, voucher, tiket, ulasan, dan pengumuman. Riwayat pembayaran dan statistik tidak ikut.' })
  const button = el('button', { type: 'button', textContent: 'Kirim backup sekarang' })
  button.onclick = async () => {
    button.disabled = true
    toast.loading('Membuat backup…')
    try {
      const r = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-key': sessionStorage.getItem('ownerKey') || '' }, body: JSON.stringify({ action: 'backup-now' }) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error)
      toast.ok(`Backup terkirim: ${d.count} data`)
    } catch (e) {
      toast.error(e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server.' : e.message)
    } finally { button.disabled = false }
  }
  return el('div', { className: 'panel', id: 'backup' }, el('h3', { textContent: 'Backup database' }), info, button)
}

async function load(range = 14) {
  const key = sessionStorage.getItem('ownerKey')
  if (!key) return
  toast.loading('Memuat…')
  try {
    const r = await fetch(`/api/stats?days=${range}`, { headers: { 'x-owner-key': key } })
    const data = await r.json()
    if (!r.ok) throw Object.assign(new Error(data.error), { auth: r.status === 401 })
    render(data, range)
    login.hidden = true
    toast.done()
  } catch (e) {
    if (e.auth) sessionStorage.removeItem('ownerKey')
    login.hidden = false
    dash.hidden = true
    document.body.classList.remove('in')
    toast.error(e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server.' : e.message)
  }
}

login.addEventListener('submit', (e) => {
  e.preventDefault()
  sessionStorage.setItem('ownerKey', keyInput.value)
  keyInput.value = ''
  load()
})
load()
