// Total pengunjung bulan ini di bagian paling bawah halaman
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
    label.textContent = 'Total Visitor Bulan Ini:'
    num.textContent = total.toLocaleString('id-ID')
    box.append(label, num)
    footer.after(box)
  } catch {} // gagal: angka tidak ditampilkan
})()
