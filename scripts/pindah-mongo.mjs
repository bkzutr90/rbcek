// Salin data dari salinan RDB (Redis di komputer) ke MongoDB.
// Butuh env: REDIS_LAMA_URL dan MONGODB_URI. Kunci yang sudah ada di MongoDB tidak ditimpa.
import { createClient } from 'redis'
import { kv } from '../api/_mongo.js'

if (!process.env.REDIS_LAMA_URL || !process.env.MONGODB_URI) throw new Error('Isi REDIS_LAMA_URL dan MONGODB_URI dulu.')
const lama = createClient({ url: process.env.REDIS_LAMA_URL })
await lama.connect()
const col = await kv()
const get = (...c) => lama.sendCommand(c)
const pairs = (a) => a.flatMap((x, i) => (i % 2 ? [] : [[x, a[i + 1]]]))
const READ = {
  string: (k) => get('GET', k),
  list: (k) => get('LRANGE', k, '0', '-1'),
  set: (k) => get('SMEMBERS', k),
  hash: async (k) => pairs(await get('HGETALL', k)),
  zset: async (k) => pairs(await get('ZRANGE', k, '0', '-1', 'WITHSCORES')).map(([m, s]) => [m, Number(s)]),
}
let cursor = '0', copied = 0, skipped = 0, seen = 0
do {
  const [next, keys] = await get('SCAN', cursor, 'COUNT', '500')
  cursor = String(next)
  const ops = []
  for (const key of keys) {
    if (key.startsWith('rl:')) { skipped++; continue } // penghitung rate limit tidak perlu
    const type = await get('TYPE', key)
    if (!READ[type]) { console.warn('dilewati', key, type); skipped++; continue }
    const v = await READ[type](key)
    const ttl = await get('PTTL', key)
    if (v === null || ttl === -2) continue
    const doc = { v, n: 1, ...(ttl > 0 ? { exp: new Date(Date.now() + ttl) } : {}) }
    ops.push({ updateOne: { filter: { _id: key }, update: { $setOnInsert: doc }, upsert: true } })
  }
  if (ops.length) {
    const r = await col.bulkWrite(ops)
    copied += r.upsertedCount
    skipped += ops.length - r.upsertedCount
    console.log(`... ${(seen += ops.length)} diproses`)
  }
} while (cursor !== '0')
console.log(`Selesai: ${copied} disalin, ${skipped} dilewati.`)
process.exit(0)
