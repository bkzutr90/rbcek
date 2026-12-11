import { addRecent } from './_recent.js'

async function get(url, options) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw Object.assign(new Error(url), { status: r.status })
  return r.json()
}
const optional = (url) => get(url).catch(() => null)

// Bio dan locale: users/v1 tidak selalu mengirim `description`, jadi ambil dari Open Cloud
// (`about`, `locale`). Butuh ROBLOX_API_KEY dengan permission user.advanced:read.
// Gagal -> null (bio jatuh ke cadangan users/v1, locale tidak ditampilkan).
async function fetchCloudUser(id) {
  if (!process.env.ROBLOX_API_KEY) return null
  return get(`https://apis.roblox.com/cloud/v2/users/${id}`, {
    headers: { 'x-api-key': process.env.ROBLOX_API_KEY },
  }).catch((e) => {
    console.error('Open Cloud user gagal', e.status ?? e.message)
    return null
  })
}

export default async function handler(req, res) {
  const username = String(req.query.username || '').trim()
  if (!/^\w{3,20}$/.test(username))
    return res.status(400).json({ error: 'Username berisi 3–20 huruf, angka, atau garis bawah.' })

  try {
    const found = await get('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
    })
    const id = found.data[0]?.id
    if (!id) return res.status(404).json({ error: `Akun “${username}” tidak ditemukan.` })

    const thumb = (type, size) =>
      optional(`https://thumbnails.roblox.com/v1/users/${type}?userIds=${id}&size=${size}&format=Png`)
    const count = (type) => optional(`https://friends.roblox.com/v1/users/${id}/${type}/count`)

    const [user, cloud, avatar, head, friends, followers, following, groups, history, presence, official, primary, body] = await Promise.all([
      get(`https://users.roblox.com/v1/users/${id}`),
      fetchCloudUser(id),
      thumb('avatar', '420x420'),
      thumb('avatar-headshot', '150x150'),
      count('friends'),
      count('followers'),
      count('followings'),
      optional(`https://groups.roblox.com/v2/users/${id}/groups/roles`),
      optional(`https://users.roblox.com/v1/users/${id}/username-history?limit=50&sortOrder=Desc`),
      get('https://presence.roblox.com/v1/presence/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds: [id] }),
      }).catch(() => null),
      optional(`https://accountinformation.roblox.com/v1/users/${id}/roblox-badges`),
      optional(`https://groups.roblox.com/v1/users/${id}/groups/primary/role`),
      optional(`https://avatar.roblox.com/v1/users/${id}/avatar`),
    ])

    const head0 = head?.data[0]?.imageUrl ?? null
    await addRecent({ name: user.name, displayName: user.displayName, head: head0 }).catch((e) => console.error('recent gagal', e.message))

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300')
    res.status(200).json({
      id,
      name: user.name,
      displayName: user.displayName,
      description: (typeof cloud?.about === 'string' && cloud.about) || user.description || '',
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
      presence: presence?.userPresences[0]?.userPresenceType ?? null,
      official: official?.map((b) => b.name) ?? [],
      primary: primary?.group?.name ?? null,
      avatarType: body?.playerAvatarType ?? null,
      history: history?.data.map((h) => h.name) ?? null,
    })
  } catch (e) {
    const busy = e.status === 429
    res.status(busy ? 429 : 502).json({
      error: busy ? 'Roblox membatasi permintaan. Coba lagi sebentar.' : 'Roblox tidak merespons. Coba lagi.',
    })
  }
}
