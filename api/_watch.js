// Apa saja yang dipantau (/pantau di bot dan kartu "Pantau akun" di website).
// Nilai null = gagal dibaca: dilewati, supaya gangguan Roblox tidak dikira perubahan.
import { fetchPresence, fetchCloudUser } from './user.js'
import { db } from './_db.js'
import { isHidden } from './_hide.js'
import { cloudReady, cloudFriends } from './_cloud.js'

const get = (url) => fetch(url, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('Roblox HTTP ' + r.status + ' ' + url.split('?')[0]))))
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

// Link join ke server yang sama. Kalau Roblox tidak memberi gameId (join disembunyikan), pakai link halaman game.
function joinLink(p) {
  const place = Number(p.placeId ?? p.rootPlaceId) || null
  const root = Number(p.rootPlaceId ?? p.placeId) || null
  const job = typeof p.gameId === 'string' && /^[\w-]{8,64}$/.test(p.gameId) ? p.gameId : null
  if (place && job) return `🚀 join server yang sama: <https://www.roblox.com/games/start?placeId=${place}&gameInstanceId=${job}>`
  return root ? `🔗 server tidak bisa diakses, buka gamenya: <https://www.roblox.com/games/${root}>` : ''
}

export async function snapshot(id, src, viewer) {
  const [info, friends, cloud] = await Promise.all([
    get(`https://users.roblox.com/v1/users/${id}`),
    safe(get(`https://friends.roblox.com/v1/users/${id}/friends/count`)),
    fetchCloudUser(id),
  ])
  const p = src.presence.get(id)
  let presence = p?.userPresenceType ?? null
  if (presence === 0 && Date.now() - Date.parse(p.lastOnline) < 2 * 60 * 1000) presence = 1
  const now = {
    id: info.id, name: info.name, displayName: info.displayName, banned: info.isBanned,
    presence,
    game: presence === 2 ? p.lastLocation || '' : presence === null ? null : '',
    join: presence === 2 ? joinLink(p) : presence === null ? null : '',
    bio: cloud ? String(cloud.about || '') : process.env.ROBLOX_API_KEY ? null : info.description || '',
    avatar: src.avatar.get(id) ?? null,
    friends: friends?.count ?? null,
  }
  // null = dilewati oleh diff, jadi status, game, bio, dan teman akun tersembunyi tidak dikabarkan
  if (await isHidden(id, viewer)) Object.assign(now, { presence: null, game: null, join: null, friends: null, bio: null })
  return now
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
  // Link hanya ikut saat mulai main atau pindah game, bukan notifikasi tersendiri
  if ((changed('presence') || changed('game')) && now.presence === 2 && now.join) notes.push(now.join)
  if (changed('friends')) notes.push(`👥 jumlah teman: ${old.friends} → ${now.friends}`)
  if (changed('avatar')) notes.push('🧍 ganti avatar')
  if (changed('bio')) notes.push(`📝 bio berubah menjadi:\n${quote(now.bio)}`)
  return { notes, next }
}

// ---------- siapa yang ditambah / hilang dari daftar teman ----------
const MAX_NAMES = 10

// Sumber sama dengan tombol "Daftar teman": Open Cloud dulu, cadangan endpoint publik. ID -1 (akun tersembunyi) dibuang.
async function friendIds(id) {
  if (cloudReady()) {
    const list = await safe(cloudFriends(id, { fresh: true }))
    if (list?.length) return list.map((f) => f.id).filter((x) => x > 0)
  }
  return ((await get(`https://friends.roblox.com/v1/users/${id}/friends`)).data || []).map((f) => f.id).filter((x) => x > 0)
}

const escape = (s) => s.replace(/([\\*_~`|>@])/g, '\\$1')

async function friendLines(text, ids) {
  if (!ids.length) return []
  const shown = ids.slice(0, MAX_NAMES)
  const r = await safe(fetch('https://users.roblox.com/v1/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userIds: shown, excludeBannedUsers: false }), signal: AbortSignal.timeout(6000),
  }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Roblox HTTP ' + res.status)))))
  const users = new Map((r?.data || []).map((u) => [u.id, u]))
  const lines = shown.map((id) => {
    const u = users.get(id)
    const who = u ? `**@${u.name}** (${escape(u.displayName)})` : 'nama gagal dimuat'
    return `${text} ${who} <https://www.roblox.com/users/${id}/profile>`
  })
  if (ids.length > shown.length) lines.push(`${text} ${ids.length - shown.length} akun lainnya`)
  return lines
}

// Daftar teman disimpan terpisah per pemantau. Hanya diambil saat jumlahnya berubah atau belum ada simpanan.
export async function friendChanges(owner, old, count, types = WATCH_TYPES) {
  if (!types.includes('friends') || count === null) return []
  const key = `wfriends:${owner}:${old.id}`
  const saved = await db.get(key).then((v) => (v ? JSON.parse(v) : null)).catch(() => null)
  if (saved && saved.count === count && old.friends === count) return []
  const changed = old.friends !== undefined && old.friends !== count
  const unknown = changed ? ['ℹ️ nama temannya belum bisa diketahui untuk perubahan ini'] : []
  const ids = await safe(friendIds(old.id))
  // Daftar kosong padahal jumlahnya ada = gagal dibaca, jangan disimpan
  if (!ids || (!ids.length && count > 0)) return unknown
  await db.set(key, JSON.stringify({ count, ids }), { ex: 90 * 86400 })
  // Simpanan yang tidak cocok dengan data lama dianggap basi, jadi tidak dibandingkan
  if (!saved || saved.count !== old.friends) return unknown
  const before = new Set(saved.ids), after = new Set(ids)
  const who = `**${escape(old.name)}**`
  const lines = [
    ...(await friendLines(`➕ ${who} telah berteman dengan`, ids.filter((x) => !before.has(x)))),
    ...(await friendLines(`➖ ${who} tidak lagi berteman dengan`, saved.ids.filter((x) => !after.has(x)))),
  ]
  return lines.length ? lines : unknown
}

// ---------- riwayat perubahan dan ringkasan harian ----------
const KEEP = 100
const AGE = 90 * 86400
const parse = (rows) => rows.map((r) => (typeof r === 'string' ? JSON.parse(r) : r))

export const readLog = async (owner, id) => parse(await db.range(`wlog:${owner}:${id}`, KEEP))

// Mode langsung: DM dikirim dulu, jadi kalau gagal diulang di putaran berikutnya tanpa riwayat dobel
export async function record(me, id, name, notes, send) {
  const t = Date.now()
  const daily = me.watchMode === 'daily'
  if (!daily) await send(`🔔 Akun yang kamu pantau, \`${name}\`:\n• ${notes.join('\n• ')}\n<https://www.roblox.com/users/${id}/profile>`.slice(0, 2000))
  await db.push(`wlog:${me.name}:${id}`, JSON.stringify({ t, notes }), KEEP, AGE)
  if (daily) await db.push('wdg:' + me.name, JSON.stringify({ t, name, notes }), KEEP, AGE)
}

// Ringkasan dikirim sekali sehari mulai pukul 19.00 WIB (12.00 UTC).
// Kalau mode sudah diganti ke langsung, sisa antrean langsung dikirim.
export async function flushDigest(me, send) {
  const rows = parse(await db.range('wdg:' + me.name, KEEP))
  if (!rows.length) return false
  if (me.watchMode === 'daily') {
    const DAY = 86400e3, AT = 12 * 3600e3
    const boundary = Math.floor((Date.now() - AT) / DAY) * DAY + AT
    if (Number(await db.get('wdsent:' + me.name)) >= boundary) return false
  }
  const head = `🗞️ Ringkasan pantauan (${rows.length} perubahan)`
  const tail = '\n\n…selengkapnya ada di riwayat website.'
  let text = head
  for (const r of rows.reverse()) {
    const time = new Date(r.t).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })
    const part = `\n\n**${r.name}** · ${time} WIB\n• ${r.notes.join('\n• ')}`
    if (text.length + part.length + tail.length > 2000) { text += tail; break }
    text += part
  }
  await send(text)
  await db.del('wdg:' + me.name)
  await db.set('wdsent:' + me.name, String(Date.now()), { ex: 2 * 86400 })
  return true
}
