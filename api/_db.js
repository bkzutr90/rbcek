// Penyimpanan kecil untuk akun, sesi, dan catatan stalk. Memakai Redis yang sama dengan _recent.js;
// tanpa Redis di lokal jatuh ke memori (hilang saat restart). Di Vercel tanpa Redis fitur akun dimatikan.
import { redis, shared } from './_recent.js'

export const dbReady = () => shared || !process.env.VERCEL

const mem = new Map() // key -> { v, exp }  (v: string, atau array untuk daftar)
const alive = (e) => e && (!e.exp || e.exp > Date.now())
const run = async (cmd) => (await redis([cmd]))[0].result

export const db = {
  async get(key) {
    if (!shared) { const e = mem.get(key); return alive(e) && typeof e.v === 'string' ? e.v : null }
    return run(['GET', key])
  },

  // true bila tertulis; dengan nx hanya menulis jika kunci belum ada
  async set(key, value, { ex, nx } = {}) {
    if (!shared) {
      if (nx && alive(mem.get(key))) return false
      mem.set(key, { v: String(value), exp: ex ? Date.now() + ex * 1000 : 0 })
      return true
    }
    const cmd = ['SET', key, String(value)]
    if (ex) cmd.push('EX', String(ex))
    if (nx) cmd.push('NX')
    return (await run(cmd)) === 'OK'
  },

  async del(key) {
    if (!shared) return void mem.delete(key)
    await run(['DEL', key])
  },

  // Naikkan penghitung; masa berlaku dipasang saat pertama dibuat
  async incr(key, ex) {
    if (!shared) {
      const e = mem.get(key)
      const n = (alive(e) ? Number(e.v) || 0 : 0) + 1
      mem.set(key, { v: String(n), exp: alive(e) ? e.exp : ex ? Date.now() + ex * 1000 : 0 })
      return n
    }
    const res = await redis([['INCR', key], ...(ex ? [['EXPIRE', key, String(ex), 'NX']] : [])])
    return Number(res[0].result) || 0
  },

  // Turunkan penghitung (mengembalikan kuota yang batal terpakai)
  async decr(key) {
    if (!shared) {
      const e = mem.get(key)
      if (alive(e)) e.v = String((Number(e.v) || 0) - 1)
      return
    }
    await run(['DECR', key])
  },

  // Tambah ke depan daftar, simpan maksimal `keep` entri
  async push(key, value, keep, ex) {
    if (!shared) {
      const e = mem.get(key)
      const list = alive(e) && Array.isArray(e.v) ? e.v : []
      mem.set(key, { v: [String(value), ...list].slice(0, keep), exp: ex ? Date.now() + ex * 1000 : 0 })
      return
    }
    await redis([['LPUSH', key, String(value)], ['LTRIM', key, '0', String(keep - 1)], ['EXPIRE', key, String(ex)]])
  },

  // Semua kunci berawalan `prefix` (SCAN: tidak memblokir Redis seperti KEYS)
  async keys(prefix) {
    if (!shared) return [...mem.keys()].filter((k) => k.startsWith(prefix) && alive(mem.get(k)))
    const out = new Set()
    let cursor = '0'
    do {
      const [next, keys] = await run(['SCAN', cursor, 'MATCH', prefix + '*', 'COUNT', '500'])
      cursor = String(next)
      keys.forEach((k) => out.add(k))
    } while (cursor !== '0')
    return [...out]
  },

  async mget(keys) {
    if (!shared) return Promise.all(keys.map((k) => this.get(k)))
    const out = []
    for (let i = 0; i < keys.length; i += 200) out.push(...(await run(['MGET', ...keys.slice(i, i + 200)])))
    return out
  },

  async range(key, n) {
    if (!shared) { const e = mem.get(key); return alive(e) && Array.isArray(e.v) ? e.v.slice(0, n) : [] }
    return (await run(['LRANGE', key, '0', String(n - 1)])) ?? []
  },
}
