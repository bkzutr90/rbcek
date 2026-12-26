import { track, monthVisitors } from './_stats.js'
import { guard } from './_guard.js'

export default async function handler(req, res) {
  // GET: angka publik pengunjung bulan ini (hanya jumlah, tanpa IP atau data lain)
  if (req.method === 'GET') {
    if (!(await guard(req, res, { name: 'visitors', limit: 30, token: false }))) return
    try {
      const total = await monthVisitors()
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
      return res.status(200).json({ total })
    } catch (e) {
      console.error('hitung pengunjung gagal', e.message)
      return res.status(502).json({ error: 'Angka pengunjung belum tersedia.' })
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' })
  if (!(await guard(req, res, { name: 'hit', limit: 20, token: false }))) return
  await track(req).catch((e) => console.error('hit gagal', e.message))
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ ok: true })
}
