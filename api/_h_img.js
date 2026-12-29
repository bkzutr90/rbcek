import { guard } from './_guard.js'

// Proxy gambar thumbnail Roblox (rbxcdn.com) supaya same-origin dan bisa dipakai di canvas kartu hasil.
export default async function handler(req, res) {
  if (!(await guard(req, res, { name: 'img', limit: 30 }))) return
  let u
  try { u = new URL(String(req.query.url || '')) } catch { return res.status(400).json({ error: 'URL tidak valid.' }) }
  if (u.protocol !== 'https:' || !/(^|\.)rbxcdn\.com$/i.test(u.hostname))
    return res.status(400).json({ error: 'Hanya gambar Roblox yang didukung.' })
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(7000), redirect: 'error' })
    const type = r.headers.get('content-type') || ''
    if (!r.ok || !type.startsWith('image/')) throw new Error('bukan gambar')
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length > 2e6) throw new Error('terlalu besar')
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.status(200).end(buf)
  } catch (e) {
    console.error('img gagal', e.message)
    res.status(502).json({ error: 'Gambar tidak dapat dimuat.' })
  }
}
