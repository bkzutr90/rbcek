import { timingSafeEqual } from 'node:crypto'
import { guard } from './_guard.js'
import { db, dbReady } from './_db.js'
import {
  PRICE, USER_RE, hashPassword, checkPassword, readBody, createSession, destroySession,
  getUser, saveUser, isPremium, isOwner, OWNER_USERNAME, newPayCode, addPremium, publicUser,
  newCode, newDigits, setPassword, logPayment, grantPremium, isPermanent,
} from './_auth.js'
import { readStalks, stalkBase } from './_stalk.js'
import { findRobloxUser, fetchBio, bioHasCode } from './_roblox.js'
import { sendWebhook, sendDm, botReady, WEBHOOK_RE, DISCORD_ID_RE } from './_discord.js'

// aksi -> batas permintaan per menit per IP
const LIMITS = {
  register: 5, login: 10, logout: 30, me: 60, roblox: 10, 'roblox-verify': 12, stalks: 30, grant: 10,
  password: 6, delete: 4, forgot: 5, reset: 8, 'discord-start': 5, 'discord-verify': 10, 'discord-unlink': 10, notify: 10, payments: 20,
}
const GET_ACTIONS = new Set(['me', 'stalks', 'payments'])
const ROBLOX_COOLDOWN = 7 * 86400e3
const MAX_FAILS = 8 // salah password berturut-turut sebelum akun dikunci 15 menit
const VERIFY_TTL = 900 // kode verifikasi berlaku 15 menit
const DM_CODE_TTL = 600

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
  // grant dipanggil dari /admin dengan kunci owner (bukan token sesi), jadi tanpa token seperti /api/stats
  if (!(await guard(req, res, { name: 'auth-' + action, limit: LIMITS[action], token: action !== 'grant' }))) return
  res.setHeader('Cache-Control', 'no-store')

  try {
    if (action === 'register') return await register(req, res)
    if (action === 'login') return await login(req, res)
    if (action === 'logout') { await destroySession(req, res); return res.status(200).json({ ok: true }) }
    if (action === 'grant') return await grant(req, res)
    if (action === 'forgot') return await forgot(req, res)
    if (action === 'reset') return await reset(req, res)

    const me = await getUser(req)
    if (action === 'me') {
      const user = me ? publicUser(me) : null
      const saweria = process.env.SAWERIA_USER
      return res.status(200).json({ user, price: PRICE, payUrl: saweria ? `https://saweria.co/${encodeURIComponent(saweria)}` : null, discordBot: botReady() })
    }
    if (!me) return fail(res, 401, 'Masuk dulu untuk melanjutkan.')
    if (action === 'roblox') return await startRoblox(req, res, me)
    if (action === 'roblox-verify') return await verifyRoblox(req, res, me)
    if (action === 'password') return await changePassword(req, res, me)
    if (action === 'delete') return await deleteAccount(req, res, me)
    if (action === 'discord-start') return await discordStart(req, res, me)
    if (action === 'discord-verify') return await discordVerify(req, res, me)
    if (action === 'discord-unlink') return await discordUnlink(res, me)
    if (action === 'notify') return await setNotify(req, res, me)
    if (action === 'payments') return res.status(200).json({ items: (await db.range('pays:' + me.name, 50)).map((v) => { try { return JSON.parse(v) } catch { return null } }).filter(Boolean) })
    if (action === 'stalks') {
      if (!me.roblox) return fail(res, 400, 'Atur username Roblox dulu di profil.')
      if (me.roblox.verified !== true) return fail(res, 403, 'Verifikasi kepemilikan akun Roblox dulu supaya catatan stalk hanya bisa dilihat pemilik asli.', { needVerify: true })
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
  await createSession(res, name, user.sv || 0)
  res.status(200).json({ ok: true })
}

// Langkah 1: cari akun Roblox, buat kode unik yang harus ditempel di bio Roblox
async function startRoblox(req, res, me) {
  const body = await readBody(req)
  const input = String(body.roblox || '').trim().replace(/^@/, '')
  if (!/^\w{3,20}$/.test(input)) return fail(res, 400, 'Username Roblox berisi 3–20 huruf, angka, atau garis bawah.')

  let found
  try { found = await findRobloxUser(input) } catch (e) {
    console.error('cek username roblox gagal', e.message)
    return fail(res, 502, 'Roblox tidak merespons. Coba lagi.')
  }
  if (!found?.id) return fail(res, 404, `Akun Roblox “${input}” tidak ditemukan.`)
  if (me.roblox?.verified === true && me.roblox.id === found.id) return res.status(200).json({ ok: true, user: publicUser(me) })
  if (me.roblox?.verified === true && me.roblox.id !== found.id && Date.now() - me.roblox.at < ROBLOX_COOLDOWN)
    return fail(res, 429, 'Username Roblox hanya bisa diganti 7 hari sekali.')

  // Kode lama dipakai ulang bila untuk akun yang sama, supaya memuat ulang halaman tidak membatalkan kode
  const prev = await db.get('vfy:' + me.name)
  const old = prev ? JSON.parse(prev) : null
  const code = old && old.id === found.id ? old.code : newCode('RBC')
  await db.set('vfy:' + me.name, JSON.stringify({ id: found.id, name: found.name, code }), { ex: VERIFY_TTL })
  res.status(200).json({ ok: true, pending: { name: found.name, id: found.id, code, ttl: VERIFY_TTL } })
}

// Langkah 2: cek bio Roblox; bila kode ada, username resmi tersimpan atas nama akun ini
async function verifyRoblox(req, res, me) {
  const raw = await db.get('vfy:' + me.name)
  if (!raw) return fail(res, 400, 'Kode verifikasi kedaluwarsa. Mulai lagi dari memasukkan username.')
  const p = JSON.parse(raw)
  let bio
  try { bio = await fetchBio(p.id) } catch (e) {
    console.error('baca bio gagal', e.message)
    return fail(res, 502, 'Roblox tidak merespons. Coba lagi.')
  }
  if (!bioHasCode(bio, p.code))
    return fail(res, 422, 'Kode belum ditemukan di bio akun Roblox itu. Simpan bio, tunggu beberapa detik, lalu coba lagi.')

  // Satu akun Roblox hanya untuk satu akun di sini. Klaim lama yang belum terverifikasi boleh diambil alih
  // oleh pemilik asli (yang terbukti lewat bio); klaim yang sudah terverifikasi tidak bisa direbut.
  const claim = 'rb:' + p.id
  const holder = await db.get(claim)
  if (holder && holder !== me.name) {
    const hraw = await db.get('u:' + holder)
    const h = hraw ? JSON.parse(hraw) : null
    if (h?.roblox?.id === p.id && h.roblox.verified === true)
      return fail(res, 409, 'Akun Roblox ini sudah terverifikasi di akun lain. Satu username hanya untuk satu akun.')
    if (h?.roblox?.id === p.id) { h.roblox = null; await saveUser(h) } // klaim palsu/lama dilepas
    await db.set(claim, me.name)
  } else if (!holder && !(await db.set(claim, me.name, { nx: true })) && (await db.get(claim)) !== me.name) {
    return fail(res, 409, 'Akun Roblox ini sudah dipasang di akun lain. Satu username hanya untuk satu akun.')
  }

  const old = me.roblox
  me.roblox = old && old.id === p.id
    ? { ...old, name: p.name, verified: true, vat: Date.now() } // tautan lama sekadar ditingkatkan jadi terverifikasi
    : { name: p.name, id: p.id, at: Date.now(), base: await stalkBase(p.name), verified: true, vat: Date.now() }
  try { await saveUser(me) } catch (e) { if (!old || old.id !== p.id) await db.del(claim); throw e }
  if (old && old.id !== p.id && (await db.get('rb:' + old.id)) === me.name) await db.del('rb:' + old.id)
  await db.del('vfy:' + me.name)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

// Cek password saat mengganti/menghapus; memakai penghitung gagal yang sama dengan login
async function passwordOk(res, me, pw) {
  const failKey = 'fail:' + me.name
  if ((Number(await db.get(failKey)) || 0) >= MAX_FAILS) { fail(res, 429, 'Terlalu banyak percobaan. Coba lagi sekitar 15 menit.'); return false }
  if (!(await checkPassword(String(pw || ''), me.pass))) { await db.incr(failKey, 900); fail(res, 401, 'Password saat ini salah.'); return false }
  await db.del(failKey)
  return true
}

async function changePassword(req, res, me) {
  const body = await readBody(req)
  const next = String(body.next || '')
  if (next.length < 6 || next.length > 72) return fail(res, 400, 'Password baru minimal 6 karakter (maksimal 72).')
  if (!(await passwordOk(res, me, body.current))) return
  await setPassword(res, me, next) // perangkat lain otomatis keluar
  res.status(200).json({ ok: true })
}

async function deleteAccount(req, res, me) {
  if (isOwner(me)) return fail(res, 403, 'Akun owner tidak bisa dihapus dari sini.')
  const body = await readBody(req)
  if (!(await passwordOk(res, me, body.password))) return
  if (me.roblox && (await db.get('rb:' + me.roblox.id)) === me.name) await db.del('rb:' + me.roblox.id)
  await Promise.all(['code:' + me.code, 'vfy:' + me.name, 'dvy:' + me.name, 'rst:' + me.name, 'fail:' + me.name, 'pays:' + me.name, 'u:' + me.name].map((k) => db.del(k)))
  await destroySession(req, res)
  res.status(200).json({ ok: true })
}

// ---------- Lupa password: tanpa email, lewat bio Roblox (terverifikasi) atau DM Discord ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const loadUser = async (name) => { const raw = USER_RE.test(name) ? await db.get('u:' + name) : null; return raw ? JSON.parse(raw) : null }

// Jawaban sengaja sama untuk akun yang ada maupun tidak, agar username tidak bisa ditebak-tebak
async function forgot(req, res) {
  const body = await readBody(req)
  const name = String(body.username || '').trim().toLowerCase()
  const method = body.method === 'discord' ? 'discord' : 'roblox'
  const u = await loadUser(name)
  if (u && (await db.incr('rstn:' + name, 3600)) > 10) return fail(res, 429, 'Terlalu banyak permintaan reset untuk akun ini. Coba lagi dalam 1 jam.')

  if (method === 'roblox') {
    const rb = String(body.roblox || '').trim().replace(/^@/, '').toLowerCase()
    const code = newCode('RST')
    if (u?.roblox?.verified === true && u.roblox.name.toLowerCase() === rb)
      await db.set('rst:' + name, JSON.stringify({ method, code }), { ex: VERIFY_TTL })
    else await sleep(300)
    return res.status(200).json({ ok: true, code, ttl: VERIFY_TTL })
  }
  if (!botReady()) return fail(res, 503, 'Reset lewat Discord belum diaktifkan di server.')
  if (u?.discord?.id) {
    const code = newDigits()
    await db.set('rst:' + name, JSON.stringify({ method, code }), { ex: DM_CODE_TTL })
    await db.del('rsta:' + name)
    await sendDm(u.discord.id, { content: `Kode reset password Cek Akun Roblox untuk **${name}**: **${code}**\nBerlaku 10 menit. Abaikan pesan ini jika bukan kamu yang meminta.` })
      .catch((e) => console.error('DM reset gagal', e.message))
  } else await sleep(300)
  res.status(200).json({ ok: true, ttl: DM_CODE_TTL })
}

async function reset(req, res) {
  const body = await readBody(req)
  const name = String(body.username || '').trim().toLowerCase()
  const pw = String(body.password || '')
  if (pw.length < 6 || pw.length > 72) return fail(res, 400, 'Password baru minimal 6 karakter (maksimal 72).')
  const bad = () => fail(res, 400, 'Verifikasi gagal. Periksa kode, lalu coba lagi.')
  const raw = USER_RE.test(name) ? await db.get('rst:' + name) : null
  const u = raw ? await loadUser(name) : null
  if (!raw || !u) { await sleep(300); return bad() }
  const r = JSON.parse(raw)

  let ok = false
  if (r.method === 'roblox') {
    if (u.roblox?.verified !== true) return bad()
    try { ok = bioHasCode(await fetchBio(u.roblox.id), r.code) } catch (e) { return fail(res, 502, 'Roblox tidak merespons. Coba lagi.') }
    if (!ok) return fail(res, 422, 'Kode belum ditemukan di bio Roblox. Simpan bio, tunggu beberapa detik, lalu coba lagi.')
  } else {
    if ((await db.incr('rsta:' + name, DM_CODE_TTL)) > 5) { await db.del('rst:' + name); return fail(res, 429, 'Terlalu banyak tebakan. Minta kode baru.') }
    const a = Buffer.from(String(body.code || '').trim()), b = Buffer.from(r.code)
    ok = a.length === b.length && timingSafeEqual(a, b)
    if (!ok) return bad()
  }
  await db.del('rst:' + name)
  await db.del('fail:' + name)
  await setPassword(res, u, pw)
  res.status(200).json({ ok: true })
}

// ---------- Discord: tautkan ID (kode lewat DM bot) dan pengaturan notifikasi ----------
async function discordStart(req, res, me) {
  if (!botReady()) return fail(res, 503, 'Bot Discord belum diaktifkan di server.')
  const id = String((await readBody(req)).id || '').trim()
  if (!DISCORD_ID_RE.test(id)) return fail(res, 400, 'ID Discord berupa angka 15–25 digit (aktifkan Mode Developer, klik kanan profilmu, Salin ID).')
  if ((await db.incr('dcn:' + me.name, 3600)) > 6) return fail(res, 429, 'Terlalu banyak percobaan. Coba lagi dalam 1 jam.')
  const code = newDigits()
  try { await sendDm(id, { content: `Kode verifikasi Discord untuk akun **${me.name}** di Cek Akun Roblox: **${code}**\nBerlaku 10 menit. Abaikan jika bukan kamu.` }) }
  catch (e) {
    console.error('DM verifikasi gagal', e.status ?? e.message)
    return fail(res, 422, 'Bot tidak bisa mengirim DM. Pastikan kamu satu server dengan bot dan DM dari anggota server diizinkan.')
  }
  await db.set('dvy:' + me.name, JSON.stringify({ id, code }), { ex: DM_CODE_TTL })
  await db.del('dvya:' + me.name)
  res.status(200).json({ ok: true })
}

async function discordVerify(req, res, me) {
  const raw = await db.get('dvy:' + me.name)
  if (!raw) return fail(res, 400, 'Kode kedaluwarsa. Minta kode baru.')
  if ((await db.incr('dvya:' + me.name, DM_CODE_TTL)) > 5) { await db.del('dvy:' + me.name); return fail(res, 429, 'Terlalu banyak tebakan. Minta kode baru.') }
  const p = JSON.parse(raw)
  const a = Buffer.from(String((await readBody(req)).code || '').trim()), b = Buffer.from(p.code)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return fail(res, 400, 'Kode salah.')
  me.discord = { id: p.id, at: Date.now() }
  await saveUser(me)
  await db.del('dvy:' + me.name)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

async function discordUnlink(res, me) {
  me.discord = null
  if (me.notify) me.notify.dm = false
  await saveUser(me)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

const testEmbed = (me) => ({
  embeds: [{ title: '✅ Notifikasi stalk aktif', description: `Kamu akan dapat pesan di sini setiap ada yang mengecek **${me.roblox?.name || 'akunmu'}**.`, color: 0x4d8dff, footer: { text: 'Cek Akun Roblox by Ferrsyz' } }],
})

async function setNotify(req, res, me) {
  if (!isPremium(me)) return fail(res, 402, 'Fitur ini khusus Premium.', { locked: true, price: PRICE })
  if (me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu untuk mengaktifkan notifikasi.', { needVerify: true })
  const body = await readBody(req)
  const old = me.notify || {}
  const webhook = body.webhook == null ? old.webhook || '' : String(body.webhook).trim()
  if (webhook && !WEBHOOK_RE.test(webhook)) return fail(res, 400, 'URL webhook Discord tidak valid. Contoh: https://discord.com/api/webhooks/123/abc…')
  const dm = body.dm == null ? Boolean(old.dm) : body.dm === true
  const on = body.on == null ? Boolean(old.on) : body.on === true
  if (dm && !me.discord?.id) return fail(res, 400, 'Tautkan dan verifikasi ID Discord dulu untuk notifikasi lewat DM.')
  if (on && !webhook && !dm) return fail(res, 400, 'Isi webhook atau aktifkan DM Discord dulu.')

  // Webhook baru / tombol uji: kirim pesan contoh supaya salah isi ketahuan langsung
  const jobs = []
  if (webhook && (webhook !== old.webhook || body.test === true)) jobs.push(['webhook', sendWebhook(webhook, testEmbed(me))])
  if (dm && (!old.dm || body.test === true)) jobs.push(['DM', sendDm(me.discord.id, testEmbed(me))])
  const results = await Promise.allSettled(jobs.map((j) => j[1]))
  const bad = results.findIndex((r) => r.status === 'rejected')
  if (bad >= 0) return fail(res, 422, jobs[bad][0] === 'webhook'
    ? 'Webhook tidak bisa dipakai (sudah dihapus atau URL salah). Periksa lagi.'
    : 'Bot tidak bisa mengirim DM. Pastikan DM dari anggota server diizinkan.')

  me.notify = { on, webhook, dm }
  await saveUser(me)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

// Pemilik mengatur Premium dari /admin: header x-owner-key, body {username, mode: 'days'|'permanent'|'revoke', days}
// mode 'lookup' hanya menampilkan status akun. (Tanpa mode, {months} lama tetap didukung.)
async function grant(req, res) {
  if (!process.env.OWNER_KEY) return fail(res, 503, 'OWNER_KEY belum diatur di environment.')
  if (!ownerKeyOk(req.headers['x-owner-key'])) {
    await new Promise((r) => setTimeout(r, 800))
    return fail(res, 401, 'Kunci owner salah.')
  }
  const body = await readBody(req)
  const name = String(body.username || '').trim().toLowerCase().replace(/^@/, '')
  const raw = USER_RE.test(name) ? await db.get('u:' + name) : null
  if (!raw) return fail(res, 404, 'Username login tidak ditemukan.')
  const target = JSON.parse(raw)
  const info = () => ({ username: target.name, premium: isPremium(target), permanent: isPermanent(target) && !isOwner(target), owner: isOwner(target), premiumUntil: target.premiumUntil || 0, roblox: target.roblox?.name || null })

  const mode = body.mode || (body.months ? 'days' : '')
  if (mode === 'lookup') return res.status(200).json({ ok: true, ...info() })
  if (isOwner(target)) return fail(res, 400, 'Akun owner sudah Premium selamanya.')

  let days = 0
  if (mode === 'days') {
    days = body.days != null ? Number(body.days) : Number(body.months) * 30
    if (!Number.isFinite(days) || days < 1 || days > 36500) return fail(res, 400, 'Jumlah hari harus 1–36500.')
    days = Math.floor(days)
  } else if (mode !== 'permanent' && mode !== 'revoke') return fail(res, 400, 'Mode tidak dikenal.')

  await grantPremium(target, { days, permanent: mode === 'permanent', revoke: mode === 'revoke' })
  await logPayment(target.name, { amount: 0, via: 'owner', ...(mode === 'days' ? { days } : mode === 'permanent' ? { permanent: true } : { revoked: true }) }).catch(() => {})
  res.status(200).json({ ok: true, mode, ...info() })
}
