// Catatan "siapa yang mencari akun Roblox ini" untuk fitur Premium.
// Privasi pengunjung: IP disensor SEBELUM disimpan (hanya dua blok pertama), jadi alamat lengkap
// tidak pernah tersimpan maupun sampai ke pemilik akun yang dicari.
import { db, dbReady } from './_db.js'
import { clientInfo } from './_stats.js'

const KEEP = 300 // entri terakhir per akun
const LOG_TTL = 30 * 86400 // catatan disimpan 30 hari
const COUNT_TTL = 400 * 86400

export function maskIp(ip = '') {
  if (ip.includes(':')) {
    const g = ip.split(':').filter(Boolean)
    return g.length >= 2 ? `${g[0]}:${g[1]}:••••` : '••••'
  }
  const p = ip.split('.')
  return p.length === 4 ? `${p[0]}.${p[1]}.•••.•••` : '••••'
}

export function parseDevice(ua = '') {
  const os = /android/i.test(ua) ? 'Android'
    : /iphone|ipad|ipod/i.test(ua) ? 'iOS'
    : /windows/i.test(ua) ? 'Windows'
    : /mac os|macintosh/i.test(ua) ? 'macOS'
    : /cros/i.test(ua) ? 'ChromeOS'
    : /linux/i.test(ua) ? 'Linux' : 'Tidak diketahui'
  const browser = /edg\//i.test(ua) ? 'Edge'
    : /opr\/|opera/i.test(ua) ? 'Opera'
    : /samsungbrowser/i.test(ua) ? 'Samsung Internet'
    : /firefox|fxios/i.test(ua) ? 'Firefox'
    : /chrome|crios/i.test(ua) ? 'Chrome'
    : /safari/i.test(ua) ? 'Safari' : 'Browser lain'
  const kind = /ipad|tablet/i.test(ua) ? 'Tablet' : /mobile|android|iphone|ipod/i.test(ua) ? 'HP' : 'Desktop'
  return `${browser} · ${os} (${kind})`
}

// Koordinat dari header Vercel dibulatkan ke 1 desimal (~10 km): cukup untuk peta tingkat kota, bukan lokasi rumah
const coarse = (v) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.round(n * 10) / 10 : null }

export async function logLookup(req, target) {
  if (!dbReady()) return
  const ua = String(req.headers['user-agent'] || '')
  if (/bot|crawl|spider|preview|headless/i.test(ua)) return
  const c = clientInfo(req)
  const key = target.toLowerCase()
  await db.incr('stalkn:' + key, COUNT_TTL)
  await db.push('stalk:' + key, JSON.stringify({
    t: Date.now(), ip: maskIp(c.ip), country: c.country, region: c.region, city: c.city,
    lat: coarse(req.headers['x-vercel-ip-latitude']), lon: coarse(req.headers['x-vercel-ip-longitude']), device: parseDevice(ua),
  }), KEEP, LOG_TTL)
}

// Total dan daftar pencarian untuk akun Roblox milik pengguna, hanya sejak username itu disimpan
export async function readStalks(u, limit = KEEP) {
  const key = u.roblox.name.toLowerCase()
  const total = Number(await db.get('stalkn:' + key)) || 0
  const rows = await db.range('stalk:' + key, KEEP)
  const items = rows
    .map((v) => { try { return JSON.parse(v) } catch { return null } })
    .filter((x) => x && x.t >= u.roblox.at)
    .slice(0, limit)
  return { count: Math.max(0, total - (u.roblox.base || 0)), items }
}

export const stalkBase = async (name) => Number(await db.get('stalkn:' + name.toLowerCase())) || 0
