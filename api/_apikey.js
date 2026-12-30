// API developer (khusus Premium): kunci API + IP whitelist.
import { createHash, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { db } from './_db.js'
import { saveUser, isPremium, readBody, USER_RE } from './_auth.js'

const MAX_IP = 5, PER_MIN = 30, PER_DAY = 1000
const sha = (s) => createHash('sha256').update(s).digest('hex')
// Samakan bentuk IP (IPv6 bisa ditulis macam-macam)
const normIp = (v) => {
  const ip = String(v || '').trim().replace(/^::ffff:(?=\d+\.)/i, '')
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6 || ip.includes('%')) return ''
  return new URL(`http://[${ip}]`).hostname.slice(1, -1)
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
    if (me.api?.hash) await db.del('ak:' + me.api.hash)
    key = 'rk_' + randomBytes(24).toString('base64url')
    me.api = { hash: sha(key), tail: key.slice(-4), ips: me.api?.ips || [] }
    await db.set('ak:' + me.api.hash, me.name)
    await saveUser(me)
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
  res.status(200).json({ key, tail: me.api?.tail || null, ips: me.api?.ips || [], used, limit: PER_DAY, yourIp: clientIp(req) })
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
    res.status(200).json({ id, name: info.name, displayName: info.displayName, description: info.description, created: info.created, banned: info.isBanned, verified: info.hasVerifiedBadge, friends, followers, followings, avatar })
  } catch (e) {
    console.error('api v1 gagal', e.message)
    fail(502, 'Gagal mengambil data. Coba lagi.')
  }
}
