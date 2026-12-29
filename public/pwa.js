if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})

// Tombol "Install" di topbar
;(() => {
  const links = document.querySelector('.tb-links')
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone
  if (!links || installed) return

  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'tb-install', textContent: 'Install' })
  links.append(btn)

  let prompt = null
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e })
  addEventListener('appinstalled', () => btn.remove())

  // Browser tanpa prompt otomatis (iPhone, Firefox, browser dalam aplikasi): tampilkan caranya
  const showHelp = () => {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const steps = ios
      ? ['Buka situs ini di Safari.', 'Ketuk tombol Bagikan (kotak dengan panah ke atas).', 'Pilih “Tambah ke Layar Utama”, lalu ketuk “Tambah”.']
      : ['Buka situs ini di Chrome atau Edge.', 'Buka menu browser (⋮ atau ⋯).', 'Pilih “Instal aplikasi” atau “Tambahkan ke layar utama”.']
    const dlg = document.createElement('dialog')
    dlg.className = 'install-dlg'
    dlg.innerHTML = '<h2>Install Cek Roblox</h2><ol>' + steps.map((s) => `<li>${s}</li>`).join('') + '</ol><form method="dialog"><button>Mengerti</button></form>'
    dlg.addEventListener('close', () => dlg.remove())
    document.body.append(dlg)
    dlg.showModal()
  }

  btn.addEventListener('click', async () => {
    if (!prompt) return showHelp()
    const p = prompt
    prompt = null // prompt hanya bisa dipakai sekali
    p.prompt()
    await p.userChoice
  })
})()
