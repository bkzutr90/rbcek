import { alertError } from './_alert.js'
import { addRecent } from './_recent.js'
import { guard } from './_guard.js'
import { trackCheck, trackSeen } from './_stats.js'
import { getUser, isPremium, isOwner } from './_auth.js'
import { isHidden } from './_hide.js'
import { logLookup } from './_stalk.js'
import { db, dbReady } from './_db.js'
import { reserve, readQuota, isVerified, FREE_LIMIT } from './_quota.js'

async function get(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw Object.assign(new Error(url), { status: r.status })
  return r.json()
}
const optional = (url) => get(url).catch(() => null)

// Riwayat username: batas Roblox untuk endpoint ini sangat ketat (429), apalagi dari IP Vercel yang
// dipakai ramai-ramai. Karena itu: pakai cache, jangan coba ulang beruntun, dan jeda setelah kena 429.
async function fetchHistory(id) {
  // Tanpa ?limit=: ada laporan parameter itu memicu 429. Bawaannya 10 nama terbaru.
  const url = `https://users.roblox.com/v1/users/${id}/username-history?sortOrder=Desc`
  const key = 'uhist:' + id
  const cached = await db.get(key).then(JSON.parse).catch(() => null)
  const skip = await Promise.all([db.get(key + ':fresh'), db.get('uhist:cooldown')]).catch(() => [])
  if ((cached && skip[0]) || skip[1]) return cached

  const save = async (names) => {
    await db.set(key, JSON.stringify(names), { ex: 30 * 86400 }).catch(() => {})
    await db.set(key + ':fresh', '1', { ex: 86400 }).catch(() => {})
    return names
  }
  const request = async (options) => (await get(url, options)).data.map((h) => h.name)

  try {
    return await save(await request())
  } catch (e) {
    let status = e.status ?? e.name
    // Ditolak atau dibatasi tanpa login: coba SEKALI dengan cookie akun khusus
    if ([401, 403, 429].includes(status) && process.env.ROBLOX_COOKIE) {
      try {
        return await save(await request({ headers: { Cookie: `.ROBLOSECURITY=${process.env.ROBLOX_COOKIE}` } }))
      } catch (e2) {
        status = e2.status ?? e2.name
      }
    }
    if (status === 429) await db.set('uhist:cooldown', '1', { ex: 60 }).catch(() => {})
    console.error('Riwayat username gagal', status, 'id=' + id) // lihat di log Vercel
    return cached
  }
}

// Pengguna yang menyembunyikan status online dibaca "Offline" oleh Roblox. Jika `lastOnline`
// masih sangat baru, anggap pemain tetap online.
const ONLINE_GRACE_MS = 2 * 60 * 1000

// Presence: Roblox membalas 403 + header x-csrf-token pada POST pertama; ulangi dengan token itu.
// Opsional: isi env ROBLOX_COOKIE (nilai .ROBLOSECURITY akun khusus) bila tanpa login tetap ditolak.
let csrfToken = ''
export async function fetchPresence(id) {
  const url = 'https://presence.roblox.com/v1/presence/users'
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.ROBLOX_COOKIE) headers.Cookie = `.ROBLOSECURITY=${process.env.ROBLOX_COOKIE}`
  const body = JSON.stringify({ userIds: [].concat(id).map(Number) })
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: csrfToken ? { ...headers, 'x-csrf-token': csrfToken } : headers,
      body,
      signal: AbortSignal.timeout(7000),
    })
    const fresh = r.headers.get('x-csrf-token')
    if (r.status === 403 && fresh && attempt === 0) { csrfToken = fresh; continue }
    if (!r.ok) {
      // Detail untuk diagnosis di log Vercel (tanpa cookie/token): apakah ada token CSRF, cookie terpasang, isi jawaban
      const body = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)
      const detail = `attempt=${attempt + 1} csrfHeader=${Boolean(fresh)} cookieSet=${Boolean(process.env.ROBLOX_COOKIE)} body=${body}`
      throw Object.assign(new Error(detail), { status: r.status })
    }
    return r.json()
  }
}

// Info game saat sedang bermain: nama + link langsung ke server (kalau Roblox memberi gameId/jobId)
async function resolveGame(pr) {
  const placeId = Number(pr.placeId ?? pr.rootPlaceId) || null
  const rootId = Number(pr.rootPlaceId ?? pr.placeId) || null
  const jobId = typeof pr.gameId === 'string' && /^[\w-]{8,64}$/.test(pr.gameId) ? pr.gameId : null
  const universeId = Number(pr.universeId) || null
  let name = null
  if (universeId) {
    const d = await optional(`https://games.roblox.com/v1/games?universeIds=${universeId}`)
    name = d?.data?.[0]?.name ?? null
  }
  name ||= typeof pr.lastLocation === 'string' && pr.lastLocation ? pr.lastLocation : null
  const url = placeId && jobId
    ? `https://www.roblox.com/games/start?placeId=${placeId}&gameInstanceId=${jobId}`
    : rootId ? `https://www.roblox.com/games/${rootId}` : null
  return { name, url, server: Boolean(placeId && jobId) }
}

// Bio dan locale: users/v1 tidak selalu mengirim `description`, jadi ambil dari Open Cloud
// (`about`, `locale`). Butuh ROBLOX_API_KEY dengan permission user.advanced:read.
// Gagal -> null (bio jatuh ke cadangan users/v1, locale tidak ditampilkan).
export async function fetchCloudUser(id) {
  if (!process.env.ROBLOX_API_KEY) return null
  return get(`https://apis.roblox.com/cloud/v2/users/${id}`, {
    headers: { 'x-api-key': process.env.ROBLOX_API_KEY },
  }).catch((e) => {
    // 404 wajar (akun tidak tersedia di Open Cloud): bio memakai cadangan users/v1
    if (e.status !== 404) console.error('Open Cloud user gagal', e.status ?? e.message, 'id=' + id)
    return null
  })
}

export default async function handler(req, res) {
  if (!(await guard(req, res, { name: 'user', limit: 20 }))) return
  // Bisa dicari lewat ID angka (?id=) atau username (?username=)
  const idParam = String(req.query.id || '').trim()
  const byId = /^\d{1,15}$/.test(idParam)
  const username = String(req.query.username || '').trim()
  if (!byId && !/^\w{3,20}$/.test(username))
    return res.status(400).json({ error: 'Username berisi 3–20 huruf, angka, atau garis bawah.' })

  res.setHeader('Cache-Control', 'no-store')
  if (!dbReady()) return res.status(503).json({ error: 'Database (Redis) belum diatur di server.' })

  let slot = null
  try {
    // Wajib login: dicek di server supaya tidak bisa dilewati dengan memanggil API langsung
    const me = await getUser(req)
    if (!me) return res.status(401).json({ error: 'Masuk dulu untuk mengecek akun.', needLogin: true })

    let id = byId ? Number(idParam) : null
    if (!byId) {
      const found = await get('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
      })
      id = found.data[0]?.id
      if (!id) return res.status(404).json({ error: `Akun “${username}” tidak ditemukan.` })
    }

    // Profil milik sendiri di dashboard /akun (?self=1) tidak memotong kuota
    const autoProfile = req.query.self === '1' && me.roblox && Number(me.roblox.id) === id
    if (!autoProfile) {
      slot = await reserve(me, id, req)
      if (!slot) return res.status(isVerified(me) ? 402 : 403).json(isVerified(me)
        ? { error: `Kuota gratis ${FREE_LIMIT}x bulan ini sudah habis.`, quotaOut: true }
        : { error: 'Cek tanpa verifikasi sudah habis. Verifikasi akun Roblox untuk lanjut.', needVerify: true })
    }

    const thumb = (type, size) =>
      optional(`https://thumbnails.roblox.com/v1/users/${type}?userIds=${id}&size=${size}&format=Png`)
    const count = (type) => optional(`https://friends.roblox.com/v1/users/${id}/${type}/count`)

    let presenceError = null // kode HTTP dari Roblox (mis. 401) atau 'timeout', untuk diagnosis
    const [user, cloud, avatar, head, friends, followers, following, groups, history, presence, official, primary, body] = await Promise.all([
      get(`https://users.roblox.com/v1/users/${id}`),
      fetchCloudUser(id),
      thumb('avatar', '420x420'),
      thumb('avatar-headshot', '150x150'),
      count('friends'),
      count('followers'),
      count('followings'),
      optional(`https://groups.roblox.com/v2/users/${id}/groups/roles`),
      fetchHistory(id),
      fetchPresence(id).catch((e) => {
        presenceError = e.status ?? (e.name === 'TimeoutError' ? 'timeout' : 'error')
        console.error('Presence gagal', presenceError, e.message)
        return null
      }),
      optional(`https://accountinformation.roblox.com/v1/users/${id}/roblox-badges`),
      optional(`https://groups.roblox.com/v1/users/${id}/groups/primary/role`),
      optional(`https://avatar.roblox.com/v1/users/${id}/avatar`),
    ])

    const pr = presence?.userPresences?.[0] ?? null
    let presenceType = pr?.userPresenceType ?? null
    // Status disembunyikan -> Roblox kirim 0 (Offline); tetap online bila lastOnline baru saja
    const seen = pr?.lastOnline ? Date.parse(pr.lastOnline) : NaN
    if (presenceType === 0 && Date.now() - seen < ONLINE_GRACE_MS) presenceType = 1
    const game = presenceType === 2 && pr ? await resolveGame(pr) : null

    // 3 badge game, hanya untuk dashboard akun
    let badges
    if (req.query.self === '1') {
      const list = (await optional(`https://badges.roblox.com/v1/users/${id}/badges?limit=10&sortOrder=Desc`))?.data?.slice(0, 3) ?? []
      const icons = list.length ? await optional(`https://thumbnails.roblox.com/v1/badges/icons?badgeIds=${list.map((b) => b.id)}&size=150x150&format=Png`) : null
      badges = list.map((b) => ({ name: b.name, icon: icons?.data.find((i) => i.targetId === b.id)?.imageUrl ?? null }))
    }

    const head0 = head?.data[0]?.imageUrl ?? null
    const hidden = await isHidden(id, me)
    const unlisted = await isHidden(id) // daftar publik: disembunyikan siapa pun yang mengecek
    // Kartu profil otomatis di /akun bukan pencarian: jangan masuk riwayat atau daftar mana pun
    if (!autoProfile && !unlisted) await addRecent({ name: user.name, displayName: user.displayName, head: head0 }).catch((e) => console.error('recent gagal', e.message))

    if (!autoProfile) await trackSeen({ name: user.name, displayName: user.displayName, head: head0, by: me.name }).catch((e) => console.error('riwayat cek gagal', e.message))
    if (!autoProfile) await trackCheck(user.name).catch((e) => console.error('hitung cek gagal', e.message))

    // Catat pencarian untuk fitur Premium di /akun. Dilewati hanya untuk kartu profil otomatis di /akun
    // (?self=1 pada akun yang tertaut). Mengecek akun sendiri lewat halaman pengecek tetap terhitung.
    if (!autoProfile)
      await logLookup(req, user.name, id).catch((e) => console.error('catat stalk gagal', e.message))

    // Gratis: hanya jumlah username lama + 1 nama disamarkan. Profil sendiri di /akun tetap penuh
    const lockHistory = !autoProfile && !isPremium(me) && !isOwner(me) && history?.length > 0
    const mask = (n) => n.slice(0, 2) + '*'.repeat(Math.max(n.length - 3, 1)) + n.slice(-1)

    const result = {
      id,
      badges,
      name: user.name,
      displayName: user.displayName,
      ...(hidden && { hidden: true }),
      description: hidden ? '' : (typeof cloud?.about === 'string' && cloud.about) || user.description || '',
      locale: typeof cloud?.locale === 'string' ? cloud.locale : null,
      created: user.created,
      banned: user.isBanned,
      verified: user.hasVerifiedBadge,
      avatar: avatar?.data[0]?.imageUrl ?? null,
      head: head?.data[0]?.imageUrl ?? null,
      friends: friends?.count ?? null,
      followers: followers?.count ?? null,
      following: following?.count ?? null,
      groups: groups?.data.map((g) => ({ id: g.group.id, name: g.group.name, role: g.role.name, rank: g.role.rank, members: g.group.memberCount })) ?? null,
      presence: hidden ? 0 : presenceType,
      ...(presenceType == null && { presenceError }),
      game: hidden ? null : game,
      official: official?.map((b) => b.name) ?? [],
      primary: primary?.group?.name ?? null,
      avatarType: body?.playerAvatarType ?? null,
      history: hidden ? [] : lockHistory ? [mask(history[0])] : history,
      ...(!hidden && lockHistory && { historyTotal: history.length }),
    }

    // Hasil sudah lengkap disusun: baru kuota resmi terpakai
    await slot?.commit()
    // Riwayat pribadi pemilik akun (maks. 30)
    if (me && !autoProfile) await db.push('hist:' + me.name, JSON.stringify({ name: result.name, t: Date.now() }), 30, 90 * 86400).catch(() => {})
    slot = null
    const quota = await readQuota(me, req).catch(() => null)
    res.status(200).json({ ...result, quota })
  } catch (e) {
    await slot?.refund().catch(() => {}) // gagal mengambil data: kuota dikembalikan
    if (![400, 404, 429].includes(e.status)) await alertError('cek akun', e.message)
    if (byId && (e.status === 404 || e.status === 400))
      return res.status(404).json({ error: `Akun dengan ID ${idParam} tidak ditemukan.` })
    console.error('user gagal', e.status ?? e.message)
    const busy = e.status === 429
    res.status(busy ? 429 : 502).json({
      error: busy ? 'Roblox membatasi permintaan. Coba lagi sebentar.' : 'Roblox tidak merespons. Coba lagi.',
    })
  }
}
