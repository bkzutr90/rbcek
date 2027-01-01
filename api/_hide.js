// Fitur Premium "Sembunyikan dari stalk". Riwayat di admin tetap dicatat seperti biasa.
import { db } from './_db.js'
import { isPremium, isOwner } from './_auth.js'

const owns = (u, id) => u?.roblox?.verified === true && Number(u.roblox.id) === Number(id)

// viewer = akun yang sedang melihat. Owner situs dan pemilik akun Roblox itu sendiri tetap melihat semuanya.
// Syarat dicek ulang tiap kali, jadi otomatis mati kalau Premium habis atau tautan Roblox dilepas.
export async function isHidden(id, viewer) {
  if (viewer && (isOwner(viewer) || owns(viewer, id))) return false
  const name = await db.get('hide:' + Number(id))
  if (!name) return false
  const raw = await db.get('u:' + name)
  const u = raw ? JSON.parse(raw) : null
  return Boolean(u && !u.banned && u.hide === true && isPremium(u) && owns(u, id))
}
