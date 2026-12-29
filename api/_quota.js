// Kuota cek gratis per bulan kalender (WIB): 3x setelah login, ditambah 4x setelah verifikasi Roblox (total 7).
// Premium dan owner tanpa batas. Pemakaian dihitung di akun situs, lalu:
// - sudah verifikasi: juga di akun Roblox, jadi daftar ulang / ganti tautan tidak mengisi ulang kuota
// - belum verifikasi: juga di jaringan (hash IP), untuk menahan pembuatan banyak akun
import { createHash } from 'node:crypto'
import { db } from './_db.js'
import { isPremium } from './_auth.js'
import { clientInfo } from './_stats.js'

export const FREE_LIMIT = 7
export const BASIC_LIMIT = 3 // tanpa verifikasi
const IP_LIMIT = 9 // cek tanpa verifikasi per jaringan (longgar: banyak pengguna seluler berbagi IP)
const RECHECK_TTL = 3600 // akun Roblox yang sama boleh dibuka ulang 1 jam tanpa memotong kuota
const KEEP = 40 * 86400

const month = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)
const nameKey = (u) => `quota:${u.name}:${month()}`
const rbKey = (u) => `quota:rb:${u.roblox.id}:${month()}`
const ipKey = (req) => `quota:ip:${createHash('sha256').update(clientInfo(req).ip).digest('hex').slice(0, 16)}:${month()}`
export const isVerified = (u) => u.roblox?.verified === true

// Penghitung yang berlaku untuk akun ini beserta batasnya masing-masing
const counters = (u, req) => isVerified(u)
  ? [[nameKey(u), FREE_LIMIT], [rbKey(u), FREE_LIMIT]]
  : [[nameKey(u), BASIC_LIMIT], [ipKey(req), IP_LIMIT]]

// Cek yang dipakai sebelum verifikasi ikut dicatat ke akun Roblox, supaya tidak hilang saat daftar ulang
export async function syncQuota(u) {
  if (!isVerified(u)) return
  const [mine, rb] = (await db.mget([nameKey(u), rbKey(u)])).map((v) => Number(v) || 0)
  for (let i = rb; i < Math.min(mine, FREE_LIMIT); i++) await db.incr(rbKey(u), KEEP)
}

// Bonus kuota: kurangi hitungan terpakai bulan ini
export async function addBonus(u, req) {
  await syncQuota(u)
  for (const [k] of counters(u, req)) { await db.incr(k, KEEP); await db.decr(k); await db.decr(k) }
}

const openKey = (name, id) => `cek:${name}:${id}`

export async function readQuota(u, req) {
  if (isPremium(u)) return { unlimited: true }
  const list = counters(u, req)
  const used = (await db.mget(list.map(([k]) => k))).map((v) => Number(v) || 0)
  const left = Math.max(0, Math.min(...list.map(([, max], i) => max - used[i])))
  return { limit: isVerified(u) ? FREE_LIMIT : BASIC_LIMIT, left, bonus: isVerified(u) ? 0 : FREE_LIMIT - BASIC_LIMIT, unlimited: false }
}

// Apakah akun Roblox ini baru saja dicek (dipakai untuk tab teman, item, dll.)
export async function hasOpened(u, id) {
  return isPremium(u) || Boolean(await db.get(openKey(u.name, id)))
}

// Pesan satu slot kuota SEBELUM mengambil data, supaya permintaan bersamaan tidak bisa melewati batas.
// Hasil null = kuota habis. Panggil commit() bila berhasil, refund() bila gagal.
export async function reserve(u, id, req) {
  const noop = async () => {}
  if (isPremium(u)) return { commit: noop, refund: noop }
  if (await db.get(openKey(u.name, id))) return { commit: noop, refund: noop }
  await syncQuota(u)
  const list = counters(u, req)
  const refund = () => Promise.all(list.map(([k]) => db.decr(k)))
  const counts = await Promise.all(list.map(([k]) => db.incr(k, KEEP)))
  if (counts.some((n, i) => n > list[i][1])) {
    await refund()
    return null
  }
  return { commit: () => db.set(openKey(u.name, id), '1', { ex: RECHECK_TTL }), refund }
}
