import { timingSafeEqual } from 'node:crypto'
import { guard } from './_guard.js'
import { db, dbReady } from './_db.js'
import {
  PRICE, USER_RE, hashPassword, checkPassword, readBody, createSession, destroySession,
  getUser, saveUser, isPremium, isOwner, OWNER_USERNAME, newPayCode, addPremium, publicUser,
} from './_auth.js'
import { readStalks, stalkBase } from './_stalk.js'

// aksi -> batas permintaan per menit per IP
const LIMITS = { register: 5, login: 10, logout: 30, me: 60, roblox: 10, stalks: 30, grant: 10 }
const GET_ACTIONS = new Set(['me', 'stalks'])
const ROBLOX_COOLDOWN = 7 * 86400e3
const MAX_FAILS = 8 // salah password berturut-turut sebelum akun dikunci 15 menit

let dummy // untuk menyamakan waktu respons saat username tidak ada
const fail = (res, code, error, extra = {}) => res.status(code).json({ error, ...extra })

function ownerKeyOk(sent) {
  const key = process.env.OWNER_KEY
  if (!key) return false
  const a = Buffer.from(String(sent || '')), b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}

export default async function handler(req, res) {
  const action = String(req.query.action || '')
  if (!(action in LIMITS)) return fail(res, 404, 'Aksi tidak dikenal.')
  if (req.method !== (GET_ACTIONS.has(action) ? 'GET' : 'POST')) return fail(res, 405, 'Metode tidak diizinkan.')
  if (!dbReady()) return fail(res, 503, 'Database (Redis) belum diatur di server.')
  if (!(await guard(req, res, { name: 'auth-' + action, limit: LIMITS[action] }))) return
  res.setHeader('Cache-Control', 'no-store')

  try {
    if (action === 'register') return await register(req, res)
    if (action === 'login') return await login(req, res)
    if (action === 'logout') { await destroySession(req, res); return res.status(200).json({ ok: true }) }
    if (action === 'grant') return await grant(req, res)

    const me = await getUser(req)
    if (action === 'me') {
      const user = me ? publicUser(me) : null
      const saweria = process.env.SAWERIA_USER
      return res.status(200).json({ user, price: PRICE, payUrl: saweria ? `https://saweria.co/${encodeURIComponent(saweria)}` : null })
    }
    if (!me) return fail(res, 401, 'Masuk dulu untuk melanjutkan.')
    if (action === 'roblox') return await setRoblox(req, res, me)
    if (action === 'stalks') {
      if (!me.roblox) return fail(res, 400, 'Atur username Roblox dulu di profil.')
      if (!isPremium(me)) return fail(res, 402, 'Fitur ini khusus Premium.', { locked: true, price: PRICE })
      return res.status(200).json({ ...(await readStalks(me)), premiumUntil: me.premiumUntil || 0, owner: isOwner(me) })
    }
  } catch (e) {
    console.error('auth gagal', action, e.message)
    return fail(res, 500, 'Terjadi kesalahan di server. Coba lagi.')
  }
}

function credentials(body) {
  return { name: String(body.username || '').trim().toLowerCase(), pw: String(body.password || '') }
}

async function register(req, res) {
  const body = await readBody(req)
  const { name, pw } = credentials(body)
  if (body.age16 !== true) return fail(res, 400, 'Fitur ini khusus pengguna berusia 16 tahun ke atas.')
  if (!USER_RE.test(name)) return fail(res, 400, 'Username 3–20 karakter: huruf kecil, angka, atau garis bawah.')
  if (pw.length < 6 || pw.length > 72) return fail(res, 400, 'Password minimal 6 karakter (maksimal 72).')
  if (name === OWNER_USERNAME && !ownerKeyOk(body.ownerKey)) {
    await new Promise((r) => setTimeout(r, 800))
    return fail(res, 403, 'Username ini dicadangkan untuk owner. Isi kunci owner untuk mendaftar.', { needOwnerKey: true })
  }

  const code = newPayCode()
  const user = { name, pass: await hashPassword(pw), created: Date.now(), roblox: null, premiumUntil: 0, code }
  // nx: dua pendaftaran bersamaan dengan username sama tidak bisa dua-duanya berhasil
  if (!(await db.set('u:' + name, JSON.stringify(user), { nx: true }))) return fail(res, 409, 'Username sudah dipakai.')
  await db.set('code:' + code, name)
  await createSession(res, name)
  res.status(200).json({ ok: true })
}

async function login(req, res) {
  const { name, pw } = credentials(await readBody(req))
  if (!USER_RE.test(name) || !pw) return fail(res, 401, 'Username atau password salah.')
  const failKey = 'fail:' + name
  if ((Number(await db.get(failKey)) || 0) >= MAX_FAILS)
    return fail(res, 429, 'Terlalu banyak percobaan. Coba lagi sekitar 15 menit.')

  const raw = await db.get('u:' + name)
  const user = raw ? JSON.parse(raw) : null
  dummy ||= await hashPassword('dummy-password')
  const ok = await checkPassword(pw, user ? user.pass : dummy)
  if (!user || !ok) {
    await db.incr(failKey, 900)
    return fail(res, 401, 'Username atau password salah.')
  }
  await db.del(failKey)
  await createSession(res, name)
  res.status(200).json({ ok: true })
}

async function setRoblox(req, res, me) {
  const body = await readBody(req)
  const input = String(body.roblox || '').trim().replace(/^@/, '')
  if (!/^\w{3,20}$/.test(input)) return fail(res, 400, 'Username Roblox berisi 3–20 huruf, angka, atau garis bawah.')
  if (me.roblox && me.roblox.name.toLowerCase() === input.toLowerCase())
    return res.status(200).json({ ok: true, user: publicUser(me) })
  if (me.roblox && Date.now() - me.roblox.at < ROBLOX_COOLDOWN)
    return fail(res, 429, 'Username Roblox hanya bisa diganti 7 hari sekali.')

  let found
  try {
    const r = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [input], excludeBannedUsers: false }),
      signal: AbortSignal.timeout(7000),
    })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    found = (await r.json()).data?.[0]
  } catch (e) {
    console.error('cek username roblox gagal', e.message)
    return fail(res, 502, 'Roblox tidak merespons. Coba lagi.')
  }
  if (!found?.id) return fail(res, 404, `Akun Roblox “${input}” tidak ditemukan.`)

  // 1 username Roblox hanya boleh dipasang di 1 akun (nx: yang lebih dulu menang, aman dari pendaftaran bersamaan)
  const claim = 'rb:' + found.id
  if (!(await db.set(claim, me.name, { nx: true })) && (await db.get(claim)) !== me.name)
    return fail(res, 409, 'Username Roblox ini sudah dipasang di akun lain. Satu username hanya untuk satu akun.')
  const old = me.roblox
  // base: jumlah pencarian sebelum disimpan, supaya hitungan hanya sejak sekarang
  me.roblox = { name: found.name, id: found.id, at: Date.now(), base: await stalkBase(found.name) }
  try { await saveUser(me) } catch (e) { await db.del(claim); throw e }
  if (old && old.id !== found.id && (await db.get('rb:' + old.id)) === me.name) await db.del('rb:' + old.id) // lepas klaim lama
  res.status(200).json({ ok: true, user: publicUser(me) })
}

// Pemilik memberi Premium manual (mis. donasi tanpa kode): header x-owner-key, body {username, months}
async function grant(req, res) {
  if (!process.env.OWNER_KEY) return fail(res, 503, 'OWNER_KEY belum diatur di environment.')
  if (!ownerKeyOk(req.headers['x-owner-key'])) {
    await new Promise((r) => setTimeout(r, 800))
    return fail(res, 401, 'Kunci owner salah.')
  }
  const body = await readBody(req)
  const raw = await db.get('u:' + String(body.username || '').trim().toLowerCase())
  if (!raw) return fail(res, 404, 'Username tidak ditemukan.')
  const months = Math.min(Math.max(Math.floor(Number(body.months) || 1), 1), 12)
  const until = await addPremium(JSON.parse(raw), months)
  res.status(200).json({ ok: true, premiumUntil: until })
}
