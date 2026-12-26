import { timingSafeEqual } from 'node:crypto'
import { getStats, historyDays, historyItems } from './_stats.js'
import { guard } from './_guard.js'

// Hanya untuk owner: kirim header x-owner-key yang sama dengan env OWNER_KEY
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  // Batas 40 permintaan/menit per IP: menggagalkan tebak-tebakan kunci owner
  if (!(await guard(req, res, { name: 'stats', limit: 40, token: false }))) return
  const key = process.env.OWNER_KEY
  if (!key) return res.status(503).json({ error: 'OWNER_KEY belum diatur di environment.' })

  const a = Buffer.from(String(req.headers['x-owner-key'] || ''))
  const b = Buffer.from(key)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await new Promise((r) => setTimeout(r, 800)) // memperlambat tebak-tebakan kunci
    return res.status(401).json({ error: 'Kunci owner salah.' })
  }
  const { list, date } = req.query
  if (list) {
    // Riwayat per hari: ?list=log|akun (daftar tanggal) atau &date=YYYY-MM-DD (isi satu hari)
    const kind = list === 'akun' ? 'akun' : 'log'
    try {
      if (date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Tanggal tidak valid.' })
        return res.status(200).json({ items: await historyItems(kind, date) })
      }
      return res.status(200).json({ days: await historyDays(kind, req.query) })
    } catch (e) {
      console.error('riwayat gagal', e.message)
      return res.status(502).json({ error: 'Riwayat tidak dapat dimuat.' })
    }
  }
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 30)
  try {
    res.status(200).json(await getStats(days))
  } catch (e) {
    console.error('stats gagal', e.message)
    res.status(502).json({ error: 'Statistik tidak dapat dimuat.' })
  }
}
