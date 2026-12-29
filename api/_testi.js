// Testimoni: satu per akun, tampil setelah disetujui owner
import { db } from './_db.js'

const parse = (v) => { try { return JSON.parse(v) } catch { return null } }
export const allTesti = async () => {
  const keys = await db.keys('testi:')
  return keys.length ? (await db.mget(keys)).map(parse).filter(Boolean).sort((a, b) => b.t - a.t) : []
}
export const saveTesti = (t) => db.set('testi:' + t.name, JSON.stringify(t))
export const getTesti = async (name) => parse(await db.get('testi:' + name))
