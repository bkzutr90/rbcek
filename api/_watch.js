// Apa saja yang dipantau (/pantau di bot dan kartu "Pantau akun" di website).
// Nilai null = gagal dibaca: dilewati, supaya gangguan Roblox tidak dikira perubahan.
import { fetchPresence, fetchCloudUser } from './user.js'
import { db } from './_db.js'

const get = (url) => fetch(url, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('Roblox HTTP ' + r.status))))
const safe = (p) => p.catch((e) => { console.error('pantau: data gagal', e.status ?? e.message); return null })

// Status online dan avatar diambil sekaligus untuk semua akun, supaya hemat permintaan
export async function watchSources(ids) {
  if (!ids.length) return { presence: new Map(), avatar: new Map() }
  const [p, a] = await Promise.all([
    safe(Promise.resolve().then(() => fetchPresence(ids))),
    safe(get(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${ids.join(',')}&size=420x420&format=Png`)),
  ])
  return {
    presence: new Map((p?.userPresences || []).map((x) => [x.userId, x])),
    avatar: new Map((a?.data || []).filter((x) => x.state === 'Completed').map((x) => [x.targetId, x.imageUrl])),
  }
}

export async function snapshot(id, src) {
  const [info, friends, cloud] = await Promise.all([
    get(`https://users.roblox.com/v1/users/${id}`),
    safe(get(`https://friends.roblox.com/v1/users/${id}/friends/count`)),
    fetchCloudUser(id),
  ])
  const p = src.presence.get(id)
  let presence = p?.userPresenceType ?? null
  if (presence === 0 && Date.now() - Date.parse(p.lastOnline) < 2 * 60 * 1000) presence = 1
  return {
    id: info.id, name: info.name, displayName: info.displayName, banned: info.isBanned,
    presence,
    game: presence === 2 ? p.lastLocation || '' : presence === null ? null : '',
    bio: cloud ? String(cloud.about || '') : process.env.ROBLOX_API_KEY ? null : info.description || '',
    avatar: src.avatar.get(id) ?? null,
    friends: friends?.count ?? null,
  }
}

const STATUS = ['⚫ offline', '🔵 online', '🟢 sedang bermain', '🟠 di Roblox Studio']
const quote = (s) => '```\n' + (s.replace(/`/g, "'").slice(0, 300) || '(kosong)') + '\n```'

export const WATCH_TYPES = ['name', 'displayName', 'presence', 'game', 'friends', 'avatar', 'bio', 'banned']

// old = data tersimpan, now = hasil snapshot. next = data baru untuk disimpan.
// types = jenis yang mau dikabari. Data tetap disimpan semua, supaya jenis yang baru dinyalakan tidak mengirim perubahan lama.
export function diff(old, now, types = WATCH_TYPES) {
  const next = { ...old }
  for (const [k, v] of Object.entries(now)) if (v !== null) next[k] = v
  const changed = (k) => types.includes(k) && old[k] !== undefined && now[k] !== null && now[k] !== old[k]
  const notes = []
  if (changed('name')) notes.push(`ganti username: **${old.name}** → **${now.name}**`)
  if (changed('displayName')) notes.push(`ganti display name: **${old.displayName}** → **${now.displayName}**`)
  if (changed('banned')) notes.push(now.banned ? '⛔ kena banned' : '✅ sudah tidak banned')
  if (changed('presence')) notes.push(`status: ${STATUS[now.presence] ?? 'tidak diketahui'}${now.game && types.includes('game') ? ` (**${now.game}**)` : ''}`)
  else if (changed('game') && now.game) notes.push(`🎮 sekarang bermain **${now.game}**`)
  if (changed('friends')) notes.push(`👥 jumlah teman: ${old.friends} → ${now.friends}`)
  if (changed('avatar')) notes.push('🧍 ganti avatar')
  if (changed('bio')) notes.push(`📝 bio berubah menjadi:\n${quote(now.bio)}`)
  return { notes, next }
}

// ---------- siapa yang ditambah / hilang dari daftar teman ----------
const MAX_NAMES = 10

// ID -1 (akun tersembunyi) dibuang
const friendIds = async (id) => ((await get(`https://friends.roblox.com/v1/users/${id}/friends`)).data || []).map((f) => f.id).filter((x) => x > 0)

async function friendLines(label, ids) {
  if (!ids.length) return []
  const shown = ids.slice(0, MAX_NAMES)
  const r = await safe(fetch('https://users.roblox.com/v1/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userIds: shown, excludeBannedUsers: false }), signal: AbortSignal.timeout(6000),
  }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Roblox HTTP ' + res.status)))))
  const users = new Map((r?.data || []).map((u) => [u.id, u]))
  const lines = shown.map((id) => {
    const u = users.get(id)
    const who = u ? `**@${u.name}** (${u.displayName.replace(/([\\*_~`|>@])/g, '\\$1')})` : 'nama gagal dimuat'
    return `${label}: ${who} <https://www.roblox.com/users/${id}/profile>`
  })
  if (ids.length > shown.length) lines.push(`${label}: dan ${ids.length - shown.length} lainnya`)
  return lines
}

// Daftar teman disimpan terpisah per pemantau. Hanya diambil saat jumlahnya berubah atau belum ada simpanan.
export async function friendChanges(owner, old, count, types = WATCH_TYPES) {
  if (!types.includes('friends') || count === null) return []
  const key = `wfriends:${owner}:${old.id}`
  const saved = await db.get(key).then((v) => (v ? JSON.parse(v) : null)).catch(() => null)
  if (saved && saved.count === count && old.friends === count) return []
  const ids = await safe(friendIds(old.id))
  if (!ids) return []
  await db.set(key, JSON.stringify({ count, ids }), { ex: 90 * 86400 })
  // Simpanan yang tidak cocok dengan data lama dianggap basi, jadi tidak dibandingkan
  if (!saved || saved.count !== old.friends) return []
  const before = new Set(saved.ids), after = new Set(ids)
  return [
    ...(await friendLines('➕ teman baru', ids.filter((x) => !before.has(x)))),
    ...(await friendLines('➖ tidak berteman lagi', saved.ids.filter((x) => !after.has(x)))),
  ]
}
