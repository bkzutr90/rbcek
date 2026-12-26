import './glass.css'

// Satu pintu untuk semua notifikasi. Pesan "aksi" saling menggantikan (Memuat… -> hasil).
const box = document.createElement('div')
box.className = 'tst-box'
box.setAttribute('aria-live', 'polite')
box.popover = 'manual' // top layer: tetap terlihat saat <dialog> terbuka
document.body.append(box)

let current

function raise() {
  if (!box.showPopover) return
  if (box.matches(':popover-open')) box.hidePopover()
  box.showPopover()
}

function remove(node) {
  if (!node) return
  clearTimeout(node.timer)
  if (node === current) current = null
  node.remove()
}

function show(message, type = 'info', duration) {
  remove(current)
  if (!message) return
  const node = document.createElement('div')
  node.className = 'tst tst-' + type
  if (type === 'error') node.setAttribute('role', 'alert')
  const text = document.createElement('span')
  text.textContent = message
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '×'
  close.setAttribute('aria-label', 'Tutup notifikasi')
  close.onclick = () => remove(node)
  node.append(text, close)
  box.append(node)
  raise()
  current = node
  const ms = duration ?? { error: 6000, loading: 0 }[type] ?? 3500
  if (ms) node.timer = setTimeout(() => remove(node), ms)
}

export const toast = {
  info: (m, ms) => show(m, 'info', ms),
  ok: (m, ms) => show(m, 'ok', ms),
  error: (m, ms) => show(m, 'error', ms),
  loading: (m) => show(m, 'loading'),
  // hanya menutup pesan "memuat", hasil sukses/gagal tidak ikut terhapus
  done: () => { if (current?.classList.contains('tst-loading')) remove(current) },
}
