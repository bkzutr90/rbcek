import { sendWebhook } from './_discord.js'
// Kelola pengguna terdaftar (halaman /admin/user_info). Semua permintaan wajib header x-owner-key.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { guard } from './_guard.js'
import { db, dbReady } from './_db.js'
import { USER_RE, readBody, saveUser, hashPassword, grantPremium, logPayment, removeUser, addAppeal, appealMsgs, isOwner, isPremium, isPermanent } from './_auth.js'

import { transactions } from './_transaksi.js'
import { settleAll, takoReady } from './_tako.js'
import { allTesti, saveTesti, getTesti } from './_testi.js'
import { alertError } from './_alert.js'
import { runBackup, backupReady } from './_backup.js'
import { STATUSES, CATEGORIES, getTicket, saveTicket, allTickets, tellUser } from './_tiket.js'

const INFO_ROLE_ID = '1438412601855049849'
const INFO_MAX = 1900 // batas Discord 2000, sisanya untuk mention role

const IMAGE_MAX = 3 * 1024 * 1024 // base64-nya masih muat di batas request Vercel (4,5 MB)

const fail = (res, code, error) => res.status(code).json({ error })
const parse = (v) => { try { return JSON.parse(v) } catch { return null } }
const list = async (key) => (await db.range(key, 50)).map(parse).filter(Boolean)

function keyOk(sent) {
  const a = Buffer.from(String(sent || '')), b = Buffer.from(process.env.OWNER_KEY)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Hanya kolom yang aman: hash password, kode bayar rahasia sesi, dan URL webhook tidak pernah dikirim
const view = (u) => ({
  name: u.name,
  created: u.created || 0,
  owner: isOwner(u),
  banned: Boolean(u.banned),
  altOf: u.banned ? u.altOf || '' : '',
  banReason: u.banned ? u.banReason || '' : '',
  appeal: u.banned && u.appeal ? { ...u.appeal, msgs: appealMsgs(u) } : null,
  premium: isPremium(u),
  permanent: isOwner(u) || isPermanent(u),
  premiumUntil: u.premiumUntil || 0,
  trial: u.trial || 0,
  roblox: u.roblox ? { name: u.roblox.name, id: u.roblox.id, verified: u.roblox.verified === true } : null,
  discord: u.discord?.id || null,
  notify: Boolean(u.notify?.on),
  code: 'RBC-' + u.code,
})

const usedCount = async (code) => Number(await db.get('vcount:' + code)) || ((await db.get('vused:' + code)) ? 1 : 0)

async function vouchers() {
  const rows = (await db.mget(await db.keys('voucher:'))).map(parse).filter(Boolean)
  return Promise.all(rows.map(async (v) => ({ ...v, max: v.max || 1, used: await usedCount(v.code) })))
}

// Sekali jalan: masukkan pemakaian kode redeem lama (dari riwayat pembayaran tiap akun) ke log admin
async function backfillRedeem(users) {
  if (!(await db.set('redeemlog:backfill', '1', { nx: true }))) return
  try {
    const log = await list('adminlog')
    const old = []
    for (let i = 0; i < users.length; i += 20) {
      await Promise.all(users.slice(i, i + 20).map(async (u) => {
        for (const p of await list('pays:' + u.name)) {
          const logged = log.some((x) => x.action === 'redeem' && x.target === u.name && Math.abs(x.t - p.t) < 60e3)
          if (p.via === 'voucher' && !logged) old.push({ t: p.t, action: 'redeem', target: u.name, note: `+${p.days} hari` })
        }
      }))
    }
    if (!old.length) return
    const merged = [...log, ...old].sort((a, b) => b.t - a.t).slice(0, 50)
    await db.del('adminlog')
    for (const x of merged.reverse()) await db.push('adminlog', JSON.stringify(x), 50, 365 * 86400)
  } catch (e) {
    await db.del('redeemlog:backfill') // coba lagi saat admin dibuka berikutnya
    console.error('backfill redeem gagal', e.message)
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'POST') return fail(res, 405, 'Metode tidak diizinkan.')
  if (!(await guard(req, res, { name: 'users', limit: 60, token: false }))) return
  if (!process.env.OWNER_KEY) return fail(res, 503, 'OWNER_KEY belum diatur di environment.')
  if (!keyOk(req.headers['x-owner-key'])) {
    await new Promise((r) => setTimeout(r, 800))
    return fail(res, 401, 'Kunci owner salah.')
  }
  if (!dbReady()) return fail(res, 503, 'Database (Redis) belum diatur di server.')

  try {
    if (req.method === 'POST') return await act(req, res)

    if (req.query.tx) return res.status(200).json({ items: await transactions() })

    const one = String(req.query.user || '')
    if (one) {
      const u = USER_RE.test(one) ? parse(await db.get('u:' + one)) : null
      if (!u) return fail(res, 404, 'Akun tidak ditemukan.')
      const checks = u.roblox ? Number(await db.get('stalkn:' + u.roblox.name.toLowerCase())) || 0 : 0
      return res.status(200).json({ user: view(u), payments: await list('pays:' + u.name), checks })
    }
    const rows = await db.mget(await db.keys('u:'))
    const all = rows.map(parse).filter(Boolean)
    await backfillRedeem(all)
    res.status(200).json({ users: all.map(view), log: await list('adminlog'), vouchers: await vouchers(), testimonials: await allTesti(), announce: JSON.parse((await db.get('announce')) || 'null'), tickets: (await allTickets()).map((t) => ({ ...t, category: CATEGORIES[t.category] || t.category })) })
  } catch (e) {
    console.error('users gagal', e.message)
    await alertError('admin', e.message)
    fail(res, 500, 'Terjadi kesalahan di server. Coba lagi.')
  }
}

async function act(req, res) {
  const body = await readBody(req, 4.4e6) // cukup untuk gambar info (hanya owner yang sampai di sini)
  if (String(body.action).startsWith('ticket-')) {
    const t = await getTicket(String(body.id || ''))
    if (!t) return fail(res, 404, 'Tiket tidak ditemukan.')
    if (body.action === 'ticket-delete') await db.del('ticket:' + t.id)
    else if (body.action === 'ticket-status' && STATUSES.includes(body.status)) {
      t.status = body.status
      await saveTicket(t)
    } else if (body.action === 'ticket-reply' && String(body.text || '').trim()) {
      t.msgs.push({ from: 'owner', text: String(body.text).trim().slice(0, 1000), t: Date.now() })
      if (t.status === 'Pending') t.status = 'Processing'
      await saveTicket(t)
      await tellUser(req, t)
    } else return fail(res, 400, 'Aksi tiket tidak valid.')
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'voucher-edit' || body.action === 'voucher-delete') {
    const code = String(body.code || '')
    const v = /^[A-Z0-9-]{6,20}$/.test(code) && parse(await db.get('voucher:' + code))
    if (!v) return fail(res, 404, 'Kode tidak ditemukan.')
    let note = ''
    if (body.action === 'voucher-delete') await db.del('voucher:' + code)
    else {
      const days = Math.floor(Number(body.days)), valid = Math.floor(Number(body.valid))
      if (!(days >= 1 && days <= 365 && valid >= 1 && valid <= 365)) return fail(res, 400, 'Hari Premium dan masa berlaku harus 1–365.')
      const max = Math.floor(Number(body.max)), used = await usedCount(code)
      if (!(max >= Math.max(1, used) && max <= 10000)) return fail(res, 400, `Kuota harus ${Math.max(1, used)}–10000.`)
      await db.set('voucher:' + code, JSON.stringify({ code, days, max, exp: Date.now() + valid * 86400e3 }), { ex: valid * 86400 })
      note = `${days} hari, kuota ${max}, berlaku ${valid} hari`
    }
    await db.push('adminlog', JSON.stringify({ t: Date.now(), action: body.action, target: code, note }), 50, 365 * 86400).catch(() => {})
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'tx-check') {
    if (!takoReady()) return fail(res, 503, 'Tako belum diaktifkan di server.')
    const ids = (await db.keys('tkp:')).map((k) => k.slice(4)).sort(() => Math.random() - 0.5).slice(0, 10)
    return res.status(200).json({ checked: ids.length, ...(await settleAll(ids)) })
  }
  if (body.action === 'unmatched-delete') {
    const rows = await list('pay:unmatched')
    const rest = rows.filter((r) => String(r.id) !== String(body.id))
    if (rest.length === rows.length) return fail(res, 404, 'Data donasi tidak ditemukan.')
    await db.del('pay:unmatched')
    for (const r of rest.reverse()) await db.push('pay:unmatched', JSON.stringify(r), 50, 90 * 86400)
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'testi-approve' || body.action === 'testi-delete') {
    const t = await getTesti(String(body.name || ''))
    if (!t) return fail(res, 404, 'Ulasan tidak ditemukan.')
    if (body.action === 'testi-delete') await db.del('testi:' + t.name)
    else {
      // Hadiah 3 hari Premium saat disetujui, sekali saja per akun Roblox (hapus lalu kirim ulang tidak dapat lagi)
      const u = JSON.parse((await db.get('u:' + t.name)) || 'null')
      let bonus = t.bonus === true
      if (u?.roblox?.id && !isPermanent(u) && !isOwner(u)) {
        const flag = 'testibonus:' + u.roblox.id
        if (await db.set(flag, t.name, { nx: true })) {
          try { await grantPremium(u, { days: 3 }) } catch (e) { await db.del(flag); throw e }
          bonus = true
          await db.push('adminlog', JSON.stringify({ t: Date.now(), action: 'testi-bonus', target: t.name, note: '+3 hari Premium' }), 50, 365 * 86400).catch(() => {})
        }
      }
      await saveTesti({ ...t, approved: true, bonus })
    }
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'backup-now') {
    if (!backupReady()) return fail(res, 503, 'Isi BACKUP_WEBHOOK_URL dan BACKUP_KEY dulu.')
    return res.status(200).json({ ok: true, count: await runBackup() })
  }
  // Pengumuman ke channel info: webhook yang sama dengan '🎁 Kode redeem Premium', selalu diakhiri mention role
  if (body.action === 'info-send') {
    const text = String(body.text || '').trim()
    const images = Array.isArray(body.images) ? body.images : []
    if (images.length > 10) return fail(res, 400, 'Maksimal 10 gambar.')
    const files = []
    for (const [i, image] of images.entries()) {
      const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(String(image))
      if (!m) return fail(res, 400, 'Gambar harus PNG, JPG, GIF, atau WEBP.')
      files.push({ data: Buffer.from(m[2], 'base64'), type: 'image/' + m[1], name: `info-${i + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}` })
    }
    if (files.reduce((n, f) => n + f.data.length, 0) > IMAGE_MAX) return fail(res, 400, 'Total gambar maksimal 3 MB.')
    if ((!text && !files.length) || text.length > INFO_MAX) return fail(res, 400, `Isi teks (maksimal ${INFO_MAX} karakter) atau pilih gambar.`)
    if (!process.env.REDEEM_WEBHOOK_URL) return fail(res, 503, 'REDEEM_WEBHOOK_URL belum diisi di environment.')
    try {
      // Hanya role ini yang boleh ter-ping; @everyone atau mention lain di isi pesan tidak berefek
      await sendWebhook(process.env.REDEEM_WEBHOOK_URL, { content: [text, `<@&${INFO_ROLE_ID}>`].filter(Boolean).join('\n\n'), allowed_mentions: { roles: [INFO_ROLE_ID] } }, files)
    } catch (e) {
      console.error('webhook info gagal', e.status ?? e.message)
      return fail(res, 502, e.status ? `Discord menolak pesan (HTTP ${e.status}).` : 'Gagal mengirim ke Discord. Cek channel dulu sebelum kirim ulang.')
    }
    await db.push('adminlog', JSON.stringify({ t: Date.now(), action: 'info-send', target: 'Discord', note: text.slice(0, 80) || 'gambar' }), 50, 365 * 86400).catch(() => {})
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'announce-save') {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 8)
      .map((i) => ({ title: String(i.title || '').trim().slice(0, 80), text: String(i.text || '').trim().slice(0, 300) })).filter((i) => i.title)
    if (items.length) await db.set('announce', JSON.stringify(items))
    else await db.del('announce') // kosong = kembali ke teks bawaan
    return res.status(200).json({ ok: true })
  }
  if (body.action === 'voucher') {
    const max = Math.floor(Number(body.max))
    if (!(max >= 1 && max <= 10000)) return fail(res, 400, 'Kuota harus 1–10000.')
    const days = Math.floor(Number(body.days)), valid = Math.floor(Number(body.valid))
    if (!(days >= 1 && days <= 365 && valid >= 1 && valid <= 365)) return fail(res, 400, 'Hari Premium dan masa berlaku harus 1–365.')
    const custom = String(body.code || '').trim().toUpperCase()
    if (custom && !/^[A-Z0-9-]{6,20}$/.test(custom)) return fail(res, 400, 'Kode custom 6–20 karakter: huruf, angka, atau tanda hubung.')
    const code = custom || 'VC-' + randomBytes(6).toString('hex').toUpperCase()
    // Nama kode yang pernah dipakai tidak bisa dibuat lagi
    if (await db.get('vused:' + code)) return fail(res, 409, 'Kode ini sudah pernah dipakai. Pilih nama lain.')
    const exp = Date.now() + valid * 86400e3
    // Contoh: Senin, 4 Januari 2027 pukul 19.45 WIB
    const sampai = new Date(exp).toLocaleString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
    if (!(await db.set('voucher:' + code, JSON.stringify({ code, days, max, exp }), { ex: valid * 86400, nx: true }))) return fail(res, 409, 'Kode ini masih ada. Pilih nama lain.')
    await db.push('adminlog', JSON.stringify({ t: Date.now(), action: 'voucher', target: code, note: `${days} hari, kuota ${max}` }), 50, 365 * 86400).catch(() => {})
    // Umumkan ke Discord bila webhook kode redeem diisi
    let announced = false
    if (process.env.REDEEM_WEBHOOK_URL) {
      announced = await sendWebhook(process.env.REDEEM_WEBHOOK_URL, { embeds: [{ title: '🎁 Kode redeem Premium', color: 0xf1c40f, description: `\`${code}\`\nPremium **${days} hari** untuk ${max} orang pertama. Berlaku sampai **${sampai}**.\nTukarkan di https://${req.headers.host}/akun` }] })
        .then(() => true, (e) => { console.error('webhook redeem gagal', e.message); return false })
    }
    return res.status(200).json({ ok: true, code, announced })
  }
  const name = String(body.username || '')
  const u = USER_RE.test(name) ? parse(await db.get('u:' + name)) : null
  if (!u) return fail(res, 404, 'Akun tidak ditemukan.')
  const action = String(body.action || '')
  if (isOwner(u) && action !== 'logout') return fail(res, 400, 'Akun owner tidak bisa diubah dari sini.')
  const logout = () => { u.sv = (u.sv || 0) + 1 }
  const record = () => db.push('adminlog', JSON.stringify({ t: Date.now(), action, target: u.name, note: action === 'ban' ? u.banReason : action === 'days' ? `${body.days} hari` : '' }), 50, 365 * 86400).catch(() => {})
  const done = async (extra = {}) => { await saveUser(u); await record(); res.status(200).json({ ok: true, user: view(u), ...extra }) }

  if (action === 'days' || action === 'permanent' || action === 'revoke') {
    const days = Math.floor(Number(body.days))
    if (action === 'days' && !(days >= 1 && days <= 36500)) return fail(res, 400, 'Jumlah hari harus 1–36500.')
    await grantPremium(u, { days: action === 'days' ? days : 0, permanent: action === 'permanent', revoke: action === 'revoke' })
    await logPayment(u.name, { amount: 0, via: 'owner', ...(action === 'days' ? { days } : action === 'permanent' ? { permanent: true } : { revoked: true }) }).catch(() => {})
    return done()
  }
  if (action === 'password') {
    const password = randomBytes(9).toString('base64url') // ditampilkan sekali ke owner
    u.pass = await hashPassword(password)
    logout()
    await db.del('fail:' + u.name)
    return done({ password })
  }
  if (action === 'logout') { logout(); return done() }
  if (action === 'ban') { u.banned = true; delete u.appeal; u.bannedAt = Date.now(); u.bannedBy = 'Owner'; u.banReason = String(body.reason || '').trim().slice(0, 200); logout(); return done() }
  if (action === 'unban') { u.banned = false; delete u.banReason; delete u.altOf; delete u.appeal; delete u.bannedAt; delete u.bannedBy; return done() }
  if (action === 'appeal-reply') {
    const text = String(body.text || '').trim().slice(0, 1000)
    if (!u.banned || !text) return fail(res, 400, 'Balasan kosong atau akun tidak diblokir.')
    addAppeal(u, 'owner', text)
    u.appeal.rejected = false
    return done()
  }
  if (action === 'appeal-reject') { if (u.appeal) u.appeal.rejected = true; return done() }
  if (action === 'unlink-roblox') {
    if (u.roblox && (await db.get('rb:' + u.roblox.id)) === u.name) await db.del('rb:' + u.roblox.id)
    u.roblox = null
    if (u.notify) u.notify.on = false
    return done()
  }
  if (action === 'unlink-discord') {
    if (u.discord?.id && (await db.get('dc:' + u.discord.id)) === u.name) await db.del('dc:' + u.discord.id)
    // Dilepas oleh owner: Discord ini boleh dipakai lagi
    if (u.discord?.id) await db.del('dcreg:' + u.discord.id)
    u.discord = null
    if (u.notify) u.notify.dm = false
    return done()
  }
  if (action === 'reset-trial') {
    u.trial = 0
    await db.del('trial:' + u.name)
    if (u.roblox) await db.del('trial:rb:' + u.roblox.id)
    return done()
  }
  if (action === 'delete') {
    await removeUser(u)
    await record()
    return res.status(200).json({ ok: true, deleted: true })
  }
  fail(res, 400, 'Aksi tidak dikenal.')
}
