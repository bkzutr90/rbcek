// Pembantu Roblox untuk verifikasi kepemilikan akun (bio) dan reset password.
const get = async (url, options) => {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
  if (!r.ok) throw Object.assign(new Error(url), { status: r.status })
  return r.json()
}

export async function findRobloxUser(username) {
  const found = await get('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
  })
  return found.data?.[0] ?? null
}

// Bio terbaru: Open Cloud dulu (kalau ROBLOX_API_KEY ada), cadangan users/v1. Mengembalikan string.
export async function fetchBio(id) {
  if (process.env.ROBLOX_API_KEY) {
    try {
      const d = await get(`https://apis.roblox.com/cloud/v2/users/${Number(id)}`, { headers: { 'x-api-key': process.env.ROBLOX_API_KEY } })
      if (typeof d.about === 'string') return d.about
    } catch (e) { console.error('bio Open Cloud gagal', e.status ?? e.message) }
  }
  const d = await get(`https://users.roblox.com/v1/users/${Number(id)}`)
  return String(d.description || '')
}

// Kode di bio dicocokkan tanpa spasi/huruf besar-kecil, jadi pengguna tidak perlu menulis persis
export const bioHasCode = (bio, code) => String(bio).replace(/\s+/g, '').toUpperCase().includes(String(code).replace(/\s+/g, '').toUpperCase())
