import { timingSafeEqual } from 'node:crypto'
import { getStats } from './_stats.js'
import { getRecent } from './_recent.js'
import { guard } from './_guard.js'

// Hanya untuk owner: kirim header x-owner-key yang sama dengan env OWNER_KEY
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  // Batas 15 permintaan/menit per IP: menggagalkan tebak-tebakan kunci owner
  if (!(await guard(req, res, { name: 'stats', limit: 15, token: false }))) return
  const key = process.env.OWNER_KEY
  if (!key) return res.status(503).json({ error: 'OWNER_KEY belum diatur di environment.' })

  const a = Buffer.from(String(req.headers['x-owner-key'] || ''))
  const b = Buffer.from(key)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await new Promise((r) => setTimeout(r, 800)) // memperlambat tebak-tebakan kunci
    return res.status(401).json({ error: 'Kunci owner salah.' })
  }
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 30)
  try {
    // Daftar akun yang baru dicek, versi lengkap tanpa sensor (maks. 100 terakhir)
    const stalked = await getRecent(100).catch(() => [])
    res.status(200).json({ ...(await getStats(days)), stalked })
  } catch (e) {
    console.error('stats gagal', e.message)
    res.status(502).json({ error: 'Statistik tidak dapat dimuat.' })
  }
}
