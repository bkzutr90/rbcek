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
const button = el('button', { type: 'button', textContent: 'Kirim ke Discord' })
let sending = false

// textContent dipakai agar isi pesan tidak pernah dibaca sebagai HTML
function update() {
  body.textContent = input.value.trim() || '(isi info)'
  count.textContent = `${input.value.length}/${MAX} karakter`
  button.disabled = sending || !input.value.trim()
}
input.addEventListener('input', update)

button.onclick = async () => {
  if (!confirm('Kirim info ini ke Discord dan mention role?')) return
  sending = true
  input.readOnly = true
  update()
  toast.loading('Mengirim…')
  try {
    const r = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-key': sessionStorage.getItem('ownerKey') || '' }, body: JSON.stringify({ action: 'info-send', text: input.value }) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    input.value = ''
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
  el('h3', { textContent: 'Pratinjau' }),
  el('div', { className: 'preview' }, body, '\n\n', el('span', { className: 'mention', textContent: '@mention role' })),
  button))
update()
