const $ = (s) => document.querySelector(s)
const form = $('#support-form'), send = $('#send'), status = $('#status'), list = $('#tickets')
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n }
const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) || empty } catch { return empty } }
const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)) } catch {} }
const remember = (id) => save('tiket', [id, ...load('tiket', []).filter((x) => x !== id)].slice(0, 30))

async function call(action, body) {
  const t = await (await fetch('/api/token')).json()
  const r = await fetch('/api/auth?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-token': t.token }, body: JSON.stringify(body) })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  return d
}
const say = (text, ok) => { status.textContent = text; status.dataset.ok = ok ? '1' : '' }

// Tombol salin Ticket ID
function copyButton(id) {
  const b = el('button', { type: 'button', className: 'copy', textContent: '📋 Salin ID' })
  b.addEventListener('click', async (e) => {
    e.preventDefault() // di dalam summary: jangan ikut membuka/menutup tiket
    try { await navigator.clipboard.writeText(id); b.textContent = '✓ Tersalin' } catch { b.textContent = 'Gagal, salin manual' }
    setTimeout(() => { b.textContent = '📋 Salin ID' }, 2000)
  })
  return b
}

function card(t, open) {
  const lastReply = [...t.msgs].reverse().find((m) => m.from === 'owner')?.t || 0
  const unread = lastReply > (load('tiket-dibaca', {})[t.id] || 0)
  const input = el('textarea', { rows: 2, maxLength: 1000, required: true, placeholder: 'Tulis balasan…' })
  const reply = el('form', {}, input, el('button', { textContent: 'Balas' }))
  reply.addEventListener('submit', async (e) => {
    e.preventDefault()
    try { await call('ticket-reply', { id: t.id, text: input.value }); await refresh(t.id) } catch (err) { say(err.message) }
  })
  const d = el('details', { open },
    el('summary', {}, el('b', { textContent: t.id }), copyButton(t.id), el('span', { className: 'badge ' + t.status, textContent: t.status }), unread ? el('span', { className: 'new', textContent: 'Balasan baru' }) : '', el('small', { textContent: `${t.category}, ${when(t.created)}` })),
    el('div', { className: 'chat' }, ...t.msgs.map((m) => el('div', { className: 'bubble ' + (m.from === 'owner' ? 'owner' : 'user') },
      el('b', { textContent: m.from === 'owner' ? 'Admin' : 'Kamu' }), el('p', { textContent: m.text }), el('time', { textContent: when(m.t) })))),
    reply)
  d.dataset.id = t.id
  const read = () => { if (!d.open || !lastReply) return; save('tiket-dibaca', { ...load('tiket-dibaca', {}), [t.id]: lastReply }); d.querySelector('.new')?.remove() }
  d.addEventListener('toggle', read)
  return d
}

async function refresh(openId) {
  // jangan gambar ulang saat pengguna sedang mengetik balasan
  if (!openId && [...list.querySelectorAll('textarea')].some((x) => x.value)) return
  const open = new Set([...list.querySelectorAll('details[open]')].map((d) => d.dataset.id).concat(openId || []))
  try {
    const { items } = await call('tickets', { ids: load('tiket', []) })
    list.replaceChildren(...(items.length ? items.map((t) => card(t, open.has(t.id))) : [el('p', { className: 'muted', textContent: 'Belum ada tiket.' })]))
    return items
  } catch (e) { list.replaceChildren(el('p', { className: 'muted', textContent: e.message })) }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  send.disabled = true
  say('Mengirim…', true)
  try {
    const { id } = await call('support', Object.fromEntries(new FormData(form)))
    remember(id)
    form.reset()
    say(`Tiket ${id} dibuat. Simpan ID ini. `, true)
    status.append(copyButton(id))
    await refresh(id)
  } catch (err) { say(err.message) }
  send.disabled = false
})

$('#find').addEventListener('submit', async (e) => {
  e.preventDefault()
  const id = e.target.elements.namedItem("id").value.trim().toUpperCase()
  const found = (await call('tickets', { ids: [id] }).catch(() => ({ items: [] }))).items.some((t) => t.id === id)
  if (!found) return say('Ticket ID tidak ditemukan.')
  remember(id)
  e.target.reset()
  await refresh(id)
})

refresh()
setInterval(() => document.hidden || refresh(), 30000)

// Sudah login: isi username otomatis
;(async () => {
  try {
    const t = await (await fetch('/api/token')).json()
    const { user } = await (await fetch('/api/auth?action=me', { headers: { 'x-token': t.token } })).json()
    const field = form.elements.namedItem('username')
    if (user && !field.value) field.value = field.defaultValue = user.name
  } catch {}
})()
