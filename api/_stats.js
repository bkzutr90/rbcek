// Statistik kunjungan untuk owner. Memakai Redis yang sama dengan _recent.js
// (tanpa Redis jatuh ke memori lokal: tidak global, hilang saat restart).
import { createHash } from 'node:crypto'
import { redis, shared } from './_recent.js'

const DAY_TTL = 40 * 86400 // data harian disimpan 40 hari
const LOG_KEEP = 200 // hanya 200 kunjungan terakhir yang menyimpan IP
const mem = { hits: new Map(), uniq: new Map(), log: [], country: new Map(), hour: new Map(), acc: new Map() }
const bump = (map, day, key) => {
  if (!map.has(day)) map.set(day, new Map())
  const m = map.get(day)
  m.set(key, (m.get(key) ?? 0) + 1)
}

// Hari mengikuti WIB (UTC+7)
export const dayKey = (t = Date.now()) => new Date(t + 7 * 3600e3).toISOString().slice(0, 10)

const decode = (v) => { try { return decodeURIComponent(v || '') } catch { return v || '' } }

export function clientInfo(req) {
  const h = req.headers
  const raw = h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || ''
  return {
    ip: String(raw).trim().replace(/^::ffff:/, ''),
    country: decode(h['x-vercel-ip-country']),
    region: decode(h['x-vercel-ip-country-region']),
    city: decode(h['x-vercel-ip-city']),
  }
}

export async function track(req) {
  const ua = String(req.headers['user-agent'] || '')
  if (/bot|crawl|spider|preview|headless/i.test(ua)) return
  const c = clientInfo(req)
  const day = dayKey()
  // Pengunjung unik dihitung dari hash IP+browser; IP asli tidak masuk ke set harian
  const uid = createHash('sha256').update(c.ip + '|' + ua).digest('hex').slice(0, 16)
  const hr = String(new Date(Date.now() + 7 * 3600e3).getUTCHours()) // jam WIB
  const cc = c.country || '??'
  const entry = { t: Date.now(), ...c, device: /mobile|android|iphone|ipad/i.test(ua) ? 'Mobile' : 'Desktop' }

  if (!shared) {
    mem.hits.set(day, (mem.hits.get(day) ?? 0) + 1)
    if (!mem.uniq.has(day)) mem.uniq.set(day, new Set())
    mem.uniq.get(day).add(uid)
    mem.log = [entry, ...mem.log].slice(0, LOG_KEEP)
    bump(mem.country, day, cc)
    bump(mem.hour, day, hr)
    return
  }
  await redis([
    ['INCR', 'stats:h:' + day],
    ['EXPIRE', 'stats:h:' + day, String(DAY_TTL)],
    ['SADD', 'stats:u:' + day, uid],
    ['EXPIRE', 'stats:u:' + day, String(DAY_TTL)],
    ['LPUSH', 'stats:log', JSON.stringify(entry)],
    ['LTRIM', 'stats:log', '0', String(LOG_KEEP - 1)],
    ['HINCRBY', 'stats:c:' + day, cc, '1'],
    ['EXPIRE', 'stats:c:' + day, String(DAY_TTL)],
    ['HINCRBY', 'stats:t:' + day, hr, '1'],
    ['EXPIRE', 'stats:t:' + day, String(DAY_TTL)],
  ])
}

// Catat akun Roblox yang dicek (untuk daftar "paling sering dicek")
export async function trackCheck(name) {
  if (!name) return
  const day = dayKey()
  if (!shared) return bump(mem.acc, day, name)
  await redis([
    ['ZINCRBY', 'stats:a:' + day, '1', name],
    ['EXPIRE', 'stats:a:' + day, String(DAY_TTL)],
  ])
}

export async function getStats(days) {
  const dates = Array.from({ length: days }, (_, i) => dayKey(Date.now() - (days - 1 - i) * 86400e3))
  const pairs = (arr = []) => { const o = []; for (let i = 0; i < arr.length; i += 2) o.push([arr[i], Number(arr[i + 1]) || 0]); return o }
  let hits, uniq, log, cDay, hDay, aDay
  if (!shared) {
    hits = dates.map((d) => mem.hits.get(d) ?? 0)
    uniq = dates.map((d) => mem.uniq.get(d)?.size ?? 0)
    log = mem.log.slice(0, 100)
    cDay = dates.map((d) => [...(mem.country.get(d) ?? [])])
    hDay = dates.map((d) => [...(mem.hour.get(d) ?? [])])
    aDay = dates.map((d) => [...(mem.acc.get(d) ?? [])])
  } else {
    const res = await redis([
      ...dates.map((d) => ['GET', 'stats:h:' + d]),
      ...dates.map((d) => ['SCARD', 'stats:u:' + d]),
      ['LRANGE', 'stats:log', '0', '99'],
      ...dates.flatMap((d) => [['HGETALL', 'stats:c:' + d], ['HGETALL', 'stats:t:' + d], ['ZREVRANGE', 'stats:a:' + d, '0', '29', 'WITHSCORES']]),
    ])
    hits = res.slice(0, days).map((r) => Number(r.result) || 0)
    uniq = res.slice(days, days * 2).map((r) => Number(r.result) || 0)
    log = (res[days * 2].result ?? []).map((v) => { try { return JSON.parse(v) } catch { return null } }).filter(Boolean)
    const extra = res.slice(days * 2 + 1)
    cDay = dates.map((_, i) => pairs(extra[i * 3]?.result))
    hDay = dates.map((_, i) => pairs(extra[i * 3 + 1]?.result))
    aDay = dates.map((_, i) => pairs(extra[i * 3 + 2]?.result))
  }
  const merge = (lists) => {
    const m = new Map()
    for (const l of lists) for (const [k, n] of l) m.set(k, (m.get(k) ?? 0) + n)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  const hours = Array.from({ length: 24 }, () => 0)
  for (const [k, n] of merge(hDay)) if (Number(k) >= 0 && Number(k) < 24) hours[Number(k)] += n
  return {
    persistent: shared,
    days: dates.map((date, i) => ({ date, hits: hits[i], unique: uniq[i] })),
    recent: log,
    countries: merge(cDay).slice(0, 12),
    hours,
    accounts: merge(aDay).slice(0, 10).map(([name, n]) => ({ name, n })),
  }
}
