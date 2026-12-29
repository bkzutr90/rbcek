import { timingSafeEqual } from 'node:crypto'
import { getStats, historyDays, historyItems } from './_stats.js'
import { guard } from './_guard.js'
import { db } from './_db.js'

// Kartu lama belum menyimpan pengecek: cocokkan dengan riwayat cek tiap akun (nama sama, jam hampir sama)
async function fillBy(items) {
  if (items.every((x) => x.by)) return items
  let index = JSON.parse((await db.get('cekby:index')) || 'null')
  if (!index) {
    index = {}
    const names = (await db.keys('u:')).map((k) => k.slice(2))
    for (let i = 0; i < names.length; i += 20) {
      await Promise.all(names.slice(i, i + 20).map(async (by) => {
        for (const raw of await db.range('hist:' + by, 30)) {
          const h = JSON.parse(raw)
          ;(index[h.name] ??= []).push([h.t, by])
        }
      }))
    }
    // Cukup disusun sekali: pengecekan baru sudah menyimpan nama pengeceknya sendiri
    await db.set('cekby:index', JSON.stringify(index), { ex: 30 * 86400 })
  }
  return items.map((x) => {
    const hit = !x.by && Object.hasOwn(index, x.name) && index[x.name].find(([t]) => Math.abs(t - x.t) < 15000)
    return hit ? { ...x, by: hit[1] } : x
  })
}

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
        const items = await historyItems(kind, date)
        const filled = kind === 'akun' ? await fillBy(items).catch((e) => (console.error('cek by gagal', e.message), items)) : items
        return res.status(200).json({ items: filled })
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
