import { createHash, randomBytes } from 'node:crypto'
import { timingSafeEqual } from 'node:crypto'
import { resolveMx } from 'node:dns/promises'
import { guard, isBot } from './_guard.js'
import { db, dbReady } from './_db.js'
import { mailReady, sendMail, EMAIL_RE } from './_mail.js'
import { manageKey } from './_apikey.js'
import {
  PRICE, USER_RE, hashPassword, checkPassword, readBody, createSession, destroySession,
  getUser, saveUser, isPremium, isOwner, OWNER_USERNAME, blockedText, bindDevice, appealToken, addAppeal, appealMsgs, addPremium, publicUser,
  newCode, newDigits, setPassword, logPayment, grantPremium, isPermanent, removeUser,
} from './_auth.js'
import { addBonus, readQuota, syncQuota, reserve, hasOpened } from './_quota.js'
import { readStalks, stalkBase, maskIp, parseDevice, logLookup } from './_stalk.js'
import { clientInfo, trackSeen, trackCheck } from './_stats.js'
import { addRecent } from './_recent.js'
import { findRobloxUser, fetchBio, bioHasCode } from './_roblox.js'
import { fetchPresence, fetchCloudUser } from './user.js'
import { isHidden } from './_hide.js'
import { isLogged, logActivity } from './_log.js'
import { removeRecent } from './_recent.js'
import { cloudReady, cloudFriends } from './_cloud.js'
import { PLANS } from './_paket.js'
import { takoReady, sweep } from './_tako.js'
import { watchSources, snapshot, diff, friendChanges, record, flushDigest, readLog, WATCH_TYPES } from './_watch.js'
import { allTesti, saveTesti, getTesti } from './_testi.js'
import { alertError } from './_alert.js'
import { dailyBackup } from './_backup.js'
import { remindExpiring } from './_ingatkan.js'
import { recordLogin, listDevices } from './_perangkat.js'
import { CATEGORIES, newId, getTicket, saveTicket, publicTicket, tellOwner } from './_tiket.js'
import { sendWebhook, sendDm, botReady, wibDate, WEBHOOK_RE, DISCORD_ID_RE } from './_discord.js'

// Daftar teman lewat Open Cloud bisa memakan waktu lebih dari 30 detik
export const config = { maxDuration: 60 }

// aksi -> batas permintaan per menit per IP
const LIMITS = {
  login: 10, logout: 30, me: 60, roblox: 10, 'roblox-verify': 12, stalks: 30, grant: 10,
  password: 6, trial: 5, delete: 4, forgot: 5, 'reset-link': 8, 'discord-start': 5, 'discord-verify': 10, 'discord-unlink': 10, notify: 10, payments: 20, 'bot-profile': 30, 'bot-cek': 30, 'bot-friends': 30, 'bot-watch': 5, 'bot-redeem': 20, 'bot-checkin': 20, 'bot-pantau': 20, 'bot-history': 30, history: 30, 'history-clear': 5, testimonials: 30, testimonial: 3, 'my-testimonial': 30, bulk: 3, apikey: 10, checkin: 5, announce: 30, sessions: 20, 'sessions-revoke': 5, 'email-send': 3, 'email-verify': 8, support: 3, tickets: 30, 'ticket-reply': 6, suspended: 20, fav: 30, cards: 30, watch: 20, redeem: 10, hide: 10, 'notify-status': 20,
}
const GET_ACTIONS = new Set(['me', 'stalks', 'payments', 'bot-profile', 'bot-cek', 'bot-watch', 'bot-friends', 'bot-history', 'cards', 'announce', 'sessions', 'history', 'testimonials', 'my-testimonial', 'notify-status'])
const TRIAL_DAYS = 3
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
  if (!isLogged(action) || req.method !== 'POST' || !process.env.BACKUP_WEBHOOK_URL) return route(req, res)

  // Jawaban ditahan sampai log terkirim, karena function di Vercel bisa berhenti begitu jawaban keluar
  const send = res.json.bind(res)
  let reply
  res.json = (d) => { reply = { d }; return res }
  let body = {}, before = null
  try {
    body = await readBody(req)
    if (!req.body) req.body = body // server dev: isi permintaan hanya bisa dibaca sekali
    before = await getUser(req)
  } catch (e) { console.error('persiapan log gagal', e.message) }
  await route(req, res)
  if (!reply) return
  if (res.statusCode < 400) {
    const name = before?.name || reply.d?.user?.name || String(body.username || '').trim().toLowerCase()
    await logActivity(action, name, body, reply.d || {}, before)
  }
  return send(reply.d)
}

async function route(req, res) {
  const action = String(req.query.action || '')
  if (!(action in LIMITS)) return fail(res, 404, 'Aksi tidak dikenal.')
  if (req.method !== (GET_ACTIONS.has(action) ? 'GET' : 'POST')) return fail(res, 405, 'Metode tidak diizinkan.')
  if (!dbReady()) return fail(res, 503, 'Database (Redis) belum diatur di server.')
  // grant dipanggil dari /admin dengan kunci owner (bukan token sesi), jadi tanpa token seperti /api/stats
  if (!(await guard(req, res, { name: 'auth-' + action, limit: LIMITS[action], token: action !== 'grant' }))) return
  res.setHeader('Cache-Control', 'no-store')

  try {
    if (action === 'bot-profile') return await botProfile(req, res)
    if (action === 'bot-cek') return await botCek(req, res)
    if (action === 'bot-friends') return await botFriends(req, res)
    if (action === 'bot-watch') return await botWatch(req, res)
    if (action === 'bot-redeem') return await botRedeem(req, res)
    if (action === 'bot-checkin') return await botCheckin(req, res)
    if (action === 'bot-pantau') return await botPantau(req, res)
    if (action === 'bot-history') return await botHistory(req, res)
    if (action === 'login') return await login(req, res)
    if (action === 'suspended') return await suspended(req, res)
    if (action === 'support') return await support(req, res)
    if (action === 'tickets') return await tickets(req, res)
    if (action === 'ticket-reply') return await ticketReply(req, res)
    if (action === 'logout') { await destroySession(req, res); return res.status(200).json({ ok: true }) }
    if (action === 'grant') return await grant(req, res)
    if (action === 'forgot') return await forgot(req, res)
    if (action === 'reset-link') return await resetLink(req, res)

    const me = await getUser(req)
    if (action === 'fav') return await fav(req, res, me)
    if (action === 'cards') return await cards(res, me)
    if (action === 'history') {
      if (!me) return fail(res, 401, 'Masuk dulu.')
      return res.status(200).json({ items: await readHistory(me) })
    }
    if (action === 'history-clear') {
      if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
      if (!me) return fail(res, 401, 'Masuk dulu.')
      await db.del('hist:' + me.name)
      return res.status(200).json({ ok: true })
    }
    if (action === 'testimonial') return await testimonial(req, res, me)
    if (action === 'bulk') return await bulk(req, res, me)
    if (action === 'checkin') return await checkin(req, res, me)
    if (action === 'sessions') return me ? res.status(200).json({ items: await listDevices(req, me) }) : fail(res, 401, 'Masuk dulu.')
    if (action === 'sessions-revoke') {
      if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
      if (!me) return fail(res, 401, 'Masuk dulu.')
      // Menaikkan versi mematikan semua sesi; perangkat ini langsung diberi sesi baru
      me.sv = (me.sv || 0) + 1
      await saveUser(me)
      await createSession(res, me.name, me.sv)
      return res.status(200).json({ ok: true })
    }
    if (action === 'watch') return await watch(req, res, me)
    if (action === 'hide') return await setHide(req, res, me)
    if (action === 'notify-status') return res.status(200).json({ last: JSON.parse((await db.get('nfs:' + me.name)) || 'null'), linked: Boolean(me.roblox) && (await db.get('rb:' + me.roblox.id)) === me.name })
    if (action === 'email-send') return await emailSend(req, res, me)
    if (action === 'email-verify') return await emailVerify(req, res, me)
    if (action === 'redeem') return await redeem(req, res, me)
    if (action === 'announce') return res.status(200).json({ items: JSON.parse((await db.get('announce')) || 'null') })
    if (action === 'testimonials') return await testimonials(res)
    if (action === 'my-testimonial') {
      if (!me) return fail(res, 401, 'Masuk dulu.')
      return res.status(200).json({ item: (await getTesti(me.name)) || null })
    }
    if (action === 'me') {
      // Akun yang menautkan Discord sebelum ada indeks 'dc:' ikut terdaftar saat membuka /akun
      if (me?.discord?.id) {
        await db.set('dc:' + me.discord.id, me.name)
        await db.set('dcreg:' + me.discord.id, me.name)
      }
      if (me) await bindDevice(req, res, me.name) // pengguna yang sudah login ikut tercatat perangkatnya
      const user = me ? publicUser(me) : null
      if (me?.roblox?.id) user.avatar = await headshot(me.roblox.id)
      const quota = me ? await readQuota(me, req) : null
      const redeemActive = me ? await hasActiveVoucher(me).catch(() => false) : false
      return res.status(200).json({ user, quota, redeemActive, plans: PLANS, price: PRICE, payReady: takoReady(), discordBot: botReady(), mailReady: mailReady(), discordLogin: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET) })
    }
    if (!me) return fail(res, 401, 'Masuk dulu untuk melanjutkan.')
    if (action === 'roblox') return await startRoblox(req, res, me)
    if (action === 'roblox-verify') return await verifyRoblox(req, res, me)
    if (action === 'trial') return await claimTrial(res, me)
    if (action === 'password') return await changePassword(req, res, me)
    if (action === 'delete') return await deleteAccount(req, res, me)
    if (action === 'discord-start') return await discordStart(req, res, me)
    if (action === 'discord-verify') return await discordVerify(req, res, me)
    if (action === 'discord-unlink') return await discordUnlink(res, me)
    if (action === 'apikey') return await manageKey(req, res, me)
    if (action === 'notify') return await setNotify(req, res, me)
    if (action === 'payments') return res.status(200).json({ items: (await db.range('pays:' + me.name, 50)).map((v) => { try { return JSON.parse(v) } catch { return null } }).filter(Boolean) })
    if (action === 'stalks') {
      if (!me.roblox) return fail(res, 400, 'Atur username Roblox dulu di profil.')
      if (me.roblox.verified !== true) return fail(res, 403, 'Verifikasi kepemilikan akun Roblox dulu supaya catatan stalk hanya bisa dilihat pemilik asli.', { needVerify: true })
      if (!isPremium(me)) {
        // Teaser: hanya angka, detail (waktu, lokasi, perangkat) tidak dikirim
        const { count, items } = await readStalks(me)
        const week = items.filter((x) => x.t >= Date.now() - 7 * 86400e3).length
        return fail(res, 402, 'Fitur ini khusus Premium.', { locked: true, price: PRICE, count, week })
      }
      return res.status(200).json({ ...(await readStalks(me)), premiumUntil: me.premiumUntil || 0, owner: isOwner(me) })
    }
  } catch (e) {
    console.error('auth gagal', action, e.message)
    await alertError('auth/' + (action in LIMITS ? action : 'lain'), e.message)
    return fail(res, 500, 'Terjadi kesalahan di server. Coba lagi.')
  }
}

function credentials(body) {
  return { name: String(body.username || '').trim().toLowerCase(), pw: String(body.password || '') }
}

// ---------- Daftar favorit ----------
async function fav(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  const body = await readBody(req)
  const name = String(body.name || '').trim().toLowerCase()
  if (!USER_RE.test(name)) return fail(res, 400, 'Username Roblox tidak valid.')
  const favs = (me.favs || []).filter((n) => n !== name)
  if (body.on) {
    if (favs.length >= 30) return fail(res, 400, 'Favorit maksimal 30 akun.')
    favs.unshift(name)
  }
  me.favs = favs
  await saveUser(me)
  res.status(200).json({ favs })
}

// Nama tampilan dan foto untuk kartu di daftar favorit dan pantau
async function cards(res, me) {
  if (!me) return fail(res, 401, 'Masuk dulu.')
  const names = [...new Set([...(me.favs || []), ...(me.watch || []).map((w) => w.name.toLowerCase())])]
  const items = {}
  if (!names.length) return res.status(200).json({ items })
  try {
    const found = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: names, excludeBannedUsers: false }), signal: AbortSignal.timeout(7000) })
    if (!found.ok) throw new Error('Roblox HTTP ' + found.status)
    const users = (await found.json()).data || []
    const img = users.length ? await roblox(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${users.map((u) => u.id).join(',')}&size=150x150&format=Png`).catch(() => null) : null
    const heads = Object.fromEntries((img?.data || []).map((t) => [t.targetId, t.imageUrl]))
    for (const u of users) items[u.requestedUsername.toLowerCase()] = { name: u.name, displayName: u.displayName, head: heads[u.id] || null }
  } catch (e) { console.error('kartu akun gagal', e.status ?? e.message) }
  res.status(200).json({ items })
}

// ---------- Testimoni ----------
// Username disensor di server, jadi nama lengkap tidak pernah dikirim ke halaman depan
const censor = (n) => {
  const keep = n.length <= 4 ? 1 : n.length <= 7 ? 2 : 3
  return n.slice(0, keep) + '*'.repeat(n.length - keep * 2) + n.slice(-keep)
}

async function testimonials(res) {
  const list = (await allTesti()).filter((t) => t.approved).slice(0, 12)
  const users = list.length ? (await db.mget(list.map((t) => 'u:' + t.name))).map((v) => JSON.parse(v || 'null')) : []
  const ids = users.map((u) => u?.roblox?.id).filter(Boolean)
  const img = ids.length ? await roblox(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(',')}&size=150x150&format=Png`).catch(() => null) : null
  const heads = Object.fromEntries((img?.data || []).map((t) => [t.targetId, t.imageUrl]))
  res.status(200).json({ items: list.map((t, i) => ({ name: censor(t.name), text: t.text, rating: t.rating, head: heads[users[i]?.roblox?.id] || null })) })
}

async function testimonial(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  if (me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu untuk memberi ulasan.')
  const body = await readBody(req)
  const text = String(body.text || '').trim(), rating = Math.floor(Number(body.rating))
  if (text.length < 10 || text.length > 200) return fail(res, 400, 'Ulasan 10–200 karakter.')
  if (!(rating >= 1 && rating <= 5)) return fail(res, 400, 'Pilih nilai 1 sampai 5.')
  if (await getTesti(me.name)) return fail(res, 409, 'Kamu sudah memberikan ulasan. Terima kasih!')
  await saveTesti({ name: me.name, text, rating, approved: false, t: Date.now() })
  // Notifikasi ke webhook yang sama dengan '🔥 API bermasalah'; gagal kirim tidak membatalkan ulasan
  const hook = process.env.ALERT_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
  if (hook) await sendWebhook(hook, { embeds: [{ title: '📝 Ulasan baru', color: 0xfbbf24, timestamp: new Date().toISOString(), fields: [
    { name: 'Username', value: '`' + me.name + '`', inline: true },
    { name: 'Nilai', value: '★'.repeat(rating) + '☆'.repeat(5 - rating), inline: true },
    { name: 'Ulasan', value: text },
    { name: 'Status', value: 'Menunggu persetujuan di admin' },
  ] }] }).catch((e) => console.error('notifikasi ulasan gagal', e.status ?? e.message))
  res.status(200).json({ ok: true })
}

// ---------- Cek banyak username (Premium) ----------
async function bulk(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  if (!isPremium(me)) return fail(res, 402, 'Cek banyak khusus Premium.')
  const body = await readBody(req)
  const names = [...new Set((Array.isArray(body.names) ? body.names : []).map((n) => String(n).trim().toLowerCase()).filter((n) => /^\w{3,20}$/.test(n)))].slice(0, 20)
  if (!names.length) return fail(res, 400, 'Masukkan minimal satu username yang valid.')
  const r = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: names, excludeBannedUsers: false }), signal: AbortSignal.timeout(7000) })
  if (!r.ok) return fail(res, 502, 'Roblox tidak merespons. Coba lagi.')
  const found = new Map(((await r.json()).data || []).map((u) => [u.requestedUsername.toLowerCase(), u.id]))
  const safe = (url) => roblox(url).catch(() => null)
  const items = []
  // Bertahap 4 akun sekaligus supaya tidak kena batas Roblox
  for (let i = 0; i < names.length; i += 4) {
    items.push(...await Promise.all(names.slice(i, i + 4).map(async (name) => {
      const id = found.get(name)
      if (!id) return { name, found: false }
      const [info, friends, followers] = await Promise.all([safe(`https://users.roblox.com/v1/users/${id}`), safe(`https://friends.roblox.com/v1/users/${id}/friends/count`), safe(`https://friends.roblox.com/v1/users/${id}/followers/count`)])
      return { name: info?.name || name, found: true, id, displayName: info?.displayName ?? null, created: info?.created ?? null, banned: info?.isBanned ?? null, friends: friends?.count ?? null, followers: followers?.count ?? null }
    })))
  }
  res.status(200).json({ items })
}

// ---------- Check-in harian: tiap 3 kali check-in = +1 kuota bulan ini ----------
async function checkin(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  if (isPremium(me)) return fail(res, 400, 'Akun Premium sudah tanpa batas.')
  // Wajib verifikasi supaya tidak dipanen lewat banyak akun
  if (me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu untuk ikut check-in.')
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  if (!(await db.set(`checkin:${me.roblox.id}:${day}`, '1', { nx: true, ex: 2 * 86400 }))) return fail(res, 409, 'Sudah check-in hari ini. Kembali besok.')
  const points = await db.incr('checkinpt:' + me.roblox.id, 60 * 86400)
  const bonus = points % 3 === 0
  if (bonus) await addBonus(me, req)
  res.status(200).json({ bonus, left: 3 - (points % 3 || 3), quota: await readQuota(me, req) })
}

// ---------- Kode voucher Premium (sekali pakai) ----------
async function redeem(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  return useVoucher(res, me, (await readBody(req)).code)
}

// Command /redeem di bot Discord: akun dicari dari ID Discord yang tertaut
async function botRedeem(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const body = await readBody(req)
  const me = await botMember(res, body.discord)
  if (me) return useVoucher(res, me, body.code)
}

// Akun website milik pemakai bot. null = tidak bisa dipakai (pesan error sudah dikirim)
async function botMember(res, input) {
  const discord = String(input || '')
  if (!DISCORD_ID_RE.test(discord)) { fail(res, 400, 'ID Discord tidak valid.'); return null }
  const name = await db.get('dc:' + discord)
  const me = name ? await loadUser(name) : null
  if (!me || me.discord?.id !== discord) { fail(res, 403, 'Discord kamu belum tertaut. Tautkan dulu di halaman /akun website.'); return null }
  if (me.banned) { fail(res, 403, 'Akun websitemu diblokir.'); return null }
  return me
}

async function botCheckin(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const me = await botMember(res, (await readBody(req)).discord)
  if (me) return checkin(req, res, me)
}

// op: tambah | hapus | daftar | atur
async function botPantau(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const body = await readBody(req)
  const me = await botMember(res, body.discord)
  if (!me) return
  if (body.op === 'tambah') return editWatch(res, me, { name: body.name })
  if (body.op === 'hapus') {
    const want = String(body.name || '').trim().toLowerCase()
    const hit = (me.watch || []).find((w) => w.name.toLowerCase() === want)
    if (!hit) return fail(res, 404, 'Akun itu tidak ada di daftar pantauanmu.')
    return editWatch(res, me, { remove: hit.id })
  }
  if (body.op === 'atur' && body.types !== undefined) {
    const types = WATCH_TYPES.filter((t) => Array.isArray(body.types) && body.types.includes(t))
    if (!types.length) return fail(res, 400, 'Pilih minimal satu jenis notifikasi.')
    me.watchTypes = types
    await saveUser(me)
  }
  res.status(200).json({ watch: me.watch || [], types: me.watchTypes || WATCH_TYPES })
}

// Riwayat cek milik akun, tanpa nama yang dobel
async function readHistory(me) {
  const seen = new Set()
  return (await db.range('hist:' + me.name, 30)).map((v) => JSON.parse(v)).filter((h) => !seen.has(h.name) && seen.add(h.name))
}

async function botHistory(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const me = await botMember(res, req.query.discord)
  if (me) res.status(200).json({ items: await readHistory(me) })
}

// Untuk alert di /akun: masih ada kode yang belum kedaluwarsa, kuotanya sisa, dan belum dipakai akun ini?
// Daftar kode disimpan 60 detik supaya Redis tidak di-SCAN setiap /akun dibuka
let voucherCache = { at: 0, items: [] }
async function hasActiveVoucher(me) {
  if (isPermanent(me) || isOwner(me)) return false
  if (Date.now() - voucherCache.at > 60_000) {
    const rows = await db.mget(await db.keys('voucher:'))
    voucherCache = { at: Date.now(), items: rows.filter(Boolean).map((v) => JSON.parse(v)) }
  }
  for (const v of voucherCache.items) {
    if (v.exp < Date.now()) continue
    const [count, last, claimed] = await db.mget([`vcount:${v.code}`, `vused:${v.code}`, `vclaim:${v.code}:${me.name}`])
    const used = Number(count) || (last ? 1 : 0)
    if (!claimed && last !== me.name && used < (v.max || 1)) return true
  }
  return false
}

// Dipakai website dan bot, jadi aturan dan batas percobaannya sama
async function useVoucher(res, me, input) {
  if ((await db.incr('redeem:' + me.name, 3600)) > 10) return fail(res, 429, 'Terlalu banyak percobaan. Coba lagi 1 jam lagi.')
  const code = String(input || '').trim().toUpperCase()
  const v = /^[A-Z0-9-]{6,20}$/.test(code) && JSON.parse((await db.get('voucher:' + code)) || 'null')
  if (!v || v.exp < Date.now()) return fail(res, 404, 'Kode tidak ditemukan atau sudah kedaluwarsa.')
  if (isPermanent(me) || isOwner(me)) return fail(res, 400, 'Akunmu sudah Premium permanen.')
  // Satu akun hanya sekali per kode, dan total pemakai tidak boleh melewati kuota
  const KEEP = 5 * 365 * 86400
  const before = await db.get('vused:' + code)
  if (before) await db.set('vcount:' + code, '1', { nx: true }) // kode lama (sebelum ada kuota) sudah terpakai 1x
  const claim = `vclaim:${code}:${me.name}`
  if (before === me.name || !(await db.set(claim, '1', { nx: true }))) return fail(res, 409, 'Kamu sudah memakai kode ini.')
  const used = await db.incr('vcount:' + code, KEEP)
  if (used > (v.max || 1)) {
    await db.decr('vcount:' + code)
    await db.del(claim)
    return fail(res, 409, 'Kuota kode ini sudah habis.')
  }
  await db.set('vused:' + code, me.name)
  await grantPremium(me, { days: v.days })
  await logPayment(me.name, { amount: 0, via: 'voucher', days: v.days }).catch(() => {})
  // Catat di log admin dan kabari webhook yang sama dengan '📩 Banding blokir'
  await db.push('adminlog', JSON.stringify({ t: Date.now(), action: 'redeem', target: me.name, note: `Kode ${code}, +${v.days} hari, sisa ${(v.max || 1) - used}/${v.max || 1}` }), 50, 365 * 86400).catch(() => {})
  const hook = process.env.SUPPORT_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
  if (hook) await sendWebhook(hook, { embeds: [{ title: '🎟️ Kode redeem dipakai', color: 0x22c55e, timestamp: new Date().toISOString(), fields: [
    { name: 'Username', value: '`' + me.name + '`', inline: true },
    { name: 'Kode', value: '`' + code + '`', inline: true },
    { name: 'Premium', value: `+${v.days} hari`, inline: true },
    { name: 'Sisa kuota', value: `${(v.max || 1) - used}/${v.max || 1} (terpakai ${used})`, inline: true },
  ] }] }).catch((e) => console.error('notifikasi redeem gagal', e.status ?? e.message))
  res.status(200).json({ days: v.days, user: publicUser(me) })
}

// Tautan langsung ke detail akun di admin
const adminLink = (req, name) => ({ name: 'Tindakan', value: `[Buka di admin untuk blokir](https://${req.headers.host}/admin/user_info?u=${name})` })

// Form /support membuat tiket
async function support(req, res) {
  const body = await readBody(req)
  const username = String(body.username || '').trim(), email = String(body.email || '').trim()
  const category = String(body.category || ''), message = String(body.message || '').trim()
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return fail(res, 400, 'Username tidak valid (3–20 huruf, angka, atau _).')
  if (email.length > 100 || !EMAIL_RE.test(email)) return fail(res, 400, 'Email wajib diisi dengan benar, supaya kamu dikabari saat tiket dibalas.')
  if (!Object.hasOwn(CATEGORIES, category)) return fail(res, 400, 'Pilih kategori bantuan.')
  if (message.length < 10 || message.length > 1000) return fail(res, 400, 'Pesan harus 10–1000 karakter.')
  const ipKey = 'support:' + createHash('sha256').update(clientInfo(req).ip).digest('hex').slice(0, 16)
  if ((await db.incr(ipKey, 3600)) > 5) return fail(res, 429, 'Terlalu banyak tiket dari jaringan ini. Coba lagi 1 jam lagi.')
  const me = await getUser(req)
  const t = { id: newId(), username, email, category, account: me?.name || null, status: 'Pending', created: Date.now(), msgs: [{ from: 'user', text: message, t: Date.now() }] }
  await saveTicket(t)
  if (me) await db.push('tickets:' + me.name, t.id, 30, 180 * 86400)
  await tellOwner(req, t, message, '🎫 Tiket baru')
  res.status(200).json({ id: t.id })
}

// Riwayat: ID yang disimpan browser + tiket milik akun yang sedang login
async function tickets(req, res) {
  const body = await readBody(req)
  const me = await getUser(req)
  const ids = new Set([...(Array.isArray(body.ids) ? body.ids.slice(0, 30).map(String) : []), ...(me ? await db.range('tickets:' + me.name, 30) : [])])
  const items = (await Promise.all([...ids].map(getTicket))).filter(Boolean).sort((a, b) => b.updated - a.updated)
  res.status(200).json({ items: items.map(publicTicket) })
}

async function ticketReply(req, res) {
  const body = await readBody(req)
  const t = await getTicket(String(body.id || '')), text = String(body.text || '').trim()
  if (!t) return fail(res, 404, 'Tiket tidak ditemukan.')
  if (text.length < 2 || text.length > 1000) return fail(res, 400, 'Pesan harus 2–1000 karakter.')
  if (t.msgs.length >= 40) return fail(res, 400, 'Percakapan sudah penuh. Buat tiket baru.')
  t.msgs.push({ from: 'user', text, t: Date.now() })
  t.status = 'Pending'
  await saveTicket(t)
  await tellOwner(req, t, text, '💬 Balasan tiket')
  res.status(200).json({ ok: true })
}

// Halaman /suspended: akun diblokir tidak dapat sesi, hanya tiket banding untuk membaca dan mengirim pesan
async function suspended(req, res) {
  const body = await readBody(req)
  const token = String(body.token || ''), text = String(body.text || '').trim()
  const name = token && (await db.get('appeal:' + token))
  const user = name ? JSON.parse((await db.get('u:' + name)) || 'null') : null
  if (!user) return fail(res, 403, 'Sesi halaman ini habis.')
  if (!user.banned) return res.status(200).json({ active: true })
  if (text) {
    if (user.appeal?.rejected) return fail(res, 409, 'Banding sudah ditolak.')
    if (text.length < 10 || text.length > 1000) return fail(res, 400, 'Pesan harus 10–1000 karakter.')
    const last = appealMsgs(user).slice(-5)
    if (last.length === 5 && last.every((m) => m.from === 'user')) return fail(res, 429, 'Tunggu balasan owner dulu.')
    addAppeal(user, 'user', text)
    await saveUser(user)
    const url = process.env.SUPPORT_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
    if (url) await sendWebhook(url, { embeds: [{ title: '📩 Banding blokir', color: 0xf59e0b, fields: [{ name: 'Username', value: '`' + name + '`' }, { name: 'Pesan', value: text }, adminLink(req, name)] }] }).catch((e) => console.error('notifikasi banding gagal', e.message))
  }
  res.status(200).json({ name: user.name, reason: user.banReason || '', since: user.bannedAt || 0, by: user.bannedBy || '', rejected: Boolean(user.appeal?.rejected), msgs: appealMsgs(user) })
}

// Peringatan saja (tanpa blokir): akun baru dari IP dan browser yang sama dalam 7 hari terakhir
export async function warnSimilar(req, name) {
  try {
    const { ip } = clientInfo(req)
    const key = 'fp:' + createHash('sha256').update(ip + '|' + String(req.headers['user-agent'] || '')).digest('hex').slice(0, 24)
    const others = (await db.range(key, 10)).filter((n) => n !== name && n !== OWNER_USERNAME)
    await db.push(key, name, 10, 7 * 86400)
    const url = process.env.SIGNUP_WEBHOOK_URL
    if (!url || !others.length || name === OWNER_USERNAME) return
    await sendWebhook(url, { embeds: [{
      title: '⚠️ Kemungkinan akun alt (belum diblokir)',
      color: 0xf59e0b,
      fields: [
        { name: 'Akun baru', value: '`' + name + '`', inline: true },
        { name: 'Akun serupa', value: others.map((n) => '`' + n + '`').join(', ') },
        { name: 'Deteksi', value: 'IP dan browser sama dalam 7 hari. Bisa saja orang berbeda, cek dulu.' },
        adminLink(req, name),
      ],
      timestamp: new Date().toISOString(),
    }] })
  } catch (e) {
    console.error('peringatan alt gagal', e.message)
  }
}

// Beri tahu owner di Discord saat ada akun baru. URL webhook ada di env SIGNUP_WEBHOOK_URL (bukan di kode);
// tanpa env ini notifikasi dilewati. Gagal kirim tidak boleh menggagalkan pendaftaran.
export async function notifySignup(req, name, discordId) {
  const url = process.env.SIGNUP_WEBHOOK_URL
  if (!url) return
  try {
    const c = clientInfo(req)
    const where = [c.city, c.region, c.country].filter(Boolean).join(', ') || 'Tidak diketahui'
    await sendWebhook(url, { embeds: [{
      title: '🆕 Akun baru terdaftar',
      color: 0x4d8dff,
      fields: [
        { name: 'Username', value: '`' + name + '`', inline: true },
        ...(discordId ? [{ name: 'Daftar lewat Discord', value: `<@${discordId}> (\`${discordId}\`)` }] : []),
        { name: 'Waktu', value: new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) + ' WIB', inline: true },
        { name: 'IP (sebagian)', value: '`' + maskIp(c.ip) + '`', inline: true },
        { name: 'Lokasi perkiraan', value: where },
        { name: 'Perangkat', value: parseDevice(String(req.headers['user-agent'] || '')) },
        adminLink(req, name),
      ],
      timestamp: new Date().toISOString(),
    }] })
  } catch (e) { console.error('notifikasi daftar gagal', e.status ?? e.message) }
}

async function login(req, res) {
  const body = await readBody(req)
  const { name, pw } = credentials(body)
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
  if (user.banned) return fail(res, 403, blockedText(user), { appeal: await appealToken(user) })
  const session = await createSession(res, name, user.sv || 0, body.remember !== false)
  await bindDevice(req, res, name)
  await recordLogin(req, user, session)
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
  await syncQuota(me).catch((e) => console.error('sinkron kuota gagal', e.message))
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

// Trial Premium gratis 3 hari, 1x per akun. Syaratnya Roblox terverifikasi dan Premium sedang tidak aktif.
// Penanda 'trial:<username>' dan 'trial:rb:<id Roblox>' sengaja tidak ikut dihapus saat akun dihapus,
// supaya trial tidak bisa diambil ulang dengan daftar ulang / memakai akun Roblox yang sama.
async function claimTrial(res, me) {
  if (isOwner(me) || isPremium(me)) return fail(res, 400, 'Premium kamu sedang aktif. Trial hanya untuk akun gratis.')
  if (me.trial) return fail(res, 409, 'Trial gratis sudah pernah kamu pakai.')
  if (me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu untuk klaim trial.', { needVerify: true })

  // nx: klaim bersamaan (klik ganda / dua tab) hanya bisa berhasil sekali
  const byName = 'trial:' + me.name, byRoblox = 'trial:rb:' + me.roblox.id
  if (!(await db.set(byName, String(Date.now()), { nx: true }))) return fail(res, 409, 'Trial gratis sudah pernah kamu pakai.')
  if (!(await db.set(byRoblox, me.name, { nx: true }))) {
    await db.del(byName)
    return fail(res, 409, 'Akun Roblox ini sudah pernah dipakai untuk klaim trial.')
  }
  try {
    me.trial = Date.now()
    await grantPremium(me, { days: TRIAL_DAYS })
  } catch (e) {
    me.trial = 0
    await Promise.all([db.del(byName), db.del(byRoblox)]).catch(() => {})
    throw e
  }
  await logPayment(me.name, { amount: 0, via: 'trial', days: TRIAL_DAYS }).catch(() => {})
  // Channel dan format disamakan dengan '🎟️ Kode redeem dipakai'
  const hook = process.env.SUPPORT_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
  if (hook) await sendWebhook(hook, { embeds: [{ title: '🎁 Trial Premium diklaim', color: 0x22c55e, timestamp: new Date().toISOString(), fields: [
    { name: 'Username', value: '`' + me.name + '`', inline: true },
    { name: 'Roblox', value: '`' + me.roblox.name + '`', inline: true },
    { name: 'Premium', value: `+${TRIAL_DAYS} hari`, inline: true },
    { name: 'Berlaku sampai', value: wibDate(me.premiumUntil), inline: true },
  ] }] }).catch((e) => console.error('notifikasi trial gagal', e.status ?? e.message))
  res.status(200).json({ ok: true, user: publicUser(me) })
}

async function changePassword(req, res, me) {
  const body = await readBody(req)
  const next = String(body.next || '')
  if (next.length < 6 || next.length > 72) return fail(res, 400, 'Password baru minimal 6 karakter (maksimal 72).')
  if (!me.noPass && !(await passwordOk(res, me, body.current))) return
  await setPassword(res, me, next) // perangkat lain otomatis keluar
  res.status(200).json({ ok: true })
}

async function deleteAccount(req, res, me) {
  if (isOwner(me)) return fail(res, 403, 'Akun owner tidak bisa dihapus dari sini.')
  const body = await readBody(req)
  if (!me.noPass && !(await passwordOk(res, me, body.password))) return
  await removeUser(me)
  await destroySession(req, res)
  res.status(200).json({ ok: true })
}

// ---------- Lupa password: tanpa email, lewat bio Roblox (terverifikasi) atau DM Discord ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const loadUser = async (name) => { const raw = USER_RE.test(name) ? await db.get('u:' + name) : null; return raw ? JSON.parse(raw) : null }

// Jawaban sengaja sama untuk akun yang ada maupun tidak, agar username tidak bisa ditebak-tebak
// Maksimal 5 email kode per jam untuk satu alamat
async function mailCode(to, code, purpose) {
  if ((await db.incr('emto:' + to, 3600)) > 5) throw Object.assign(new Error('limit'), { limit: true })
  await sendMail(to, `${code} adalah kode ${purpose}`, { title: 'Verifikasi email', intro: `Masukkan kode ini di website untuk ${purpose}.`, code, note: 'Berlaku 10 menit. Jangan berikan ke siapa pun. Abaikan email ini jika bukan kamu yang meminta.' })
}

const sameCode = (input, code) => { const a = Buffer.from(String(input || '').trim()), b = Buffer.from(code); return a.length === b.length && timingSafeEqual(a, b) }

// Salah ketik yang sering terjadi. Sebagian domain ini benar-benar ada, jadi cek DNS saja tidak cukup.
const SALAH_KETIK = /@(gmail\.(co|cok|con|cm|om|comm)|(gmial|gmai|gmal|gnail|gamil)\.com|yahoo\.(co|con|cok)|(hotmail|outlook)\.(co|con|cok))$/

// false hanya bila domainnya pasti tidak bisa menerima email. Gangguan DNS tidak memblokir pengguna.
async function domainHidup(email) {
  try { return (await resolveMx(email.split('@')[1])).some((m) => m.exchange) } catch (e) {
    return !['ENOTFOUND', 'ENODATA'].includes(e.code)
  }
}

async function emailSend(req, res, me) {
  if (!me) return fail(res, 401, 'Masuk dulu.')
  if (!mailReady()) return fail(res, 503, 'Email belum diaktifkan di server.')
  const body = await readBody(req)
  const email = String(body.email || '').trim().toLowerCase()
  if (email.length > 100 || !EMAIL_RE.test(email)) return fail(res, 400, 'Email tidak valid.')
  if (SALAH_KETIK.test(email) || !(await domainHidup(email))) return fail(res, 400, 'Alamat email sepertinya salah ketik. Cek bagian setelah @, misalnya gmail.com.')
  const owner = await db.get('em:' + email)
  if (owner && owner !== me.name) return fail(res, 409, 'Email ini sudah dipakai akun lain.')
  const code = newDigits()
  await db.set('eml:' + me.name, JSON.stringify({ email, code }), { ex: 600 })
  await db.del('emla:' + me.name)
  try { await mailCode(email, code, 'verifikasi email') } catch (e) {
    console.error('email verifikasi gagal', e.message)
    return e.limit ? fail(res, 429, 'Terlalu banyak kode ke email ini. Coba lagi 1 jam lagi.') : fail(res, 502, 'Email gagal dikirim. Coba lagi.')
  }
  res.status(200).json({ ok: true })
}

async function emailVerify(req, res, me) {
  if (!me) return fail(res, 401, 'Masuk dulu.')
  const body = await readBody(req)
  const raw = await db.get('eml:' + me.name)
  if (!raw) return fail(res, 400, 'Kode sudah kedaluwarsa. Minta kode baru.')
  if ((await db.incr('emla:' + me.name, 600)) > 5) { await db.del('eml:' + me.name); return fail(res, 429, 'Terlalu banyak tebakan. Minta kode baru.') }
  const { email, code } = JSON.parse(raw)
  if (!sameCode(body.code, code)) return fail(res, 400, 'Kode salah.')
  const owner = await db.get('em:' + email)
  if (owner && owner !== me.name) return fail(res, 409, 'Email ini sudah dipakai akun lain.')
  if (me.email && me.email !== email) {
    await db.del('em:' + me.email)
    // Alamat lama dikabari, supaya pemilik akun tahu kalau emailnya diganti orang lain
    await sendMail(me.email, 'Email akun Roblox Checker diganti', { title: 'Email akunmu diganti', intro: `Email akun ${me.name} baru saja diganti.`, note: 'Kalau bukan kamu, segera hubungi owner lewat halaman Bantuan.' }).catch((e) => console.error('kabar ganti email gagal', e.message))
  }
  me.email = email
  await saveUser(me)
  await db.set('em:' + email, me.name)
  await db.del('eml:' + me.name)
  await db.del('rstl:' + me.name)
  res.status(200).json({ email })
}

const sha = (v) => createHash('sha256').update(v).digest('hex')

async function mailReset(to, url) {
  if ((await db.incr('emto:' + to, 3600)) > 5) throw new Error('batas email per jam')
  await sendMail(to, 'Reset password Roblox Checker', { title: 'Reset password', intro: 'Klik tombol di bawah untuk membuat password baru.', button: { label: 'Buat password baru', url }, note: 'Berlaku 15 menit dan hanya bisa dipakai sekali. Abaikan email ini jika bukan kamu yang meminta.' })
}

// Link dari email: "<username>.<token>"
async function resetLink(req, res) {
  const body = await readBody(req)
  const [name, token] = String(body.link || '').split('.')
  const pw = String(body.password || '')
  if (pw.length < 6 || pw.length > 72) return fail(res, 400, 'Password baru minimal 6 karakter (maksimal 72).')
  const bad = () => fail(res, 400, 'Link sudah kedaluwarsa atau sudah dipakai. Minta link baru.')
  const raw = USER_RE.test(name || '') && token ? await db.get('rstl:' + name) : null
  if (!raw) return bad()
  const r = JSON.parse(raw)
  const u = await loadUser(name)
  if (!u || r.hash !== sha(token) || r.sv !== (u.sv || 0)) return bad()
  await db.del('rstl:' + name)
  await db.del('fail:' + name)
  await setPassword(res, u, pw)
  res.status(200).json({ ok: true })
}

// Reset password: link sekali pakai dikirim ke email atau DM Discord
async function forgot(req, res) {
  const body = await readBody(req)
  const method = body.method === 'discord' ? 'discord' : 'email'
  let name = String(body.username || '').trim().toLowerCase()
  // Tab email juga menerima alamat email terdaftar: cari username pemiliknya
  if (method === 'email' && name.includes('@')) name = (await db.get('em:' + name)) || ''
  if (method === 'email' && !mailReady()) return fail(res, 503, 'Reset lewat email belum diaktifkan di server.')
  if (method === 'discord' && !botReady()) return fail(res, 503, 'Reset lewat Discord belum diaktifkan di server.')
  const u = await loadUser(name)
  if (u && (await db.incr('rstn:' + name, 3600)) > 10) return fail(res, 429, 'Terlalu banyak permintaan reset untuk akun ini. Coba lagi dalam 1 jam.')

  // Jawaban selalu sama, supaya tidak bisa dipakai menebak akun mana yang ada
  if (method === 'email' ? u?.email : u?.discord?.id) {
    const token = randomBytes(32).toString('base64url')
    await db.set('rstl:' + name, JSON.stringify({ hash: sha(token), sv: u.sv || 0 }), { ex: 900 })
    const url = `${process.env.SITE_URL || `https://${req.headers.host}`}/reset#${name}.${token}`
    const send = method === 'email' ? mailReset(u.email, url)
      : sendDm(u.discord.id, { content: `Reset password Roblox Checker untuk **${name}**:\n<${url}>\nBerlaku 15 menit, sekali pakai. Abaikan pesan ini jika bukan kamu yang meminta.` })
    await send.catch((e) => console.error('kirim link reset gagal', e.message))
  } else await sleep(1000)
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
  const oldId = me.discord?.id
  me.discord = { id: p.id, at: Date.now() }
  await saveUser(me)
  if (oldId && oldId !== p.id) await dropDiscordIndex(oldId, me.name)
  await db.set('dc:' + p.id, me.name)
  await db.set('dcreg:' + p.id, me.name)
  await db.del('dvy:' + me.name)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

async function discordUnlink(res, me) {
  // Akun tanpa password hanya bisa masuk lewat Discord, jadi memutusnya akan mengunci akun
  if (me.noPass) return fail(res, 400, 'Buat password dulu sebelum memutus Discord.')
  if (me.discord?.id) await dropDiscordIndex(me.discord.id, me.name)
  me.discord = null
  if (me.notify) me.notify.dm = false
  await saveUser(me)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

// Indeks ID Discord -> username; hanya dihapus bila masih menunjuk ke akun ini
async function dropDiscordIndex(id, name) {
  await db.set('dcreg:' + id, name) // Discord yang diputus tetap tidak bisa dipakai membuat akun baru
  if ((await db.get('dc:' + id)) === name) await db.del('dc:' + id)
}

// Profil /akun untuk command /akun di bot. Hanya bot (x-bot-secret) yang boleh memanggil, dan bot
// selalu mengirim ID Discord milik orang yang menjalankan command, jadi orang hanya melihat akunnya sendiri.
async function botProfile(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const id = String(req.query.discord || '')
  if (!DISCORD_ID_RE.test(id)) return fail(res, 400, 'ID Discord tidak valid.')
  const name = await db.get('dc:' + id)
  const u = name ? await loadUser(name) : null
  if (!u || u.banned || u.discord?.id !== id) return res.status(200).json({ linked: false })

  // Syarat catatan stalk sama dengan di website: Roblox terverifikasi + Premium
  let stalks = null
  if (u.roblox?.verified === true && isPremium(u)) {
    const { count, items } = await readStalks(u)
    const since = Date.now() - 7 * 86400e3
    stalks = { count, week: items.filter((x) => x.t >= since).length, latest: items.slice(0, 5) }
  }
  const { code, notify, ...user } = publicUser(u) // kode bayar tidak perlu dikirim ke bot
  res.status(200).json({ linked: true, user: { ...user, notify: notify.on }, stalks })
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

  if (body.test === true && !on) return fail(res, 400, 'Centang "Aktifkan notifikasi" dulu, baru kirim tes.')
  // Pastikan cek akun Roblox ini bisa menemukan pemiliknya (tidak menimpa klaim yang sudah ada)
  if (on) {
    await db.set('rb:' + me.roblox.id, me.name, { nx: true })
    if ((await db.get('rb:' + me.roblox.id)) !== me.name) return fail(res, 409, 'Akun Roblox ini tercatat di akun website lain. Hubungi owner.')
  }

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

// ---------- Bot /cek dan pantau akun ----------
// Foto kepala avatar untuk tombol akun, disimpan 6 jam supaya tidak sering memanggil Roblox
async function headshot(id) {
  const key = 'ava:' + id
  const saved = await db.get(key).catch(() => null)
  if (saved) return saved
  const url = await roblox(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=150x150&format=Png`).then((d) => d.data?.[0]?.imageUrl || null, () => null)
  if (url) await db.set(key, url, { ex: 6 * 3600 }).catch(() => {})
  return url
}

const roblox = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(4000) })
  if (!r.ok) throw new Error('Roblox HTTP ' + r.status)
  return r.json()
}

async function botCek(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const discord = String(req.query.discord || ''), query = String(req.query.u || '').trim()
  if (!DISCORD_ID_RE.test(discord) || !/^[A-Za-z0-9_]{3,20}$/.test(query)) return fail(res, 400, 'Username Roblox tidak valid.')
  const name = await db.get('dc:' + discord)
  const me = name ? await loadUser(name) : null
  if (!me || me.discord?.id !== discord) return fail(res, 403, 'Discord kamu belum tertaut. Tautkan dulu di halaman /akun website.')
  if (me.banned) return fail(res, 403, 'Akun websitemu diblokir.')
  // Kuota tanpa verifikasi dihitung per IP, sedangkan semua pengguna bot memakai IP yang sama
  if (!isPremium(me) && me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu di website untuk memakai /cek.')
  const found = await findRobloxUser(query)
  if (!found) return fail(res, 404, 'Akun Roblox tidak ditemukan.')
  const slot = await reserve(me, found.id, req)
  if (!slot) return fail(res, 402, 'Kuota cek gratis bulan ini sudah habis.')
  try {
    const count = (kind) => roblox(`https://friends.roblox.com/v1/users/${found.id}/${kind}/count`).then((d) => d.count, () => null)
    // Sama dengan website: presence memakai token CSRF, bio dari Open Cloud
    const presence = fetchPresence(found.id).then((d) => {
      const p = d?.userPresences?.[0]
      // Status disembunyikan dibaca Offline; tetap online bila lastOnline baru saja
      if (p?.userPresenceType === 0 && Date.now() - Date.parse(p.lastOnline) < 2 * 60 * 1000) return 1
      return p?.userPresenceType ?? null
    }, (e) => { console.error('presence gagal', e.status ?? e.message); return null })
    const [info, friends, followers, followings, online, head, cloud] = await Promise.all([
      roblox(`https://users.roblox.com/v1/users/${found.id}`), count('friends'), count('followers'), count('followings'), presence,
      roblox(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${found.id}&size=150x150&format=Png`).then((d) => d.data?.[0]?.imageUrl, () => null),
      fetchCloudUser(found.id),
    ])
    await slot.commit()
    // Jejaknya sama dengan cek lewat website
    const hidden = await isHidden(found.id, me)
    if (!(await isHidden(found.id))) await addRecent({ name: info.name, displayName: info.displayName, head }).catch((e) => console.error('recent gagal', e.message))
    await trackSeen({ name: info.name, displayName: info.displayName, head, by: me.name }).catch((e) => console.error('riwayat cek gagal', e.message))
    await trackCheck(info.name).catch((e) => console.error('hitung cek gagal', e.message))
    await logLookup(req, info.name, info.id, 'Bot Discord').catch((e) => console.error('catat stalk gagal', e.message))
    await db.push('hist:' + me.name, JSON.stringify({ name: info.name, t: Date.now() }), 30, 90 * 86400).catch(() => {})
    res.status(200).json({ id: info.id, name: info.name, displayName: info.displayName, created: info.created, banned: info.isBanned, verified: info.hasVerifiedBadge, bio: hidden ? 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.' : (typeof cloud?.about === 'string' && cloud.about) || info.description || '', friends, followers, followings, presence: hidden ? 0 : online, head, quota: await readQuota(me, req) })
  } catch (e) {
    await slot.refund().catch(() => {})
    console.error('bot cek gagal', e.message)
    fail(res, 502, 'Gagal mengambil data Roblox. Coba lagi.')
  }
}

// Daftar teman hanya untuk akun yang baru saja dicek (aturan sama dengan website)
async function botFriends(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  const discord = String(req.query.discord || ''), id = Number(req.query.id)
  const name = DISCORD_ID_RE.test(discord) && (await db.get('dc:' + discord))
  const me = name ? await loadUser(name) : null
  if (!me || me.banned || me.discord?.id !== discord) return fail(res, 403, 'Akun website belum tertaut atau diblokir.')
  if (!Number.isSafeInteger(id) || id < 1 || !(await hasOpened(me, id))) return fail(res, 403, 'Cek dulu akunnya dengan /cek.')
  if (await isHidden(id, me)) return fail(res, 403, 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.')
  try {
    // Sumber data sama dengan website (api/list.js): Open Cloud dulu, cadangan endpoint publik.
    // Semua teman dikirim sekaligus; pembagian halaman dilakukan bot.
    const pick = (u) => ({ id: u.id, name: u.name, displayName: u.displayName })
    let friends = []
    if (cloudReady()) friends = (await cloudFriends(id)).map(pick)
    else {
      // ID -1 (akun tersembunyi) dibuang karena membuat permintaan nama ditolak
      const ids = ((await roblox(`https://friends.roblox.com/v1/users/${id}/friends`)).data || []).map((f) => f.id).filter((x) => x > 0)
      // Endpoint teman sering tidak menyertakan nama, jadi nama diambil terpisah, 100 per permintaan
      for (let i = 0; i < ids.length; i += 100) {
        const r = await fetch('https://users.roblox.com/v1/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: ids.slice(i, i + 100), excludeBannedUsers: false }), signal: AbortSignal.timeout(4000) })
        if (!r.ok) throw new Error('Roblox HTTP ' + r.status)
        friends.push(...(await r.json()).data.map(pick))
      }
    }
    const locked = !isPremium(me) && !isOwner(me)
    res.status(200).json({ total: friends.length, locked, friends: locked ? friends.slice(0, 6) : friends })
  } catch (e) {
    console.error('bot teman gagal', e.status ?? e.message)
    fail(res, 502, e.friendly || 'Daftar teman tidak bisa dimuat (mungkin disembunyikan).')
  }
}

async function setHide(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  const on = (await readBody(req)).on === true
  if (on && !isPremium(me)) return fail(res, 402, 'Fitur ini khusus Premium.')
  if (on && me.roblox?.verified !== true) return fail(res, 403, 'Verifikasi akun Roblox dulu.')
  me.hide = on
  await saveUser(me)
  if (on) {
    await db.set('hide:' + me.roblox.id, me.name)
    await removeRecent(me.roblox.name).catch((e) => console.error('hapus recent gagal', e.message))
  } else if (me.roblox) await db.del('hide:' + me.roblox.id)
  res.status(200).json({ ok: true, user: publicUser(me) })
}

async function watch(req, res, me) {
  if (req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!me) return fail(res, 401, 'Masuk dulu.')
  const body = await readBody(req)
  if (body.history !== undefined) {
    const id = Number(body.history)
    if (!isPremium(me) || !(me.watch || []).some((w) => w.id === id)) return fail(res, 403, 'Riwayat tidak tersedia.')
    return res.status(200).json({ items: await readLog(me.name, id) })
  }
  if (body.mode !== undefined) {
    if (!isPremium(me)) return fail(res, 403, 'Pantau akun khusus Premium.')
    me.watchMode = body.mode === 'daily' ? 'daily' : 'instant'
    await saveUser(me)
    return res.status(200).json({ watch: me.watch || [], mode: me.watchMode })
  }
  return editWatch(res, me, body)
}

// Dipakai website dan /pantau di bot
async function editWatch(res, me, body) {
  let list = me.watch || []
  if (body.remove) list = list.filter((w) => w.id !== Number(body.remove))
  else {
    if (!isPremium(me)) return fail(res, 403, 'Pantau akun khusus Premium.')
    if (!me.discord?.id) return fail(res, 400, 'Tautkan Discord dulu di tab Pengaturan supaya bisa dikirimi DM.')
    if (list.length >= 5) return fail(res, 400, 'Maksimal 5 akun dipantau.')
    const name = String(body.name || '').trim()
    const found = /^[A-Za-z0-9_]{3,20}$/.test(name) && (await findRobloxUser(name))
    if (!found) return fail(res, 404, 'Akun Roblox tidak ditemukan.')
    if (list.some((w) => w.id === found.id)) return fail(res, 409, 'Sudah dipantau.')
    const info = await roblox(`https://users.roblox.com/v1/users/${found.id}`)
    list = [...list, { id: info.id, name: info.name, banned: info.isBanned }]
  }
  me.watch = list
  await saveUser(me)
  if (list.length) await db.set('watch:' + me.name, '1')
  else await db.del('watch:' + me.name)
  res.status(200).json({ watch: list })
}

// Dipanggil bot berkala. Tiap panggilan memeriksa 4 pengguna bergiliran.
async function botWatch(req, res) {
  if (!isBot(req)) return fail(res, 403, 'Permintaan ditolak.')
  await dailyBackup().catch((e) => { console.error('backup gagal', e.message); return alertError('backup', e.message) })
  await sweep().catch((e) => console.error('cek pembayaran gagal', e.message))
  await remindExpiring(process.env.SITE_URL || `https://${req.headers.host}`).catch((e) => console.error('pengingat Premium gagal', e.message))
  const keys = (await db.keys('watch:')).sort()
  const at = (Number(await db.get('watchcursor')) || 0) % (keys.length || 1)
  const batch = keys.slice(at, at + 4)
  await db.set('watchcursor', String(at + 4 >= keys.length ? 0 : at + 4))
  let sent = 0
  const users = (await Promise.all(batch.map(async (key) => {
    const me = await loadUser(key.slice('watch:'.length))
    if (!me?.watch?.length) { await db.del(key); return null }
    return me.banned || !isPremium(me) || !me.discord?.id ? null : me
  }))).filter(Boolean)
  const src = await watchSources([...new Set(users.flatMap((u) => u.watch.map((w) => w.id)))])
  await Promise.allSettled(users.map(async (me) => {
    const changes = new Map()
    const send = (content) => sendDm(me.discord.id, { content })
    await Promise.allSettled(me.watch.map(async (w) => {
      const now = await snapshot(w.id, src, me)
      const { notes, next } = diff(w, now, me.watchTypes)
      const names = await friendChanges(me.name, w, now.friends, me.watchTypes).catch((e) => { console.error('pantau teman gagal', e.message); return [] })
      // Nama ditaruh tepat di bawah baris jumlah teman
      const at = notes.findIndex((n) => n.startsWith('👥'))
      notes.splice(at < 0 ? notes.length : at + 1, 0, ...names)
      if (notes.length) {
        await record(me, w.id, next.name, notes, send)
        if (me.watchMode !== 'daily') sent++
      }
      if (JSON.stringify(next) !== JSON.stringify(w)) changes.set(w.id, next)
    }))
    if (await flushDigest(me, send).catch((e) => { console.error('ringkasan gagal', e.message); return false })) sent++
    if (!changes.size) return
    const fresh = await loadUser(me.name) // muat ulang supaya perubahan lain tidak tertimpa
    fresh.watch = (fresh.watch || []).map((w) => changes.get(w.id) || w)
    await saveUser(fresh)
  }))
  res.status(200).json({ ok: true, checked: batch.length, sent })
}
