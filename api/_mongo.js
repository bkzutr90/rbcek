// Perintah Redis yang dipakai situs ini, dijalankan di atas MongoDB.
// Satu kunci = satu dokumen { _id, v, exp, n }; n = nomor revisi supaya penulisan bersamaan tidak saling menimpa.
let conn
export function kv() {
  conn ||= (async () => {
    const { MongoClient } = await import('mongodb')
    const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 4000 })
    await client.connect()
    const col = client.db(process.env.MONGODB_DB || 'rbcek').collection('kv')
    await col.createIndex({ exp: 1 }, { expireAfterSeconds: 0 }) // hapus otomatis yang kedaluwarsa
    return col
  })().catch((e) => { conn = null; throw e })
  return conn
}

const alive = (d) => Boolean(d) && (!d.exp || d.exp > new Date())

// Ubah satu kunci secara aman: fn menerima dokumen (atau null) dan mengembalikan { next, result }.
// next: undefined = tidak diubah, null = hapus, objek { v, exp } = simpan
async function change(col, key, fn) {
  for (let i = 0; i < 50; i++) {
    const doc = await col.findOne({ _id: key })
    const { next, result } = fn(alive(doc) ? doc : null)
    if (next === undefined) return result
    if (next === null) {
      if (!doc || (await col.deleteOne({ _id: key, n: doc.n })).deletedCount) return result
    } else {
      const body = { v: next.v, n: (doc?.n || 0) + 1, ...(next.exp ? { exp: next.exp } : {}) }
      if (doc) {
        if ((await col.replaceOne({ _id: key, n: doc.n }, body)).matchedCount) return result
      } else {
        try { await col.insertOne({ _id: key, ...body }); return result }
        catch (e) { if (e.code !== 11000) throw e }
      }
    }
    await new Promise((r) => setTimeout(r, Math.random() * 20)) // ada penulis lain: coba lagi
  }
  throw new Error('penulisan bentrok terus: ' + key)
}

// Potongan seperti LRANGE (indeks negatif dihitung dari belakang)
const slice = (a, start, stop) => {
  let s = Number(start), e = Number(stop)
  if (s < 0) s = Math.max(a.length + s, 0)
  if (e < 0) e = a.length + e
  return e < 0 ? [] : a.slice(s, e + 1)
}
const byScore = (a) => [...a].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1))

// INCR/DECR dalam satu kali jalan (dipakai rate limit di hampir setiap permintaan)
async function count(col, key, step) {
  const alive = { $cond: [{ $eq: [{ $type: '$exp' }, 'missing'] }, { $ne: [{ $type: '$v' }, 'missing'] }, { $gt: ['$exp', '$$NOW'] }] }
  const d = await col.findOneAndUpdate({ _id: key }, [{ $set: {
    v: { $toString: { $add: [{ $cond: [alive, { $toLong: '$v' }, 0] }, step] } },
    exp: { $cond: [alive, '$exp', '$$REMOVE'] },
    n: { $add: [{ $ifNull: ['$n', 0] }, 1] },
  } }], { upsert: true, returnDocument: 'after' })
  return Number(d.v)
}

async function run(col, [name, key, ...a]) {
  const read = async (empty) => { const d = await col.findOne({ _id: key }); return alive(d) ? d.v : empty }
  // ubah isi; masa berlaku dipertahankan
  const edit = (empty, fn) => change(col, key, (d) => {
    const { v, result } = fn(d ? d.v : empty)
    const kosong = Array.isArray(v) && !v.length
    return { next: kosong ? null : { v, exp: d?.exp }, result }
  })
  const after = (ms) => new Date(Date.now() + ms)

  switch (name) {
    case 'GET': return read(null)
    case 'MGET': {
      const keys = [key, ...a]
      const found = new Map((await col.find({ _id: { $in: keys } }).toArray()).filter(alive).map((d) => [d._id, d.v]))
      return keys.map((k) => found.get(k) ?? null)
    }
    case 'SCAN': { // a = ['MATCH', 'awalan*', ...]; semua dikembalikan sekaligus
      const prefix = a[1].replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const docs = await col.find({ _id: { $regex: '^' + prefix } }, { projection: { exp: 1 } }).toArray()
      return ['0', docs.filter(alive).map((d) => d._id)]
    }
    case 'SET': {
      const [value, ...opt] = a
      const ex = opt.indexOf('EX')
      const exp = ex >= 0 ? after(opt[ex + 1] * 1000) : null
      if (opt.includes('NX')) return change(col, key, (d) => (d ? { result: null } : { next: { v: value, exp }, result: 'OK' }))
      await col.updateOne({ _id: key }, { $set: { v: value, ...(exp ? { exp } : {}) }, ...(exp ? {} : { $unset: { exp: '' } }), $inc: { n: 1 } }, { upsert: true })
      return 'OK'
    }
    case 'DEL': return (await col.deleteOne({ _id: key })).deletedCount
    case 'INCR': case 'DECR': return count(col, key, name === 'INCR' ? 1 : -1)
    case 'EXPIRE': {
      const filter = a[1] === 'NX' ? { _id: key, exp: { $exists: false } } : { _id: key, $or: [{ exp: { $exists: false } }, { exp: { $gt: new Date() } }] }
      return (await col.updateOne(filter, { $set: { exp: after(a[0] * 1000) }, $inc: { n: 1 } })).matchedCount
    }
    case 'LPUSH': return edit([], (v) => { const x = [...[...a].reverse(), ...v]; return { v: x, result: x.length } })
    case 'RPUSH': return edit([], (v) => { const x = [...v, ...a]; return { v: x, result: x.length } })
    case 'LTRIM': return edit([], (v) => ({ v: slice(v, a[0], a[1]), result: 'OK' }))
    case 'LRANGE': return slice(await read([]), a[0], a[1])
    case 'LLEN': case 'SCARD': return (await read([])).length
    case 'SADD': return edit([], (v) => { const x = [...new Set([...v, ...a])]; return { v: x, result: x.length - v.length } })
    case 'SMEMBERS': return read([])
    case 'HINCRBY': return edit([], (v) => { const m = new Map(v); const n = Number(m.get(a[0]) || 0) + Number(a[1]); m.set(a[0], String(n)); return { v: [...m], result: n } })
    case 'HGETALL': return (await read([])).flat()
    case 'ZADD': return edit([], (v) => { const m = new Map(v); for (let i = 0; i < a.length; i += 2) m.set(a[i + 1], Number(a[i])); return { v: [...m], result: m.size - v.length } })
    case 'ZINCRBY': return edit([], (v) => { const m = new Map(v); const n = (m.get(a[1]) || 0) + Number(a[0]); m.set(a[1], n); return { v: [...m], result: String(n) } })
    case 'ZRANGE': case 'ZREVRANGE': {
      let z = byScore(await read([]))
      if (name === 'ZREVRANGE') z.reverse()
      z = slice(z, a[0], a[1])
      return a.includes('WITHSCORES') ? z.flatMap(([m, s]) => [m, String(s)]) : z.map(([m]) => m)
    }
    case 'ZREMRANGEBYRANK': return edit([], (v) => { const z = byScore(v); const out = new Set(slice(z, a[0], a[1])); return { v: z.filter((x) => !out.has(x)), result: out.size } })
    default: throw new Error('perintah belum didukung: ' + name)
  }
}

const READ_ONLY = new Set(['GET', 'MGET', 'SCAN', 'LRANGE', 'LLEN', 'SCARD', 'SMEMBERS', 'HGETALL', 'ZRANGE', 'ZREVRANGE'])

// Bentuk jawaban sama dengan /pipeline Upstash. Yang hanya membaca dijalankan serentak, selebihnya berurutan.
export async function mongo(commands) {
  const col = await kv()
  const one = async (cmd) => ({ result: await run(col, cmd.map(String)) })
  if (commands.every((c) => READ_ONLY.has(c[0]))) return Promise.all(commands.map(one))
  const out = []
  for (const cmd of commands) out.push(await one(cmd))
  return out
}
