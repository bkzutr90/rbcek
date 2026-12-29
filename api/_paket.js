// Paket Premium. Ubah harga di sini saja (urut dari yang termahal).
export const PLANS = [
  { key: 'tahun', label: 'Tahunan', price: 120000, days: 365 },
  { key: 'bulan', label: 'Bulanan', price: 15000, days: 30 },
  { key: 'minggu', label: 'Mingguan', price: 5000, days: 7 },
]
// Nominal dipecah ke paket terbesar dulu; sisa di bawah harga mingguan diabaikan. Maksimal 2 tahun.
export function daysFor(amount) {
  let rest = amount, days = 0
  for (const p of PLANS) { days += Math.floor(rest / p.price) * p.days; rest %= p.price }
  return Math.min(days, 730)
}
