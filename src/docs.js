import { toast } from './toast.js'

const $ = (s) => document.querySelector(s)
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter(Boolean))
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

const origin = location.origin
document.querySelectorAll('[data-origin]').forEach((n) => { n.textContent = origin })

const url = `${origin}/api/v1/cek?username=Roblox`
const samples = {
  curl: `curl -H "Authorization: Bearer KUNCI_API" \\\n  "${url}"`,
  js: `const res = await fetch('${url}', {\n  headers: { Authorization: 'Bearer ' + process.env.KUNCI_API },\n})\nconsole.log(res.status, await res.json())`,
  py: `import os, requests\n\nres = requests.get(\n    "${url}",\n    headers={"Authorization": "Bearer " + os.environ["KUNCI_API"]},\n    timeout=30,\n)\nprint(res.status_code, res.json())`,
}
const tabs = document.querySelectorAll('[data-lang]')
const pick = (lang) => {
  $('#sample code').textContent = samples[lang]
  tabs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)))
}
tabs.forEach((b) => b.addEventListener('click', () => pick(b.dataset.lang)))
pick('curl')

// Tab halaman: satu bagian tampil, mengikuti #hash
const links = [...document.querySelectorAll('.docs nav a')]
function openTab() {
  const current = links.find((a) => a.hash === location.hash) || links[0]
  links.forEach((a) => {
    const on = a === current
    a.toggleAttribute('aria-current', on)
    $(a.hash).hidden = !on
  })
  current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
addEventListener('hashchange', openTab)
openTab()

const box = $('#key')
const netError = (e) => (e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server. Coba lagi.' : e.message)
async function call(body) {
  const r = await post('apikey', body)
  const d = await r.json()
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status })
  return d
}
function button(textContent, body, done, className, ask) {
  const b = el('button', { type: 'button', textContent, className })
  b.addEventListener('click', async () => {
    if (ask && !confirm(ask)) return
    b.disabled = true
    toast.loading('Memproses…')
    try { draw(await call(body())); toast.ok(done) } catch (e) { toast.error(netError(e)) } finally { toast.done(); b.disabled = false }
  })
  return b
}
// Kunci tersembunyi secara default. Menampilkannya wajib lewat kode DM dari bot.
function keyView(d) {
  const code = el('code', { textContent: d.key || `rk_••••••••••••${d.tail}` })
  const main = el('button', { type: 'button', textContent: d.key ? 'Salin' : 'Tampilkan' })
  const hint = el('p', { className: 'muted', hidden: true })
  const input = el('input', { inputMode: 'numeric', maxLength: 6, placeholder: 'Kode 6 digit', ariaLabel: 'Kode dari bot', autocomplete: 'one-time-code' })
  const verify = el('button', { type: 'button', className: 'primary', textContent: 'Verifikasi' })
  const form = el('div', { className: 'row', hidden: true }, input, verify)
  const act = (btn, fn) => btn.addEventListener('click', async () => {
    btn.disabled = true
    try { await fn() } catch (e) { toast.error(netError(e)) } finally { toast.done(); btn.disabled = false }
  })
  act(main, async () => {
    if (d.key) { await navigator.clipboard.writeText(d.key); return toast.ok('Tersalin ✓') }
    hint.hidden = false
    if (!d.discord) return hint.replaceChildren('Wajib tautkan Discord dulu. ', el('a', { href: '/akun', textContent: 'Tautkan di halaman Akun' }), '.')
    if (!d.canShow) return hint.replaceChildren('Kunci ini dibuat dengan versi lama. Klik "Ganti kunci" sekali, lalu klik "Tampilkan".')
    toast.loading('Mengirim kode…')
    await call({ op: 'code' })
    hint.replaceChildren('Masukkan kode yang dikirim bot ke DM Discord kamu.')
    form.hidden = false
    main.textContent = 'Kirim ulang kode'
    input.focus()
  })
  act(verify, async () => draw(await call({ op: 'show', code: input.value })))
  const hide = d.key && el('button', { type: 'button', textContent: 'Sembunyikan' })
  if (hide) hide.addEventListener('click', () => draw({ ...d, key: undefined }))
  return el('div', {}, el('div', { className: 'newkey' }, ...[code, main, hide].filter(Boolean)), hint, form)
}
function draw(d) {
  const ips = el('textarea', { id: 'ips', rows: 4, value: d.ips.join('\n'), placeholder: 'Satu IP per baris, maks. 5' })
  box.replaceChildren(...[
    el('p', { textContent: d.tail ? `Kunci aktif: rk_…${d.tail}. Terpakai hari ini ${d.used} dari ${d.limit}.` : 'Belum ada kunci API.' }),
    d.tail && keyView(d),
    el('div', { className: 'row' }, ...[
      button(d.tail ? 'Ganti kunci' : 'Buat kunci', () => ({ op: 'create' }), 'Kunci baru dibuat ✓', 'primary', d.tail && 'Ganti kunci? Kunci lama langsung tidak berlaku.'),
      d.tail && button('Cabut kunci', () => ({ op: 'revoke' }), 'Kunci dicabut ✓', '', 'Cabut kunci? Semua request dengan kunci ini akan ditolak.'),
    ].filter(Boolean)),
    d.tail && el('label', { htmlFor: 'ips', textContent: 'Whitelist IP server' }),
    d.tail && ips,
    d.tail && el('p', { className: 'muted', textContent: `IP perangkatmu sekarang: ${d.yourIp}. Isi dengan IP server pemanggil API. Tanpa IP, semua request ditolak.` }),
    d.tail && el('div', { className: 'row' }, button('Simpan IP', () => ({ op: 'ips', ips: ips.value.split(/[\s,]+/) }), 'Whitelist disimpan ✓', 'primary')),
  ].filter(Boolean))
}
call().then(draw).catch((e) => box.replaceChildren(
  el('p', { textContent: netError(e) }),
  el('a', { href: '/akun', textContent: e.status === 402 ? 'Lihat Premium di halaman Akun' : 'Masuk di halaman Akun' }),
))
