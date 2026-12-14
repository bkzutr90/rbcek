import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { reverse } from 'node:dns/promises'
import { guard } from './_guard.js'

// Detail satu alamat IP (ASN, ISP, hostname, koordinat). Hanya untuk owner (header x-owner-key).
const cache = new Map()
const TTL = 60 * 60 * 1000
const PRIVATE = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i

function decimal(ip) {
  try {
    if (isIP(ip) === 4) return String(ip.split('.').reduce((n, o) => n * 256n + BigInt(o), 0n))
    const [h, t = ''] = ip.split('::')
    const head = h ? h.split(':') : [], tail = t ? t.split(':') : []
    const parts = ip.includes('::') ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head
    return String(parts.reduce((n, p) => n * 65536n + BigInt('0x' + (p || '0')), 0n))
  } catch { return null }
}

async function hostname(ip) {
  try {
    const names = await Promise.race([reverse(ip), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))])
    return names[0] || ip
  } catch { return ip }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!(await guard(req, res, { name: 'ip', limit: 30, token: false }))) return
  const key = process.env.OWNER_KEY
  if (!key) return res.status(503).json({ error: 'OWNER_KEY belum diatur di environment.' })
  const a = Buffer.from(String(req.headers['x-owner-key'] || '')), b = Buffer.from(key)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await new Promise((r) => setTimeout(r, 800))
    return res.status(401).json({ error: 'Kunci owner salah.' })
  }

  const ip = String(req.query.ip || '').trim()
  if (!isIP(ip)) return res.status(400).json({ error: 'Alamat IP tidak valid.' })
  const base = { ip, decimal: decimal(ip) }
  if (PRIVATE.test(ip)) return res.status(200).json({ ...base, hostname: ip, private: true })

  const hit = cache.get(ip)
  if (hit && hit.exp > Date.now()) return res.status(200).json(hit.data)

  try {
    const [r, host] = await Promise.all([
      fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(5000) }),
      hostname(ip),
    ])
    const j = await r.json()
    if (!j.success) throw new Error(j.message || 'Pencarian IP gagal')
    const data = {
      ...base,
      hostname: host,
      asn: j.connection?.asn ?? null,
      isp: j.connection?.isp || j.connection?.org || null,
      country: j.country || null,
      countryCode: j.country_code || null,
      region: j.region || null,
      city: j.city || null,
      latitude: Number.isFinite(j.latitude) ? j.latitude : null,
      longitude: Number.isFinite(j.longitude) ? j.longitude : null,
      postal: j.postal || null,
      timezone: j.timezone?.id || null,
    }
    if (cache.size > 500) cache.clear()
    cache.set(ip, { exp: Date.now() + TTL, data })
    res.status(200).json(data)
  } catch (e) {
    console.error('ip gagal', e.message)
    res.status(502).json({ error: 'Detail IP tidak dapat dimuat.' })
  }
}
