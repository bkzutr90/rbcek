// Sensor nama: 2 huruf awal + 1 huruf akhir tetap, sisanya bintang (Player -> Pl***r)
export function mask(name = '') {
  const c = Array.from(name)
  if (c.length <= 3) return c.length ? c[0] + '*'.repeat(c.length - 1) : ''
  return c.slice(0, 2).join('') + '*'.repeat(c.length - 3) + c[c.length - 1]
}
