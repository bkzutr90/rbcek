import { cloudReady, cloudFriends } from './_cloud.js'
import { guard } from './_guard.js'
import { getUser, isPremium, isOwner } from './_auth.js'
import { hasOpened } from './_quota.js'
import { isHidden } from './_hide.js'

export const config = { maxDuration: 60 }

const FREE_FRIENDS = 6

const R = (sub) => `https://${sub}.roblox.com`
async function get(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw Object.assign(new Error(url), { status: r.status })
  return r.json()
}
async function images(path, key, ids, size) {
  if (!ids.length) return {}
  const d = await get(`${R('thumbnails')}/v1/${path}?${key}=${ids.join(',')}&size=${size}&format=Png`).catch(() => null)
  return Object.fromEntries((d?.data ?? []).map((t) => [t.targetId, t.imageUrl]))
}

async function people(id, type, cursor, full) {
  // Gratis: selalu mulai dari awal supaya cursor tidak bisa dipakai mengintip halaman berikutnya
  const locked = type === 'friends' && !full
  if (locked) cursor = ''
  const size = locked ? FREE_FRIENDS : 50
  if (type === 'friends' && cloudReady()) {
    const all = await cloudFriends(id)
    const start = Number(cursor) || 0
    const page = all.slice(start, start + size)
    const img = await images('users/avatar-headshot', 'userIds', page.map((u) => u.id), '150x150')
    return {
      next: !locked && start + size < all.length ? String(start + size) : null,
      locked, total: all.length,
      items: page.map((u) => ({ title: u.displayName, sub: '@' + u.name, user: u.name, image: img[u.id] })),
    }
  }

  let ids, next, total
  if (type === 'friends') {
    const all = (await get(`${R('friends')}/v1/users/${id}/friends`)).data
    const start = Number(cursor) || 0
    ids = all.slice(start, start + size).map((p) => p.id)
    next = !locked && start + size < all.length ? String(start + size) : null
    total = all.length
  } else {
    const d = await get(`${R('friends')}/v1/users/${id}/${type}?limit=50&sortOrder=Desc&cursor=${encodeURIComponent(cursor)}`)
    ids = d.data.map((p) => p.id)
    next = d.nextPageCursor
  }
  ids = ids.filter((i) => i > 0)
  if (!ids.length) return { items: [], next, locked, total }
  const [users, img] = await Promise.all([
    get(`${R('users')}/v1/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds: ids, excludeBannedUsers: false }),
    }),
    images('users/avatar-headshot', 'userIds', ids, '150x150'),
  ])
  return { next, locked, total, items: users.data.map((u) => ({ title: u.displayName, sub: '@' + u.name, user: u.name, image: img[u.id] })) }
}

const date = (s) => new Date(s).toLocaleDateString('id-ID')

async function things(id, type, cursor) {
  const page = `limit=50&cursor=${encodeURIComponent(cursor)}`
  const urls = {
    games: `${R('games')}/v2/users/${id}/games?${page}`,
    favorites: `${R('games')}/v2/users/${id}/favorite/games?${page}`,
    badges: `${R('badges')}/v1/users/${id}/badges?${page}&sortOrder=Desc`,
    limited: `${R('inventory')}/v1/users/${id}/assets/collectibles?${page}`,
    wearing: `${R('avatar')}/v1/users/${id}/avatar`,
  }
  const d = await get(urls[type])
  const list = type === 'wearing' ? d.assets : d.data
  const ids = list.map((x) => x.assetId ?? x.id)
  const img =
    type === 'badges' ? await images('badges/icons', 'badgeIds', ids, '150x150')
    : type === 'games' || type === 'favorites' ? await images('games/icons', 'universeIds', ids, '150x150')
    : await images('assets', 'assetIds', ids, '150x150')

  const items = list.map((x, i) => {
    const itemId = ids[i]
    const base = { title: x.name, image: img[itemId] }
    if (type === 'badges')
      return { ...base, sub: x.awarder?.type === 'Place' ? 'Badge game' : '', url: `https://www.roblox.com/badges/${itemId}` }
    if (type === 'limited')
      return { ...base, sub: `RAP ${x.recentAveragePrice?.toLocaleString('id-ID') ?? '–'}`, url: `https://www.roblox.com/catalog/${itemId}` }
    if (type === 'wearing')
      return { ...base, sub: x.assetType?.name, url: `https://www.roblox.com/catalog/${itemId}` }
    return {
      ...base,
      sub: `${(x.placeVisits ?? 0).toLocaleString('id-ID')} kunjungan, dibuat ${date(x.created)}`,
      url: x.rootPlace && `https://www.roblox.com/games/${x.rootPlace.id}`,
    }
  })
  return { items, next: d.nextPageCursor ?? null }
}

export default async function handler(req, res) {
  if (!(await guard(req, res, { name: 'list', limit: 40 }))) return
  const { id, type, cursor = '' } = req.query
  const social = ['friends', 'followers', 'followings'].includes(type)
  if (!/^\d+$/.test(id) || !(social || ['games', 'favorites', 'badges', 'limited', 'wearing'].includes(type)))
    return res.status(400).json({ error: 'Permintaan tidak valid.' })
  try {
    // Tab detail hanya untuk akun yang login dan sudah mengecek akun Roblox ini
    const me = await getUser(req)
    if (!me) return res.status(401).json({ error: 'Masuk dulu untuk melihat daftar ini.', needLogin: true })
    if (!(await hasOpened(me, Number(id))))
      return res.status(403).json({ error: 'Sesi cek sudah berakhir. Klik “Cek sekarang” lagi.' })
    if (social && (await isHidden(id, me))) return res.status(403).json({ error: 'Pemilik akun terdaftar di website ini dan memilih menyembunyikan aktivitas.' })
    const data = social ? await people(id, type, cursor, isPremium(me) || isOwner(me)) : await things(id, type, cursor)
    res.setHeader('Cache-Control', 'private, max-age=120')
    res.status(200).json(data)
  } catch (e) {
    const error = e.friendly ? e.friendly
      :      e.status === 429 ? 'Roblox membatasi permintaan. Coba lagi sebentar.'
      : [400, 401, 403].includes(e.status) ? 'Daftar ini disembunyikan atau tidak tersedia untuk akun ini.'
      : 'Daftar tidak dapat dimuat. Coba lagi.'
    res.status(e.status === 429 ? 429 : 502).json({ error })
  }
}
