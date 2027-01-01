// Halaman satu tiket: /tiket#TK-XXXXXXXXXX (link dari email dan DM)
const box = document.querySelector('#ticket')
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n }
const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) || empty } catch { return empty } }
const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)) } catch {} }
const message = (textContent) => box.replaceChildren(el('p', { className: 'muted', textContent }))
const id = () => location.hash.slice(1).toUpperCase()
let seen = ''

async function call(action, body) {
  const t = await (await fetch('/api/token')).json()
  const r = await fetch('/api/auth?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-token': t.token }, body: JSON.stringify(body) })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  return d
}

// Kolom balasan dibuat sekali, supaya ketikan tidak hilang saat percakapan diperbarui
const head = el('p', {}), chat = el('div', { className: 'chat' }), note = el('p', { className: 'muted fine', role: 'status' })
const input = el('textarea', { rows: 2, maxLength: 1000, required: true, placeholder: 'Tulis balasan…' })
const button = el('button', { textContent: 'Balas' })
const form = el('form', {}, input, button)
form.addEventListener('submit', async (e) => {
  e.preventDefault()
  button.disabled = true
  try { await call('ticket-reply', { id: id(), text: input.value }); input.value = ''; note.textContent = ''; await refresh() } catch (err) { note.textContent = err.message }
  button.disabled = false
})
const view = el('details', { open: true }, el('summary', {}, head), chat, form, note)

async function refresh() {
  const want = id()
  if (!want) return message('Link tidak lengkap. Buka lagi link dari email, atau cari tiketmu di halaman Bantuan.')
  try {
    const t = (await call('tickets', { ids: [want] })).items.find((x) => x.id === want)
    if (!t) return message('Tiket tidak ditemukan. Tiket disimpan 180 hari.')
    head.replaceChildren(el('b', { textContent: t.id }), ' ', el('span', { className: 'badge ' + t.status, textContent: t.status }), ' ', el('small', { textContent: `${t.category}, ${when(t.created)}` }))
    const stamp = want + JSON.stringify(t.msgs)
    if (stamp !== seen) {
      seen = stamp
      chat.replaceChildren(...t.msgs.map((m) => el('div', { className: 'bubble ' + (m.from === 'owner' ? 'owner' : 'user') },
        el('b', { textContent: m.from === 'owner' ? 'Admin' : 'Kamu' }), el('p', { textContent: m.text }), el('time', { textContent: when(m.t) }))))
    }
    if (!view.isConnected) { box.replaceChildren(view); chat.scrollTop = chat.scrollHeight }
    // Disimpan di browser ini supaya muncul juga di "Tiket saya", dan ditandai sudah dibaca
    save('tiket', [want, ...load('tiket', []).filter((x) => x !== want)].slice(0, 30))
    const last = [...t.msgs].reverse().find((m) => m.from === 'owner')?.t
    if (last) save('tiket-dibaca', { ...load('tiket-dibaca', {}), [want]: last })
  } catch (e) { if (!view.isConnected) message(e.message) }
}

window.addEventListener('hashchange', refresh)
refresh()
setInterval(() => document.hidden || refresh(), 30000)
