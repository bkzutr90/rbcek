// API developer (khusus Premium): kunci API + IP whitelist.
import { createHash, randomBytes, randomInt, createCipheriv, createDecipheriv } from 'node:crypto'
import { isIP } from 'node:net'
import { db } from './_db.js'
import { sendDm, botReady } from './_discord.js'
import { saveUser, isPremium, readBody, USER_RE } from './_auth.js'
import { isHidden } from './_hide.js'

const MAX_IP = 5, PER_MIN = 30, PER_DAY = 1000
const sha = (s) => createHash('sha256').update(s).digest('hex')
// Samakan bentuk IP (IPv6 bisa ditulis macam-macam)
const normIp = (v) => {
  const ip = String(v || '').trim().replace(/^::ffff:(?=\d+\.)/i, '')
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6 || ip.includes('%')) return ''
  return new URL(`http://[${ip}]`).hostname.slice(1, -1)
}
const SITE = process.env.SITE_URL || 'https://roblox-checker-pi.vercel.app'
// Kunci disimpan terenkripsi (AES-256-GCM, turunan API_SECRET) agar bisa ditampilkan lagi
const encKey = () => createHash('sha256').update('apikey:' + process.env.API_SECRET).digest()
const seal = (text) => {
  if (!process.env.API_SECRET) return null
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', encKey(), iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')
}
const unseal = (box) => {
  const b = Buffer.from(box, 'base64'), d = createDecipheriv('aes-256-gcm', encKey(), b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}
// Di Vercel, x-real-ip diisi oleh Vercel sendiri, bukan oleh pengirim
const clientIp = (req) => normIp(req.headers['x-real-ip'] || (process.env.VERCEL ? String(req.headers['x-forwarded-for'] || '').split(',')[0] : req.socket?.remoteAddress))
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) // WIB

// Kelola kunci dari halaman /akun (sudah login)
export async function manageKey(req, res, me) {
  if (!isPremium(me)) return res.status(402).json({ error: 'API khusus Premium.' })
  const body = await readBody(req)
  let key
  if (body.op === 'create') {
    // Tanpa API_SECRET kunci tidak bisa disimpan untuk ditampilkan nanti
    if (!process.env.API_SECRET) return res.status(503).json({ error: 'API_SECRET belum diatur di server.' })
    if (me.api?.hash) await db.del('ak:' + me.api.hash)
    key = 'rk_' + randomBytes(24).toString('base64url')
    me.api = { hash: sha(key), tail: key.slice(-4), ips: me.api?.ips || [], enc: seal(key), at: Date.now() }
    await db.set('ak:' + me.api.hash, me.name)
    await saveUser(me)
    key = undefined // tidak dikirim: melihatnya wajib verifikasi Discord
  } else if (body.op === 'code' || body.op === 'show') {
    const bad = (code, error) => res.status(code).json({ error })
    if (!me.api?.enc) return bad(400, 'Kunci ini belum bisa ditampilkan. Ganti kunci sekali dulu.')
    if (!me.discord?.id) return bad(400, 'Tautkan Discord dulu di halaman Akun.')
    // Discord yang baru ditautkan tidak boleh membuka kunci lama (mis. sesi dibajak)
    if (me.discord.at > me.api.at) return bad(403, 'Discord ditautkan setelah kunci dibuat. Ganti kunci dulu.')
    const slot = 'akv:' + me.name, tries = 'akva:' + me.name
    if (body.op === 'code') {
      if (!botReady()) return bad(503, 'Bot Discord belum diaktifkan di server.')
      if ((await db.incr('akvn:' + me.name, 3600)) > 6) return bad(429, 'Terlalu banyak permintaan kode. Coba lagi dalam 1 jam.')
      const code = String(randomInt(1e6)).padStart(6, '0')
      try { await sendDm(me.discord.id, { content: `Kode untuk menampilkan kunci API akun **${me.name}**: **${code}**\nBerlaku 10 menit. Jangan berikan ke siapa pun.` }) }
      catch (e) {
        console.error('DM kunci API gagal', e.status ?? e.message)
        return bad(422, 'Bot tidak bisa mengirim DM. Pastikan satu server dengan bot dan DM diizinkan.')
      }
      await db.set(slot, `${me.api.hash}:${code}`, { ex: 600 })
      await db.del(tries)
      return res.status(200).json({ sent: true })
    }
    const saved = await db.get(slot)
    if (!saved) return bad(400, 'Kode kedaluwarsa. Minta kode baru.')
    if ((await db.incr(tries, 600)) > 5) { await db.del(slot); return bad(429, 'Terlalu banyak tebakan. Minta kode baru.') }
    if (String(saved) !== `${me.api.hash}:${String(body.code || '').trim()}`) return bad(400, 'Kode salah.')
    await db.del(slot)
    key = unseal(me.api.enc)
  } else if (body.op === 'revoke') {
    if (me.api?.hash) await db.del('ak:' + me.api.hash)
    delete me.api
    await saveUser(me)
  } else if (body.op === 'ips') {
    if (!me.api) return res.status(400).json({ error: 'Buat kunci API dulu.' })
    const raw = (Array.isArray(body.ips) ? body.ips : []).map((s) => String(s).trim()).filter(Boolean)
    const ips = [...new Set(raw.map(normIp))]
    if (ips.includes('')) return res.status(400).json({ error: 'Ada IP yang tidak valid.' })
    if (ips.length > MAX_IP) return res.status(400).json({ error: `Maksimal ${MAX_IP} IP.` })
    me.api.ips = ips
    await saveUser(me)
  }
  const used = Number(await db.get(`akd:${me.name}:${today()}`)) || 0
  res.status(200).json({ key, canShow: Boolean(me.api?.enc), discord: Boolean(me.discord?.id), tail: me.api?.tail || null, ips: me.api?.ips || [], used, limit: PER_DAY, yourIp: clientIp(req) })
}

const get = (url) => fetch(url, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('Roblox HTTP ' + r.status))))

// GET /api/v1/cek?username=...  Header: Authorization: Bearer rk_...
export default async function v1(req, res) {
  const fail = (code, error) => res.status(code).json({ error })
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') return fail(405, 'Metode tidak diizinkan.')
  try {
    const ip = clientIp(req), minute = Math.floor(Date.now() / 60000)
    if ((await db.incr(`akip:${ip}:${minute}`, 90)) > PER_MIN * 2) return fail(429, 'Terlalu banyak permintaan.')
    const key = /^Bearer (rk_[\w-]{32})$/.exec(req.headers.authorization || '')?.[1]
    const name = key ? await db.get('ak:' + sha(key)) : null
    const raw = name && USER_RE.test(name) ? await db.get('u:' + name) : null
    const me = raw ? JSON.parse(raw) : null
    if (!me || me.api?.hash !== sha(key)) return fail(401, 'Kunci API tidak valid.')
    if (me.banned) return fail(403, 'Akun diblokir.')
    if (!isPremium(me)) return fail(402, 'Premium sudah berakhir.')
    if (!ip || !me.api.ips.includes(ip)) return fail(403, `IP ${ip || 'tidak dikenal'} belum ada di whitelist.`)
    const username = String(req.query.username || '').trim()
    if (!/^\w{3,20}$/.test(username)) return fail(400, 'Parameter username tidak valid.')
    if ((await db.incr(`akm:${me.name}:${minute}`, 90)) > PER_MIN) return fail(429, `Maksimal ${PER_MIN} permintaan per menit.`)
    if ((await db.incr(`akd:${me.name}:${today()}`, 2 * 86400)) > PER_DAY) return fail(429, `Batas ${PER_DAY} permintaan per hari habis.`)

    const r = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }), signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error('Roblox HTTP ' + r.status)
    const id = (await r.json()).data?.[0]?.id
    if (!id) return fail(404, 'Akun Roblox tidak ditemukan.')
    const count = (kind) => get(`https://friends.roblox.com/v1/users/${id}/${kind}/count`).then((d) => d.count, () => null)
    const [info, friends, followers, followings, avatar] = await Promise.all([
      get(`https://users.roblox.com/v1/users/${id}`), count('friends'), count('followers'), count('followings'),
      get(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${id}&size=420x420&format=Png`).then((d) => d.data?.[0]?.imageUrl ?? null, () => null),
    ])
    res.status(200).json({ id, name: info.name, displayName: info.displayName, description: (await isHidden(id, me)) ? '' : info.description, created: info.created, banned: info.isBanned, verified: info.hasVerifiedBadge, friends, followers, followings, avatar, full: `${SITE}/?u=${encodeURIComponent(info.name)}` })
  } catch (e) {
    console.error('api v1 gagal', e.message)
    fail(502, 'Gagal mengambil data. Coba lagi.')
  }
}
