// Tab Transaksi di /admin (dibuka lewat /admin#transaksi)
import { toast } from './toast.js'

const box = document.querySelector('#trx')
const tabs = document.querySelectorAll('.atabs a')
const LABEL = { all: 'Semua', pending: 'Pending', sukses: 'Sukses', gagal: 'Gagal', cek: 'Tidak sesuai' }
const VIA = { tako: 'Tako', saweria: 'Saweria', hadiah: 'Hadiah' }
let items = [], filter = 'all', page = 0

// Data dipasang lewat textContent/append, jadi aman dari XSS
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const btn = (textContent, onclick) => el('button', { type: 'button', textContent, onclick })
const rupiah = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID')
const time = (t) => (t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) : '–')

async function api(path, body) {
  const r = await fetch('/api/users' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-owner-key': sessionStorage.getItem('ownerKey') || '', ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Server membalas HTTP ${r.status}.`)
  return d
}

async function run(fn) {
  toast.loading('Memuat…')
  try { await fn(); toast.done() } catch (e) { toast.done(); toast.error(e.message) }
}
const load = () => run(async () => { items = (await api('?tx=1')).items; draw() })

function draw() {
  const of = (k) => (k === 'all' ? items : items.filter((x) => x.status === k))
  const rows = of(filter)
  const pages = Math.max(1, Math.ceil(rows.length / 15))
  page = Math.min(page, pages - 1)
  const prev = btn('◀', () => { page--; draw() }), next = btn('▶', () => { page++; draw() })
  prev.disabled = page === 0
  next.disabled = page >= pages - 1
  const remove = (x) => btn('Hapus', () => {
    if (confirm(`Hapus ${rupiah(x.amount)} dari ${x.buyer} dari daftar tidak sesuai?`)) run(async () => { await api('', { action: 'unmatched-delete', id: x.id }); await load() })
  })

  box.replaceChildren(el('div', { className: 'panel' },
    el('h3', { textContent: 'Transaksi' }),
    el('p', { className: 'muted', textContent: `Total pemasukan tercatat: ${rupiah([...of('sukses'), ...of('cek')].reduce((n, x) => n + x.amount, 0))}` }),
    el('div', { className: 'trx-bar' },
      ...Object.entries(LABEL).map(([k, label]) => Object.assign(btn(`${label} (${of(k).length})`, () => { filter = k; page = 0; draw() }), { className: k === filter ? 'on' : '' })),
      btn('Muat ulang', load),
      btn('Cek pending ke Tako', () => run(async () => {
        const d = await api('', { action: 'tx-check' })
        await load()
        toast.ok(`${d.checked} dicek, ${d.done} lunas${d.failed ? `, ${d.failed} gagal dicek` : ''}.`)
      }))),
    el('div', { className: 'trx-bar' }, prev, el('span', { className: 'muted', textContent: `Halaman ${page + 1}/${pages}` }), next),
    rows.length
      ? el('div', { className: 'table-wrap' }, el('table', {},
        el('thead', {}, el('tr', {}, ...['Waktu', 'Pembeli', 'Untuk', 'Jumlah', 'Via', 'Status', 'Keterangan', ''].map((textContent) => el('th', { textContent })))),
        el('tbody', {}, ...rows.slice(page * 15, (page + 1) * 15).map((x) => el('tr', {},
          ...[time(x.t), x.buyer || '–', x.target || '–', rupiah(x.amount), VIA[x.via] || '–'].map((textContent) => el('td', { textContent })),
          el('td', {}, el('b', { className: 'st ' + x.status, textContent: LABEL[x.status] })),
          el('td', { textContent: x.note || '–' }),
          el('td', {}, ...(x.status === 'cek' ? [remove(x)] : [])))))))
      : el('p', { className: 'muted', textContent: 'Belum ada transaksi di sini.' })))
}

// Tampil hanya kalau sudah masuk (class "in" dipasang admin.js) dan hash-nya #transaksi
let shown = false
function route() {
  const on = location.hash === '#transaksi'
  document.body.classList.toggle('trx', on)
  document.body.classList.toggle('info', location.hash === '#info') // tab Kirim info (info.js)
  const current = on || location.hash === '#info' ? location.hash : '#atas'
  tabs.forEach((a) => {
    const href = a.getAttribute('href')
    if (href === current) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  const visible = on && document.body.classList.contains('in')
  if (visible && !shown) load()
  shown = visible
}
addEventListener('hashchange', () => {
  route()
  // #backup ada di dashboard yang tersembunyi saat tab Transaksi aktif, jadi digulir setelah ditampilkan
  if (location.hash === '#backup') document.querySelector('#backup')?.scrollIntoView()
})
new MutationObserver(route).observe(document.body, { attributeFilter: ['class'] })
route()
