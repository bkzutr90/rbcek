// Daftar "baru di-stalking" yang dibagi ke semua pengunjung/perangkat.
// Butuh Redis (Upstash / Vercel KV): UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// (atau KV_REST_API_URL + KV_REST_API_TOKEN). Tanpa itu, jatuh ke memori lokal (tidak global).
import { mongo } from './_mongo.js'
const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN
// MONGODB_URI diisi = pakai MongoDB (lihat _mongo.js); kosong = tetap Upstash
const MONGO = process.env.MONGODB_URI
export const shared = Boolean(MONGO || (URL_ && TOKEN))
const mem = new Map()
const KEEP = 100, SHOW = 10, TTL = 7 * 86400

export async function redis(commands) {
  if (MONGO) return mongo(commands)
  const r = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(4000),
  })
  if (!r.ok) throw new Error(`Redis ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`)
  const out = await r.json()
  // /pipeline tetap menjawab 200 walau perintahnya gagal: errornya ada di tiap item
  const bad = out.findIndex((x) => x.error)
  if (bad >= 0) throw new Error(`Redis ${commands[bad][0]}: ${out[bad].error}`)
  return out
}

export async function addRecent(u) {
  const key = u.name.toLowerCase()
  const item = { name: u.name, displayName: u.displayName, head: u.head }
  if (!shared) {
    mem.set(key, { ...item, t: Date.now() })
    return
  }
  await redis([
    ['SET', 'recent:u:' + key, JSON.stringify(item), 'EX', String(TTL)],
    ['ZADD', 'recent:time', String(Date.now()), key],
    ['ZREMRANGEBYRANK', 'recent:time', '0', String(-(KEEP + 1))],
  ])
}

export async function getRecent(limit = SHOW) {
  if (!shared)
    return [...mem.values()].sort((a, b) => b.t - a.t).slice(0, limit).map(({ t, ...x }) => x)
  const [{ result: names }] = await redis([['ZREVRANGE', 'recent:time', '0', String(limit - 1)]])
  if (!names?.length) return []
  const [{ result: vals }] = await redis([['MGET', ...names.map((n) => 'recent:u:' + n)]])
  return (vals ?? []).filter(Boolean).map((v) => JSON.parse(v))
}

export async function removeRecent(name) {
  const key = name.toLowerCase()
  if (!shared) return void mem.delete(key)
  await redis([['ZREM', 'recent:time', key], ['DEL', 'recent:u:' + key]])
}
