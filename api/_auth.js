// Akun sederhana: username + password (scrypt), sesi lewat cookie HttpOnly yang disimpan di Redis.
import { randomBytes, scrypt as scryptCb, createHash, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { db } from './_db.js'

const scrypt = promisify(scryptCb)
const COOKIE = 'rbsid'
const SESSION_TTL = 30 * 86400 // sesi berlaku 30 hari

export const PRICE = 15000 // Rp per bulan
export const MONTH_MS = 30 * 86400e3
export const blockedText = (u) => `Akun ini diblokir.${u.banReason ? ` Alasan: ${u.banReason}.` : ''} Hubungi owner.`
export async function appealToken(u) {
  const t = randomBytes(18).toString('base64url')
  await db.set('appeal:' + t, u.name, { ex: 86400 })
  return t
}
// Percakapan banding. Banding lama (hanya {text, t}) ikut terbaca.
export const appealMsgs = (u) => u.appeal?.msgs || (u.appeal?.text ? [{ from: 'user', text: u.appeal.text, t: u.appeal.t }] : [])
export function addAppeal(u, from, text) {
  const msgs = [...appealMsgs(u), { from, text, t: Date.now() }].slice(-30)
  u.appeal = { ...u.appeal, msgs, text: [...msgs].reverse().find((m) => m.from === 'user')?.text || '', t: Date.now() }
}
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
export async function readBody(req, max = 20000) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') { try { return JSON.parse(req.body) } catch { return {} } }
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > max) break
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

function setCookie(res, value, maxAge, keep = true) {
  const secure = process.env.VERCEL ? '; Secure' : ''
  res.appendHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${keep ? `; Max-Age=${maxAge}` : ''}${secure}`)
}

// Sesi menyimpan "nama|versi". Mengganti password menaikkan u.sv, sehingga semua sesi lama otomatis tidak berlaku.
export async function createSession(res, name, ver = 0, remember = true) {
  const sid = randomBytes(32).toString('base64url')
  await db.set('s:' + sha(sid), `${name}|${ver}`, { ex: SESSION_TTL })
  setCookie(res, sid, SESSION_TTL, remember)
  return sha(sid)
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
  const stored = await db.get('s:' + sha(sid))
  if (!stored) return null
  const [name, ver = '0'] = stored.split('|')
  const raw = await db.get('u:' + name)
  if (!raw) return null
  const user = JSON.parse(raw)
  return !user.banned && (Number(ver) || 0) === (user.sv || 0) ? user : null
}

export const saveUser = (u) => db.set('u:' + u.name, JSON.stringify(u))

// Akun owner: username tetap (env OWNER_USERNAME, bawaan bkzutr90), Premium selamanya.
// Username ini dicadangkan: hanya bisa didaftarkan dengan OWNER_KEY (lihat auth.js), jadi tidak bisa direbut orang lain.
export const OWNER_USERNAME = (process.env.OWNER_USERNAME || 'bkzutr90').toLowerCase()
export const isOwner = (u) => u?.name === OWNER_USERNAME

// Premium permanen disimpan sebagai tanggal 31 Des 9999
export const PERMANENT = 253402300799000
export const isPermanent = (u) => Number(u?.premiumUntil) >= PERMANENT

export const isPremium = (u) => isOwner(u) || Number(u?.premiumUntil) > Date.now()

// Kode unik akun dan verifikasi (tanpa huruf/angka yang mirip)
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

// Beri Premium manual oleh owner: tambah `days` hari, jadikan permanen, atau cabut
export async function grantPremium(u, { days = 0, permanent = false, revoke = false }) {
  if (revoke) u.premiumUntil = 0
  else if (permanent) u.premiumUntil = PERMANENT
  else if (!isPermanent(u)) u.premiumUntil = Math.max(Date.now(), Number(u.premiumUntil) || 0) + days * 86400e3
  await saveUser(u)
  return u.premiumUntil
}

export const publicUser = (u) => ({
  name: u.name,
  roblox: u.roblox ? { name: u.roblox.name, id: u.roblox.id, at: u.roblox.at, verified: u.roblox.verified === true } : null,
  discord: u.discord ? { id: u.discord.id, at: u.discord.at } : null,
  notify: { on: Boolean(u.notify?.on), webhook: Boolean(u.notify?.webhook), dm: Boolean(u.notify?.dm) },
  favs: u.favs || [],
  hide: u.hide === true,
  email: u.email || '',
  watch: u.watch || [],
  watchMode: u.watchMode === 'daily' ? 'daily' : 'instant',
  premium: isPremium(u),
  trial: { used: Boolean(u.trial), available: !u.trial && !isPremium(u) && u.roblox?.verified === true },
  owner: isOwner(u),
  noPass: u.noPass === true,
  premiumUntil: u.premiumUntil || 0,
  permanent: isPermanent(u),
  code: 'RBC-' + u.code,
})

// Kode sekali pakai untuk verifikasi (bio Roblox / DM Discord)
export const newCode = (prefix) => prefix + '-' + newPayCode()
export const newDigits = () => String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0')

// Ganti password: hash baru + naikkan versi sesi (semua perangkat lain keluar), lalu buat sesi baru
export async function setPassword(res, u, pw) {
  u.pass = await hashPassword(pw)
  delete u.noPass
  u.sv = (u.sv || 0) + 1
  await saveUser(u)
  await createSession(res, u.name, u.sv)
}

// Riwayat pembayaran Premium (terbaru dulu)
export const logPayment = (name, entry) => db.push('pays:' + name, JSON.stringify({ t: Date.now(), ...entry }), 50, 800 * 86400)

// Hapus akun beserta datanya. Penanda trial sengaja dipertahankan supaya tidak bisa klaim ulang.
export async function removeUser(u) {
  if (u.email) await db.del('em:' + u.email)
  await db.del('eml:' + u.name)
  await db.del('rstl:' + u.name)
  // Riwayat pantauan ikut dihapus, supaya tidak terbawa bila username dipakai lagi
  for (const p of ['wlog:', 'wfriends:']) for (const k of await db.keys(p + u.name + ':')) await db.del(k)
  await Promise.all(['wdg:', 'wdsent:', 'watch:'].map((p) => db.del(p + u.name)))
  if (u.roblox && (await db.get('rb:' + u.roblox.id)) === u.name) await db.del('rb:' + u.roblox.id)
  if (u.discord?.id && (await db.get('dc:' + u.discord.id)) === u.name) await db.del('dc:' + u.discord.id)
  if (u.discord?.id && (await db.get('dcreg:' + u.discord.id)) === u.name) await db.del('dcreg:' + u.discord.id)
  await Promise.all(['code:' + u.code, 'vfy:' + u.name, 'dvy:' + u.name, 'rst:' + u.name, 'fail:' + u.name, 'pays:' + u.name, 'hist:' + u.name, 'testi:' + u.name, 'u:' + u.name].map((k) => db.del(k)))
}

// ---------- Deteksi akun alt: satu perangkat (cookie) = satu akun ----------
const DEVICE_TTL = 400 * 86400
const ALT_REASON = 'Terdeteksi sebagai akun alt'

// Ikat perangkat ke akun. Kembalikan username pertama bila perangkat ini sudah milik akun LAIN yang masih ada.
export async function bindDevice(req, res, name) {
  let did = /(?:^|;\s*)rbc_did=([\w-]{20,60})/.exec(req.headers.cookie || '')?.[1]
  did ||= randomBytes(24).toString('base64url')
  req.did = did
  const secure = process.env.VERCEL ? '; Secure' : ''
  res.appendHeader('Set-Cookie', `rbc_did=${did}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DEVICE_TTL}${secure}`)
  const first = await db.get('dev:' + did)
  if (first && first !== name && (await db.get('u:' + first))) return first
  await db.set('dev:' + did, name, { ex: DEVICE_TTL })
  return null
}

// Username pemilik perangkat ini (bila akunnya masih ada), tanpa mengikat apa pun
export async function deviceOwner(req) {
  const did = /(?:^|;\s*)rbc_did=([\w-]{20,60})/.exec(req.headers.cookie || '')?.[1]
  const first = did && (await db.get('dev:' + did))
  return first && (await db.get('u:' + first)) ? first : null
}

// Khusus akun BARU: bila alt, langsung diblokir. Owner (dan perangkat owner) dikecualikan.
export async function blockIfAlt(req, res, user) {
  const first = await bindDevice(req, res, user.name)
  if (!first || isOwner(user) || first === OWNER_USERNAME) return false
  Object.assign(user, { banned: true, banReason: ALT_REASON, altOf: first, bannedAt: Date.now(), bannedBy: 'Sistem (deteksi akun alt)' })
  await saveUser(user)
  return true
}
