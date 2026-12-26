const $ = (s) => document.querySelector(s)
const state = $('#state'), grid = $('#grid'), text = $('#text'), send = $('#send')
let ticket = ''
try { ticket = JSON.parse(sessionStorage.getItem('banding'))?.token || '' } catch {}

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n }
const when = (t) => (t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) + ' WIB' : '–')

async function call(message) {
  const t = await (await fetch('/api/token')).json()
  const r = await fetch('/api/auth?action=suspended', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-token': t.token },
    body: JSON.stringify({ token: ticket, text: message }),
  })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error)
  return d
}

function draw(d) {
  if (d.active) { grid.hidden = true; state.replaceChildren('Blokir sudah dibuka. ', el('a', { href: '/akun', textContent: 'Masuk lagi' })); return }
  grid.hidden = false
  state.textContent = d.rejected ? 'Banding ditolak.' : ''
  $('#reply').hidden = d.rejected
  $('#info').replaceChildren(...[['Akun', d.name], ['Status', 'Diblokir'], ['Alasan', d.reason || '–'], ['Diblokir pada', when(d.since)], ['Diblokir oleh', d.by || '–']]
    .flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]))
  $('#thread').replaceChildren(...d.msgs.map((m) => el('li', { className: m.from },
    el('b', { textContent: m.from === 'owner' ? 'Owner' : 'Kamu' }), el('small', { textContent: when(m.t) }), el('p', { textContent: m.text }))))
}

const refresh = async () => {
  try { draw(await call()) } catch (e) { state.replaceChildren(e.message + ' ', el('a', { href: '/akun', textContent: 'Masuk lagi' })) }
}

$('#reply').addEventListener('submit', async (e) => {
  e.preventDefault()
  send.disabled = true
  try { draw(await call(text.value.trim())); text.value = '' } catch (err) { state.textContent = err.message }
  send.disabled = false
})
text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#reply').requestSubmit() })
$('#out').addEventListener('click', () => { sessionStorage.removeItem('banding'); location.href = '/' })

if (ticket) { refresh(); setInterval(() => document.hidden || refresh(), 30000) }
else state.replaceChildren('Masuk dulu untuk melihat halaman ini. ', el('a', { href: '/akun', textContent: 'Masuk' }))
