// Akun sederhana: username + password (scrypt), sesi lewat cookie HttpOnly yang disimpan di Redis.
import { randomBytes, scrypt as scryptCb, createHash, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { db } from './_db.js'

const scrypt = promisify(scryptCb)
const COOKIE = 'rbsid'
const SESSION_TTL = 30 * 86400 // sesi berlaku 30 hari

export const PRICE = 15000 // Rp per bulan
export const MONTH_MS = 30 * 86400e3
export const USER_RE = /^[a-z0-9_]{3,20}$/

const sha = (s) => createHash('sha256').update(s).digest('hex')

export async function hashPassword(pw) {
  const salt = randomBytes(16)
  const key = await scrypt(pw, salt, 64)
  return `${salt.toString('base64')}.${key.toString('base64')}`
}

export async function checkPassword(pw, stored) {
  const [s, k] = String(stored || '').split('.')
  if (!s || !k) return false
  const want = Buffer.from(k, 'base64')
  const got = await scrypt(pw, Buffer.from(s, 'base64'), want.length)
  return want.length === got.length && timingSafeEqual(want, got)
}

// Vercel sudah mem-parse JSON ke req.body; di `npm run dev` body dibaca dari stream
export async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') { try { return JSON.parse(req.body) } catch { return {} } }
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 20000) break
  }
  try { return JSON.parse(raw || '{}') } catch { return {} }
}

function cookies(req) {
  const out = {}
  for (const part of String(req.headers.cookie || '').split(/;\s*/)) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1)
  }
  return out
}

function setCookie(res, value, maxAge) {
  const secure = process.env.VERCEL ? '; Secure' : ''
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`)
}

export async function createSession(res, name) {
  const sid = randomBytes(32).toString('base64url')
  await db.set('s:' + sha(sid), name, { ex: SESSION_TTL })
  setCookie(res, sid, SESSION_TTL)
}

export async function destroySession(req, res) {
  const sid = cookies(req)[COOKIE]
  if (sid) await db.del('s:' + sha(sid)).catch(() => {})
  setCookie(res, '', 0)
}

// Pengguna dari cookie sesi, atau null
export async function getUser(req) {
  const sid = cookies(req)[COOKIE]
  if (!sid || !/^[\w-]{20,100}$/.test(sid)) return null
  const name = await db.get('s:' + sha(sid))
  if (!name) return null
  const raw = await db.get('u:' + name)
  return raw ? JSON.parse(raw) : null
}

export const saveUser = (u) => db.set('u:' + u.name, JSON.stringify(u))

// Akun owner: username tetap (env OWNER_USERNAME, bawaan bkzutr90), Premium selamanya.
// Username ini dicadangkan: hanya bisa didaftarkan dengan OWNER_KEY (lihat auth.js), jadi tidak bisa direbut orang lain.
export const OWNER_USERNAME = (process.env.OWNER_USERNAME || 'bkzutr90').toLowerCase()
export const isOwner = (u) => u?.name === OWNER_USERNAME

export const isPremium = (u) => isOwner(u) || Number(u?.premiumUntil) > Date.now()

// Kode unik untuk ditulis di pesan Saweria (tanpa huruf/angka yang mirip)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function newPayCode() {
  const bytes = randomBytes(6)
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

// Tambah masa Premium (bila masih aktif, diperpanjang dari tanggal berakhir)
export async function addPremium(u, months) {
  const start = Math.max(Date.now(), Number(u.premiumUntil) || 0)
  u.premiumUntil = start + months * MONTH_MS
  await saveUser(u)
  return u.premiumUntil
}

export const publicUser = (u) => ({
  name: u.name,
  roblox: u.roblox ? { name: u.roblox.name, id: u.roblox.id, at: u.roblox.at } : null,
  premium: isPremium(u),
  owner: isOwner(u),
  premiumUntil: u.premiumUntil || 0,
  code: 'RBC-' + u.code,
})
