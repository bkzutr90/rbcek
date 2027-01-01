// Tab Kirim info di /admin (dibuka lewat /admin#info). Tampil/sembunyinya diatur transaksi.js.
import { toast } from './toast.js'

const MAX = 1900
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}

const input = el('textarea', { maxLength: MAX, placeholder: 'Tulis info di sini…' })
input.setAttribute('aria-label', 'Isi info')
const count = el('p', { className: 'muted' })
const body = el('span')
const picker = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: true })
picker.setAttribute('aria-label', 'Gambar (opsional)')
const thumbs = el('div')
const clear = el('button', { type: 'button', textContent: 'Hapus semua gambar', hidden: true })
let images = [] // data URL gambar terpilih
const button = el('button', { type: 'button', textContent: 'Kirim ke Discord' })
let sending = false

// textContent dipakai agar isi pesan tidak pernah dibaca sebagai HTML
function update() {
  body.textContent = input.value.trim() || (images.length ? '' : '(isi info)')
  count.textContent = `${input.value.length}/${MAX} karakter`
  button.disabled = sending || !(input.value.trim() || images.length)
  picker.disabled = clear.disabled = sending
  clear.hidden = !images.length
}
function setImages(value) {
  images = value
  if (!value.length) picker.value = ''
  thumbs.replaceChildren(...value.map((src, i) => el('img', { src, alt: `Gambar ${i + 1}` })))
  update()
}
const read = (f) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = reject
  reader.readAsDataURL(f)
})
let pick = 0
picker.addEventListener('change', async () => {
  const files = [...picker.files], mine = ++pick
  setImages([])
  if (!files.length) return
  if (files.length > 10 || files.some((f) => !picker.accept.split(',').includes(f.type)) || files.reduce((n, f) => n + f.size, 0) > 3 * 1024 * 1024) {
    picker.value = ''
    return toast.error('Maksimal 10 gambar (PNG, JPG, GIF, WEBP) dengan total 3 MB.')
  }
  try {
    const result = await Promise.all(files.map(read))
    if (mine === pick) setImages(result)
  } catch { toast.error('Gambar gagal dibaca.') }
})
clear.onclick = () => setImages([])
input.addEventListener('input', update)

button.onclick = async () => {
  if (!confirm('Kirim info ini ke Discord dan mention role?')) return
  sending = true
  input.readOnly = true
  update()
  toast.loading('Mengirim…')
  try {
    const r = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-key': sessionStorage.getItem('ownerKey') || '' }, body: JSON.stringify({ action: 'info-send', text: input.value, images }) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    input.value = ''
    setImages([])
    toast.ok('Info terkirim ke Discord')
  } catch (e) {
    toast.error(e instanceof TypeError || e instanceof SyntaxError ? 'Gagal terhubung ke server.' : e.message)
  } finally {
    sending = false
    input.readOnly = false
    update()
  }
}

document.querySelector('#kirim').replaceChildren(el('div', { className: 'panel' },
  el('h3', { textContent: 'Kirim info ke Discord' }),
  el('p', { className: 'muted', textContent: 'Bisa pakai format Discord (**tebal**, *miring*, emoji). Mention role otomatis ditambahkan di paling bawah.' }),
  input, count,
  el('p', { className: 'muted', textContent: 'Gambar (opsional, maksimal 10 dengan total 3 MB). Pilih sekaligus.' }), picker, clear,
  el('h3', { textContent: 'Pratinjau' }),
  el('div', { className: 'preview' }, body, '\n\n', el('span', { className: 'mention', textContent: '@mention role' }), thumbs),
  button))
update()
