// Ganti bahasa ID/EN. Default: Indonesia. Kunci kamus = teks Indonesia persis seperti di halaman.
;(() => {
  const D = {
    'Beranda':'Home','Bantuan':'Support','Jasa':'Services','Masuk':'Log in','Keluar':'Log out','Keluar…':'Logging out…','Profil':'Profile','Buka menu':'Open menu','Tutup menu':'Close menu','Tutup':'Close',
    'Memeriksa server':'Checking server','Server bermasalah':'Server issues',
    '⚡ Cek akun Roblox sekarang!':'⚡ Check a Roblox account now!','Cek informasi akun Roblox dengan cepat dan mudah, hasilnya dalam hitungan detik.':'Look up Roblox account info quickly and easily, with results in seconds.','Gratis':'Free','Mudah dipakai':'Easy to use',
    'Username, ID, atau link profil Roblox':'Roblox username, ID, or profile link','Masukkan username Roblox…':'Enter a Roblox username…','Cek sekarang':'Check now',
    '📢 Pengumuman':'📢 Announcements','Lihat Semua →':'View all →','Dilarang membuat akun alt':'Alt accounts are not allowed','Satu orang cukup pakai satu akun. Jangan membuat akun tambahan.':'One account per person. Do not create extra accounts.','Kode redeem Premium gratis':'Free Premium redeem codes','Join server Discord kami untuk dapat info kodenya.':'Join our Discord server to get the code info.','🎁 Mau Premium gratis 3 hari?':'🎁 Want 3 days of free Premium?','Tulis ulasanmu. Kalau disetujui, Premium langsung aktif.':'Write a review. Once approved, Premium activates right away.','Tulis ulasan':'Write a review',
    'Open jasa':'Open for work','Mau punya website atau bot Discord sendiri?':'Want your own website or Discord bot?','Saya bisa buatkan. Lihat jasanya →':'I can build it. See services →','Privasi & FAQ':'Privacy & FAQ',
    'Kebijakan baru Roblox':'New Roblox policy','Sekarang cek akun perlu login. Gratis 3x per bulan, plus 4x setelah verifikasi akun Roblox, total 7x. Bisa juga cek lewat bot Discord dengan /cek, setelah Discord tertaut di halaman Akun (khusus Premium atau Roblox terverifikasi).':'Checking accounts now requires login. You get 3 free checks a month, plus 4 after verifying your Roblox account, 7 in total. You can also use /cek in our Discord bot after linking Discord on the Account page (Premium or verified Roblox only).',
    'Mengerti':'Got it','Jangan tampilkan lagi hari ini':'Don’t show again today','Masuk untuk mengecek':'Log in to check','Cek akun perlu login. Akun gratis mendapat 3x cek setiap bulan, plus 4x lagi setelah verifikasi akun Roblox.':'Login is required. Free accounts get 3 checks a month, plus 4 more after verifying a Roblox account.','Daftar gratis':'Sign up free',
    'Dapatkan 4x cek lagi':'Get 4 more checks','Cek tanpa verifikasi bulan ini sudah habis. Verifikasi akun Roblox sekali saja (tempel kode di bio) untuk menambah jatah jadi 7x per bulan.':'You’ve used this month’s unverified checks. Verify your Roblox account once (paste a code in your bio) to get 7 per month.','Verifikasi sekarang':'Verify now','Berlangganan Premium':'Get Premium',
    'Kuota bulan ini habis':'This month’s quota is used up','7x cek gratis sudah terpakai. Kuota terisi lagi tanggal 1, atau berlangganan Premium untuk cek tanpa batas.':'All 7 free checks are used. The quota resets on the 1st, or get Premium for unlimited checks.','Nanti saja':'Maybe later',
    'Premium aktif: cek tanpa batas.':'Premium active: unlimited checks.','Cek tanpa batas':'Get unlimited checks',
    'Akun diblokir':'Account banned','Akun ini diblokir':'This account is banned','Teman':'Friends','Pengikut':'Followers','Mengikuti':'Following','Dibuat':'Created','Umur akun':'Account age','Baru dibuat':'Just created','Tipe avatar':'Avatar type','Grup utama':'Primary group','Badge Roblox':'Roblox badges','Negara':'Country','Bahasa':'Language',
    'Offline (atau status disembunyikan)':'Offline (or status hidden)','Tidak diketahui':'Unknown','Tidak diketahui (data status tidak tersedia)':'Unknown (status data unavailable)','Online (sedang bermain':'Online (playing','Gabung ke server ini':'Join this server','Buka halaman game':'Open game page',
    'Bio kosong atau tidak tersedia.':'Bio is empty or unavailable.','Nama pengguna sebelumnya':'Previous usernames','Tidak tersedia (akun dibanned).':'Unavailable (account banned).','Tidak dapat dimuat.':'Could not load.','Tidak ada.':'None.','Buka di Roblox':'Open on Roblox','Lihat di Roblox':'View on Roblox',
    'Salin link':'Copy link','Link disalin ✓':'Link copied ✓','Gagal menyalin':'Copy failed','Unduh kartu':'Download card','Kartu diunduh ✓':'Card downloaded ✓','Bagikan':'Share','Gagal, coba lagi':'Failed, try again',
    'Grup':'Groups','Dipakai':'Wearing','Game buatan':'Created games','Favorit':'Favorites','Muat lagi':'Load more','Memuat…':'Loading…','Coba lagi':'Try again','Belum bergabung ke grup.':'Not in any groups.','Grup tidak dapat dimuat.':'Could not load groups.','Tidak ada data yang bisa ditampilkan.':'Nothing to show.','Pilih salah satu tab di atas untuk melihat isinya.':'Pick a tab above to see its contents.',
    'Belum ada':'None yet','yang di-stalking👀':'being stalked yet👀','Telah di-stalking👀':'Just got stalked👀','Ulasan':'Reviews','Slot iklan tersedia':'Ad slot available','Pasang iklan untuk brand-mu disini.':'Advertise your brand here.','Bannermu tampil di halaman utama, tempat orang datang untuk cek akun.':'Your banner appears on the home page, where people come to check accounts.','Hubungi kami →':'Contact us →',
    'Link tidak valid.':'Invalid link.','Hanya link roblox.com yang didukung.':'Only roblox.com links are supported.','Link tidak dikenali. Contoh: roblox.com/users/123456/profile':'Unrecognized link. Example: roblox.com/users/123456/profile','Mencari akun…':'Searching…','Gagal terhubung ke server. Coba lagi.':'Could not reach the server. Try again.',
    'Username berisi 3–20 huruf, angka, atau garis bawah.':'Usernames are 3–20 letters, numbers, or underscores.','Masuk dulu untuk mengecek akun.':'Log in to check accounts.','Masuk dulu untuk melihat daftar ini.':'Log in to see this list.','Cek tanpa verifikasi sudah habis. Verifikasi akun Roblox untuk lanjut.':'Unverified checks are used up. Verify your Roblox account to continue.','Permintaan tidak valid.':'Invalid request.','Permintaan ditolak.':'Request denied.','Sesi cek sudah berakhir. Klik “Cek sekarang” lagi.':'Check session expired. Click “Check now” again.','Terlalu banyak permintaan. Coba lagi sekitar 1 menit.':'Too many requests. Try again in about a minute.','Sesi kedaluwarsa. Muat ulang halaman.':'Session expired. Reload the page.','Database (Redis) belum diatur di server.':'The server database is not configured.','API_SECRET belum diatur di server.':'The server is not configured.'
  }
  const MONTHS = { Januari:'January', Februari:'February', Maret:'March', Mei:'May', Juni:'June', Juli:'July', Agustus:'August', Oktober:'October', Desember:'December' }
  const R = [
    [/^Sisa cek gratis: (\d+) dari (\d+)\.$/, 'Free checks left: $1 of $2.'],
    [/^Sisa kuota gratis bulan ini: (\d+) dari (\d+)\.$/, 'Free quota left this month: $1 of $2.'],
    [/^Verifikasi untuk tambah (\d+)x$/, 'Verify to get $1 more'],
    [/^Akun “(.+)” tidak ditemukan\.$/, 'Account “$1” was not found.'],
    [/^Akun dengan ID (\d+) tidak ditemukan\.$/, 'No account found with ID $1.'],
    [/^Kuota gratis (\d+)x bulan ini sudah habis\.$/, 'Your $1 free checks this month are used up.'],
    [/^Jumlah: (.+)\. Daftar nama hanya bisa dilihat di Roblox setelah login\.$/, 'Count: $1. The name list is only visible on Roblox after logging in.'],
    [/^Total RAP yang sudah dimuat: (.+)$/, 'Total RAP loaded: $1'],
    [/^(\d) dari 5 bintang$/, '$1 out of 5 stars'],
    [/^Akun (.+)$/, 'Account $1'],
    [/^(?=.*\(.+ hari\)$)(.*)$/, (s) => s.replace(/tahun/g, 'years').replace(/bulan/g, 'months').replace(/hari/g, 'days').replace('Baru dibuat', 'Just created')],
    [/^\d{1,2} (Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember) \d{4}/, (s) => s.replace(/[A-Z][a-z]+/, (m) => MONTHS[m] || m)],
  ]
  let lang = 'id'
  try { if (localStorage.getItem('lang') === 'en') lang = 'en' } catch {}

  const en = (s) => {
    const k = s.trim()
    if (!k) return s
    if (D[k]) return s.replace(k, () => D[k])
    for (const [re, to] of R) if (re.test(k)) return s.replace(k, () => k.replace(re, to))
    return s
  }
  window.t = (s) => (lang === 'en' ? en(s) : s)
  window.getLang = () => lang

  // Simpan teks asli supaya bisa balik ke Indonesia tanpa muat ulang
  const memo = new WeakMap()
  const ATTR = ['placeholder', 'aria-label', 'title']
  const swap = (node, key, read, write) => {
    const m = memo.get(node) || memo.set(node, {}).get(node)
    const now = read()
    if (!m[key] || now !== m[key].out) m[key] = { src: now }
    m[key].out = window.t(m[key].src)
    if (m[key].out !== now) write(m[key].out)
  }
  // Teks buatan pengguna tidak ikut diterjemahkan
  const SKIP = 'script, style, .testi p, .testi b, .card strong, .card small, [data-no-translate]'
  const walk = (n) => {
    if (n.nodeType === 3) {
      if (!n.parentElement?.closest(SKIP)) swap(n, 'text', () => n.nodeValue, (v) => (n.nodeValue = v))
    } else if (n.nodeType === 1) {
      for (const a of ATTR) if (n.hasAttribute(a)) swap(n, a, () => n.getAttribute(a), (v) => n.setAttribute(a, v))
      n.childNodes.forEach(walk)
    }
  }

  const box = document.createElement('div')
  box.className = 'lang-switch'
  box.setAttribute('role', 'group')
  box.setAttribute('aria-label', 'Language')
  box.setAttribute('data-no-translate', '')
  const apply = () => {
    document.documentElement.lang = lang
    for (const b of box.children) b.setAttribute('aria-pressed', String(b.value === lang))
    walk(document.body)
  }
  for (const code of ['id', 'en']) {
    const b = Object.assign(document.createElement('button'), { type: 'button', value: code, textContent: code.toUpperCase() })
    b.onclick = () => {
      lang = code
      try { localStorage.setItem('lang', code) } catch {}
      apply()
    }
    box.append(b)
  }
  document.head.append(Object.assign(document.createElement('style'), { textContent:
    '.lang-switch{display:inline-flex;gap:2px;padding:2px;border:1px solid #22346c;border-radius:999px;flex:none}' +
    '.lang-switch button{all:unset;cursor:pointer;padding:4px 9px;border-radius:999px;font-size:12px;font-weight:700;color:#95a5d1}' +
    '.lang-switch button[aria-pressed=true]{background:#4d8dff;color:#050918}' +
    '.lang-switch button:focus-visible{outline:2px solid #eef3ff}' }))
  document.querySelector('.tb-right')?.prepend(box)
  apply()

  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk)
      else walk(m.target)
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR })
})()
