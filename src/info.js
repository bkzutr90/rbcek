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
const picker = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' })
picker.setAttribute('aria-label', 'Gambar (opsional)')
const thumb = el('img', { alt: 'Pratinjau gambar', hidden: true })
const clear = el('button', { type: 'button', textContent: 'Hapus gambar', hidden: true })
let image = '' // data URL gambar terpilih
const button = el('button', { type: 'button', textContent: 'Kirim ke Discord' })
let sending = false

// textContent dipakai agar isi pesan tidak pernah dibaca sebagai HTML
function update() {
  body.textContent = input.value.trim() || (image ? '' : '(isi info)')
  count.textContent = `${input.value.length}/${MAX} karakter`
  button.disabled = sending || !(input.value.trim() || image)
  picker.disabled = clear.disabled = sending
  thumb.hidden = clear.hidden = !image
  if (image) thumb.src = image
  else thumb.removeAttribute('src')
}
function setImage(value) {
  image = value
  if (!value) picker.value = ''
  update()
}
picker.addEventListener('change', () => {
  const f = picker.files[0]
  setImage('')
  if (!f) return
  if (!picker.accept.split(',').includes(f.type) || f.size > 3 * 1024 * 1024) return toast.error('Pakai PNG, JPG, GIF, atau WEBP maksimal 3 MB.')
  const reader = new FileReader()
  reader.onload = () => setImage(reader.result)
  reader.onerror = () => toast.error('Gambar gagal dibaca.')
  reader.readAsDataURL(f)
})
clear.onclick = () => setImage('')
input.addEventListener('input', update)

button.onclick = async () => {
  if (!confirm('Kirim info ini ke Discord dan mention role?')) return
  sending = true
  input.readOnly = true
  update()
  toast.loading('Mengirim…')
  try {
    const r = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-key': sessionStorage.getItem('ownerKey') || '' }, body: JSON.stringify({ action: 'info-send', text: input.value, ...(image && { image }) }) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    input.value = ''
    image = picker.value = ''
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
  el('p', { className: 'muted', textContent: 'Gambar (opsional, maksimal 3 MB)' }), picker, clear,
  el('h3', { textContent: 'Pratinjau' }),
  el('div', { className: 'preview' }, body, '\n\n', el('span', { className: 'mention', textContent: '@mention role' }), thumb),
  button))
update()
