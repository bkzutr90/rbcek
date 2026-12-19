const $ = (s) => document.querySelector(s)
const login = $('#login'), keyInput = $('#key'), status = $('#status'), dash = $('#dash')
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

// ---------- Beri Premium ke akun login ----------
const PERM_MS = 1e14 // tanggal di atas ini = permanen
const dateOnly = (t) => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
const premiumText = (d) => d.owner ? 'Owner (selamanya)' : !d.premium ? 'Gratis' : d.premiumUntil >= PERM_MS ? 'Premium permanen' : `Premium sampai ${dateOnly(d.premiumUntil)}`

function grantPanel() {
  const user = el('input', { placeholder: 'Username login (bukan username Roblox)', maxLength: 21, spellcheck: false, autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'Username login' })
  const mode = el('select', { 'aria-label': 'Jenis pemberian' },
    el('option', { value: 'days', textContent: 'Tambah hari' }), el('option', { value: 'permanent', textContent: 'Permanen' }), el('option', { value: 'revoke', textContent: 'Cabut Premium' }))
  const days = el('input', { type: 'number', min: 1, max: 36500, value: 30, inputMode: 'numeric', 'aria-label': 'Jumlah hari' })
  const presets = el('div', { className: 'chips' }, ...[7, 30, 90, 180, 365].map((n) =>
    el('button', { type: 'button', className: 'chip', textContent: n === 365 ? '1 tahun' : n + ' hari', onclick: () => { mode.value = 'days'; days.value = n; sync() } })))
  const out = el('p', { className: 'muted note', role: 'status' })
  const check = el('button', { type: 'button', className: 'ghost', textContent: 'Cek akun' })
  const go = el('button', { textContent: 'Terapkan' })
  const form = el('form', { className: 'grant' }, user, mode, days, go, check)
  const sync = () => { days.hidden = presets.hidden = mode.value !== 'days'; go.textContent = mode.value === 'revoke' ? 'Cabut' : mode.value === 'permanent' ? 'Jadikan permanen' : 'Beri Premium' }
  mode.addEventListener('change', sync); sync()

  const call = async (body) => {
    const r = await fetch('/api/auth?action=grant', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-key': sessionStorage.getItem('ownerKey') || '' }, body: JSON.stringify(body) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    return d
  }
  const guarded = async (btn, msg, fn) => {
    btn.disabled = true; out.textContent = msg
    try { await fn() } catch (e) { out.textContent = e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server.' : e.message } finally { btn.disabled = false }
  }
  check.addEventListener('click', () => guarded(check, 'Memeriksa…', async () => {
    const d = await call({ username: user.value, mode: 'lookup' })
    out.textContent = `${d.username}: ${premiumText(d)}${d.roblox ? ` · Roblox: ${d.roblox}` : ''}`
  }))
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const m = mode.value, who = user.value.trim().toLowerCase().replace(/^@/, '')
    const label = m === 'days' ? `menambah ${Number(days.value)} hari Premium ke` : m === 'permanent' ? 'menjadikan Premium PERMANEN untuk' : 'mencabut Premium dari'
    if (!confirm(`Yakin ${label} "${who}"?`)) return
    guarded(go, 'Memproses…', async () => {
      const d = await call({ username: who, mode: m, days: Number(days.value) })
      out.textContent = `✓ ${d.username}: ${premiumText(d)}`
    })
  })
  return el('div', { className: 'panel' }, el('h3', { textContent: 'Beri Premium ke akun' }),
    el('p', { className: 'muted note', textContent: 'Masukkan username login pengguna. Hari ditambahkan ke sisa Premium yang masih aktif; "Permanen" tidak pernah habis.' }),
    form, presets, out)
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

  const rows = data.recent.map((v) => el('tr', {},
    el('td', { textContent: new Date(v.t).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) }),
    el('td', { className: 'ip' }, v.ip
      ? el('button', { type: 'button', className: 'ip-link', textContent: v.ip, title: 'Lihat detail IP', onclick: () => showIp(ipBox, v) })
      : '–'),
    el('td', { textContent: place(v) }),
    el('td', { textContent: v.device })))
  const ipBox = el('div', { className: 'ipd', hidden: true })
  const topList = (title, items) => el('div', {}, el('h3', { textContent: title }),
    items.length ? el('ol', {}, ...items.map(([k, n]) => el('li', {}, el('span', { textContent: k }), el('b', { textContent: num(n) })))) : el('p', { className: 'muted', textContent: 'Belum ada data.' }))

  const hours = data.hours ?? Array(24).fill(0)
  const accounts = data.accounts ?? []
  const hoursTotal = hours.reduce((a, b) => a + b, 0), hoursMax = Math.max(...hours)
  const peakHour = hours.indexOf(hoursMax)
  const peakText = hoursTotal
    ? `Paling ramai pukul ${pad2(peakHour)}.00–${pad2(peakHour + 1)}.00 WIB (${num(hoursMax)} kunjungan, ${Math.round((hoursMax / hoursTotal) * 100)}% dari ${num(hoursTotal)}). Dihitung sejak fitur ini dipasang.`
    : 'Belum ada data jam kunjungan. Dihitung sejak fitur ini dipasang.'

  const safeImg = (u) => typeof u === 'string' && u.startsWith('https://')
  const stalkCard = (u) => el('div', { className: 'stalk' },
    el('a', { className: 'card', href: `https://www.roblox.com/users/profile?username=${encodeURIComponent(u.name)}`, target: '_blank', rel: 'noopener', title: 'Buka profil Roblox' },
      safeImg(u.head) ? el('img', { src: u.head, alt: '', loading: 'lazy' }) : el('i'),
      el('span', {}, el('strong', { textContent: u.displayName || u.name }), el('small', { textContent: '@' + u.name }))),
    el('a', { href: `/?u=${encodeURIComponent(u.name)}`, target: '_blank', rel: 'noopener', textContent: 'Cek di checker' }))

  dash.replaceChildren(
    grantPanel(),
    el('div', { className: 'kpis' }, stat('Kunjungan hari ini', today.hits), stat('Pengunjung unik hari ini', today.unique), stat(`Kunjungan ${range} hari`, total), stat(`Unik (total harian, ${range} hari)`, uniq)),
    el('p', { className: 'muted note', textContent: 'Kunjungan = berapa kali halaman dibuka (sekali per sesi tab). Unik = jumlah kombinasi IP + browser yang berbeda per hari; 4 kunjungan dari 1 perangkat dihitung 1 unik.' }),
    el('div', { className: 'panel' }, el('div', { className: 'bar-head' }, el('h3', { textContent: 'Kunjungan harian' }), ranges),
      chart(data.days),
      el('p', { className: 'legend muted' }, el('i', { className: 'k-bar' }), 'Kunjungan ', el('i', { className: 'k-line' }), 'Pengunjung unik')),
    el('div', { className: 'tops panel' },
      topList(`Negara teratas (${range} hari)`, (data.countries ?? []).slice(0, 8).map(([c, n]) => [c === '??' ? 'Tidak diketahui' : country(c) || c, n])),
      topList('Kota teratas (kunjungan terakhir)', top(data.recent, (v) => v.city || 'Tidak diketahui'))),
    el('div', { className: 'panel' }, el('h3', { textContent: 'Jam tersibuk (WIB)' }),
      hoursChart(hours),
      el('p', { className: 'muted note', textContent: peakText })),
    el('div', { className: 'panel' }, el('h3', { textContent: `Akun paling sering dicek (${range} hari)` }),
      accounts.length
        ? el('ol', { className: 'rank' }, ...accounts.map((a, i) => el('li', {},
            el('span', {}, el('em', { textContent: `${i + 1}.` }), el('a', { href: `/?u=${encodeURIComponent(a.name)}`, target: '_blank', rel: 'noopener', textContent: a.name })),
            el('b', { textContent: `${num(a.n)}×` }))))
        : el('p', { className: 'muted', textContent: 'Belum ada data. Dihitung sejak fitur ini dipasang.' })),
    el('div', { className: 'panel' }, el('h3', { textContent: `Kunjungan terakhir (${data.recent.length})` }),
      ipBox,
      data.recent.length
        ? el('div', { className: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Waktu', 'Alamat IP', 'Lokasi', 'Perangkat'].map((t) => el('th', { textContent: t })))), el('tbody', {}, ...rows)))
        : el('p', { className: 'muted', textContent: 'Belum ada kunjungan tercatat.' })),
    el('div', { className: 'panel' }, el('h3', { textContent: `Akun yang baru dicek (${data.stalked.length}), tanpa sensor` }),
      data.stalked.length
        ? el('div', { className: 'grid' }, ...data.stalked.map(stalkCard))
        : el('p', { className: 'muted', textContent: 'Belum ada akun yang dicek.' })),
    ...(data.persistent ? [] : [el('p', { className: 'muted', textContent: 'Redis belum dipasang: data hanya di memori server ini dan hilang saat restart. Pasang Upstash/Vercel KV agar permanen.' })]),
  )
  dash.hidden = false
}

async function load(range = 14) {
  const key = sessionStorage.getItem('ownerKey')
  if (!key) return
  status.textContent = 'Memuat…'
  try {
    const r = await fetch(`/api/stats?days=${range}`, { headers: { 'x-owner-key': key } })
    const data = await r.json()
    if (!r.ok) throw Object.assign(new Error(data.error), { auth: r.status === 401 })
    render(data, range)
    login.hidden = true
    status.textContent = ''
  } catch (e) {
    if (e.auth) sessionStorage.removeItem('ownerKey')
    login.hidden = false
    dash.hidden = true
    status.textContent = e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server.' : e.message
  }
}

login.addEventListener('submit', (e) => {
  e.preventDefault()
  sessionStorage.setItem('ownerKey', keyInput.value)
  keyInput.value = ''
  load()
})
load()
