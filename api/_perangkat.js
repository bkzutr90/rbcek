// Daftar perangkat yang login + notifikasi DM saat ada login dari browser baru
import { createHash } from 'node:crypto'
import { db } from './_db.js'
import { clientInfo } from './_stats.js'
import { parseDevice } from './_stalk.js'
import { sendDm, botReady } from './_discord.js'

const TTL = 30 * 86400
const sha = (s) => createHash('sha256').update(s).digest('hex')
const parse = (v) => { try { return JSON.parse(v) || [] } catch { return [] } }
export const currentSid = (req) => /(?:^|;\s*)rbsid=([\w-]{20,100})/.exec(req.headers.cookie || '')?.[1]

// Client Hints berbentuk teks berkutip, mis. "SM-A546E". Diminta lewat header Accept-CH di vercel.json.
const hint = (req, k) => String(req.headers[k] || '').replace(/["\\]/g, '').trim().slice(0, 40)

function deviceName(req) {
  const ua = String(req.headers['user-agent'] || '')
  let name = parseDevice(ua)
  // Versi OS: Windows 11 melapor platform-version 13 ke atas
  const ver = parseInt(hint(req, 'sec-ch-ua-platform-version'), 10)
  if (ver > 0) name = name.replace('Android', `Android ${ver}`).replace('Windows', `Windows ${ver >= 13 ? 11 : 10}`)
  const model = hint(req, 'sec-ch-ua-model') || (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : '')
  return model ? `${model} · ${name}` : name
}

function describe(req, h) {
  const c = clientInfo(req)
  return { h, device: deviceName(req), place: [c.city, c.region, c.country].filter(Boolean).join(', ') || 'Lokasi tidak diketahui', t: Date.now() }
}
const save = (name, list) => db.set('devs:' + name, JSON.stringify(list.slice(0, 10)), { ex: TTL })

// Dipanggil setelah login berhasil. h = hash sesi baru, req.did = penanda browser dari bindDevice
export async function recordLogin(req, user, h) {
  try {
    const list = parse(await db.get('devs:' + user.name))
    const entry = describe(req, h)
    await save(user.name, [entry, ...list])
    const known = parse(await db.get('known:' + user.name))
    if (known.includes(req.did)) return
    await db.set('known:' + user.name, JSON.stringify([req.did, ...known].slice(0, 20)), { ex: 180 * 86400 })
    // Login pertama yang tercatat tidak perlu diberitahukan
    if (!known.length || !user.discord?.id || !botReady()) return
    await sendDm(user.discord.id, { content: `🔐 Ada login baru ke akun **${user.name}**\n${entry.device} • ${entry.place}\nBukan kamu? Segera ganti password di https://${req.headers.host}/akun` })
  } catch (e) { console.error('catat login gagal', e.message) }
}

// Hanya sesi yang masih berlaku. Sesi lama yang belum tercatat (perangkat ini) ikut dimasukkan.
export async function listDevices(req, user) {
  const mine = currentSid(req) ? sha(currentSid(req)) : ''
  let list = parse(await db.get('devs:' + user.name))
  if (mine && !list.some((d) => d.h === mine)) list = [describe(req, mine), ...list]
  const alive = []
  for (const d of list.slice(0, 10)) {
    const [name, ver] = String((await db.get('s:' + d.h)) || '').split('|')
    if (name === user.name && (Number(ver) || 0) === (user.sv || 0)) alive.push(d)
  }
  // Perbarui nama perangkat yang sedang dipakai (catatan lama belum punya model/versi)
  for (const d of alive) {
    if (d.h === mine && (d.device === 'Tidak diketahui' || hint(req, 'sec-ch-ua-platform-version'))) d.device = deviceName(req)
  }
  await save(user.name, alive)
  return alive.map(({ h, ...d }) => ({ ...d, current: h === mine }))
}
