// Total kunjungan 30 hari, di bawah banner sponsor
;(async () => {
  try {
    const footer = document.querySelector('main footer')
    if (!footer) return
    const r = await fetch('/api/hit')
    const { total } = await r.json()
    if (!r.ok || !total) return
    const box = document.createElement('p')
    box.className = 'visitors'
    const label = document.createElement('span'), num = document.createElement('b')
    label.textContent = 'Total Visitor 30 Hari Terakhir:'
    num.textContent = total.toLocaleString('id-ID')
    box.append(label, num)
    footer.before(box) // tepat di bawah banner sponsor
  } catch {} // gagal: angka tidak ditampilkan
})()
