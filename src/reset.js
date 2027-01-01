import './akun-extra.css'

const $ = (id) => document.getElementById(id)
// Token ada di bagian # supaya tidak tercatat di log server; dihapus dari alamat setelah dibaca
const link = location.hash.slice(1)
history.replaceState(null, '', location.pathname)
const say = (text) => ($('info').textContent = text)

if (!link) {
  say('Link tidak lengkap. Buka lagi link dari email, atau minta yang baru lewat Lupa Password.')
  $('form').hidden = true
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  if ($('pw').value !== $('pw2').value) return say('Kedua password belum sama.')
  $('btn').disabled = true
  say('Menyimpan…')
  try {
    const t = await (await fetch('/api/token')).json()
    const r = await fetch('/api/auth?action=reset-link', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-token': t.token }, body: JSON.stringify({ link, password: $('pw').value }) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error)
    say('Password diperbarui. Membuka akunmu…')
    $('form').hidden = true
    setTimeout(() => location.replace('/akun'), 1200)
  } catch (err) {
    say(err instanceof TypeError || err instanceof SyntaxError ? 'Gagal terhubung ke server. Coba lagi.' : err.message)
    $('btn').disabled = false
  }
})
