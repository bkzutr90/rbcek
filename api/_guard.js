// Perlindungan API publik: token singkat (HMAC), rate limit per IP, dan tolak permintaan lintas situs.
// Tanpa API_SECRET: di Vercel semua permintaan ditolak (503); di lokal token dilewati supaya dev tetap jalan.
// Rate limit memakai Redis yang sama dengan _recent.js.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { redis, shared } from './_recent.js'
import { clientInfo } from './_stats.js'

const TOKEN_TTL = 2 * 60 * 1000 // token berlaku 2 menit
const mem = new Map()
let warned = false

const sign = (exp, secret) => createHmac('sha256', secret).update(String(exp)).digest('base64url')

const onVercel = () => Boolean(process.env.VERCEL)

// Bot Discord memanggil API dari server (bukan browser), jadi ia memakai rahasia sendiri (BOT_SECRET)
// sebagai pengganti token sesi. Rate limit-nya terpisah dan lebih longgar.
export function isBot(req) {
  const secret = process.env.BOT_SECRET
  const sent = String(req.headers['x-bot-secret'] || '')
  if (!secret || !sent) return false
  const a = Buffer.from(sent), b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function issueToken() {
  const exp = Date.now() + TOKEN_TTL
  const secret = process.env.API_SECRET
  if (!secret) {
    if (!warned) { warned = true; console.warn('API_SECRET belum diatur.') }
    return { token: 'open', exp }
  }
  return { token: `${exp}.${sign(exp, secret)}`, exp }
}

function validToken(t) {
  const secret = process.env.API_SECRET
  if (!secret) return !onVercel()
  const [exp, sig] = String(t || '').split('.')
  if (!exp || !sig || !(Number(exp) > Date.now())) return false
  const a = Buffer.from(sig), b = Buffer.from(sign(exp, secret))
  return a.length === b.length && timingSafeEqual(a, b)
}

// Jendela tetap 1 menit per (endpoint, IP)
async function count(key) {
  if (!shared) {
    const now = Date.now(), hit = mem.get(key)
    if (hit && hit.reset > now) return ++hit.n
    if (mem.size > 5000) for (const [k, v] of mem) if (v.reset < now) mem.delete(k)
    mem.set(key, { n: 1, reset: now + 60000 })
    return 1
  }
  const res = await redis([['INCR', key], ['EXPIRE', key, '90']])
  return Number(res[0].result) || 0
}

// true = lanjut; false = respons error sudah dikirim
export async function guard(req, res, { name, limit, token = true }) {
  if (isBot(req)) {
    try {
      if ((await count(`rl:bot:${name}:${Math.floor(Date.now() / 60000)}`)) > limit * 10) {
        res.setHeader('Retry-After', '60')
        res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sekitar 1 menit.' })
        return false
      }
    } catch (e) { console.error('rate limit bot gagal', e.message) }
    return true
  }
  if ((token || name === 'token') && !process.env.API_SECRET && onVercel()) {
    res.status(503).json({ error: 'API_SECRET belum diatur di server.' })
    return false
  }
  if (token) {
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      res.status(403).json({ error: 'Permintaan ditolak.' })
      return false
    }
    if (!validToken(req.headers['x-token'])) {
      res.status(401).json({ error: 'Sesi kedaluwarsa. Muat ulang halaman.' })
      return false
    }
  }
  try {
    const n = await count(`rl:${name}:${clientInfo(req).ip}:${Math.floor(Date.now() / 60000)}`)
    if (n > limit) {
      res.setHeader('Retry-After', '60')
      res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sekitar 1 menit.' })
      return false
    }
  } catch (e) {
    console.error('rate limit gagal', e.message) // Redis bermasalah: jangan blokir pengunjung
  }
  return true
}
