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

// Semua teks bio dari dua sumber (Open Cloud dan users/v1), karena salah satunya bisa telat diperbarui.
export async function fetchBio(id) {
  const n = Number(id)
  const sumber = [get(`https://users.roblox.com/v1/users/${n}`).then((d) => String(d.description || ''))]
  if (process.env.ROBLOX_API_KEY)
    sumber.push(get(`https://apis.roblox.com/cloud/v2/users/${n}`, { headers: { 'x-api-key': process.env.ROBLOX_API_KEY } }).then((d) => String(d.about || '')))
  const hasil = await Promise.allSettled(sumber)
  for (const h of hasil) if (h.status === 'rejected') console.error('baca bio gagal', h.reason?.status ?? h.reason?.message)
  const ok = hasil.filter((h) => h.status === 'fulfilled')
  if (!ok.length) throw new Error('bio tidak terbaca')
  return ok.map((h) => h.value).join('\n')
}

// Kode dicocokkan dari huruf & angka saja, jadi spasi, ||, *, atau tanda hubung lain tidak membuat gagal
const polos = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '')
export const bioHasCode = (bio, code) => polos(bio).includes(polos(code))
