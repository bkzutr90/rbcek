// Tombol akun di pojok kanan: kalau sudah login jadi bulatan avatar Roblox, tanpa Roblox jadi huruf pertama username
;(() => {
  const btns = [...document.querySelectorAll('.tb-acct')]
  if (!btns.length) return
  let ticket = 0

  const paint = (user) => btns.forEach((a) => {
    a.querySelector('.tb-ava')?.remove()
    a.classList.toggle('is-ava', Boolean(user))
    if (!user) {
      a.removeAttribute('title')
      a.removeAttribute('aria-label')
      return
    }
    const letter = document.createElement('b')
    letter.className = 'tb-ava'
    letter.textContent = user.name.charAt(0).toUpperCase()
    if (user.avatar) {
      const img = new Image()
      img.alt = ''
      img.onload = () => letter.replaceChildren(img) // gagal dimuat: tetap huruf
      img.src = user.avatar
    }
    a.title = user.name
    a.setAttribute('aria-label', 'Akun ' + user.name)
    a.append(letter)
  })

  const load = async () => {
    const mine = ++ticket
    try {
      const t = await (await fetch('/api/token')).json()
      const r = await fetch('/api/auth?action=me', { headers: { 'x-token': t.token } })
      if (!r.ok) return
      const { user } = await r.json()
      if (mine === ticket) paint(user)
    } catch {} // gagal: tombol tetap seperti semula
  }

  load()
  // Halaman akun/utama mengubah label saat masuk atau keluar: perbarui bulatannya
  const seen = new MutationObserver(load)
  document.querySelectorAll('.tb-acct .acct-label').forEach((n) => seen.observe(n, { childList: true }))
})()

// Navbar di HP: menu disembunyikan di balik tombol ☰
;(() => {
  const bar = document.querySelector('.topbar')
  const links = bar?.querySelector('.tb-links'), right = bar?.querySelector('.tb-right')
  if (!links || !right) return
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'tb-menu' })
  btn.append(document.createElement('i'))
  const set = (open) => {
    bar.classList.toggle('open', open)
    btn.setAttribute('aria-expanded', String(open))
    btn.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu')
  }
  set(false)
  btn.onclick = () => set(!bar.classList.contains('open'))
  links.addEventListener('click', () => set(false))
  document.addEventListener('click', (e) => { if (!bar.contains(e.target)) set(false) })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false) })
  right.append(btn)
  bar.classList.add('has-menu')
})()

// Lapisan gelombang bergerak (gayanya di bento.css)
;(() => {
  if (!document.body.matches('.home, .akun')) return
  const waves = Object.assign(document.createElement('div'), { className: 'waves' })
  waves.setAttribute('aria-hidden', 'true')
  waves.append(document.createElement('i'), document.createElement('i'))
  document.body.append(waves)
})()

// Ketuk avatar: menu Profil dan Keluar (hanya saat sudah login)
;(() => {
  const btn = document.querySelector('.topbar .tb-acct')
  if (!btn) return
  const el = (tag, props) => Object.assign(document.createElement(tag), props)
  const menu = el('div', { className: 'tb-drop', hidden: true })
  const name = el('b', {})
  const out = el('button', { type: 'button', className: 'tb-out', textContent: 'Keluar' })
  menu.append(name, el('a', { href: '/akun', textContent: 'Profil' }), out)
  btn.parentNode.append(menu)
  const set = (open) => {
    menu.hidden = !open
    btn.setAttribute('aria-expanded', String(open))
  }

  btn.addEventListener('click', (e) => {
    if (!btn.classList.contains('is-ava')) return // belum login: tetap ke halaman masuk
    e.preventDefault()
    const burger = document.querySelector('.topbar.open .tb-menu')
    burger?.click()
    name.textContent = btn.title
    set(menu.hidden)
  })
  document.addEventListener('click', (e) => { if (!btn.contains(e.target) && !menu.contains(e.target)) set(false) })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false) })

  out.onclick = async () => {
    out.disabled = true
    out.textContent = 'Keluar…'
    try {
      const t = await (await fetch('/api/token')).json()
      const r = await fetch('/api/auth?action=logout', { method: 'POST', headers: { 'x-token': t.token, 'Content-Type': 'application/json' }, body: '{}' })
      if (!r.ok) throw new Error()
      location.href = '/'
    } catch {
      out.disabled = false
      out.textContent = 'Gagal, coba lagi'
    }
  }
})()
