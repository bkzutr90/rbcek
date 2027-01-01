// Catatan "siapa yang mencari akun Roblox ini" untuk fitur Premium.
// Privasi pengunjung: IP disensor SEBELUM disimpan (hanya dua blok pertama), jadi alamat lengkap
// tidak pernah tersimpan maupun sampai ke pemilik akun yang dicari.
import { db, dbReady } from './_db.js'
import { clientInfo } from './_stats.js'
import { isPremium } from './_auth.js'
import { sendWebhook, sendDm } from './_discord.js'

const KEEP = 300 // entri terakhir per akun
const LOG_TTL = 30 * 86400 // catatan disimpan 30 hari
const COUNT_TTL = 400 * 86400

export function maskIp(ip = '') {
  if (ip.includes(':')) {
    const g = ip.split(':').filter(Boolean)
    return g.length >= 2 ? `${g[0]}:${g[1]}:••••` : '••••'
  }
  const p = ip.split('.')
  return p.length === 4 ? `${p[0]}.${p[1]}.•••.•••` : '••••'
}

export function parseDevice(ua = '') {
  const os = /android/i.test(ua) ? 'Android'
    : /iphone|ipad|ipod/i.test(ua) ? 'iOS'
    : /windows/i.test(ua) ? 'Windows'
    : /mac os|macintosh/i.test(ua) ? 'macOS'
    : /cros/i.test(ua) ? 'ChromeOS'
    : /linux/i.test(ua) ? 'Linux' : 'Tidak diketahui'
  const browser = /edg\//i.test(ua) ? 'Edge'
    : /opr\/|opera/i.test(ua) ? 'Opera'
    : /samsungbrowser/i.test(ua) ? 'Samsung Internet'
    : /firefox|fxios/i.test(ua) ? 'Firefox'
    : /chrome|crios/i.test(ua) ? 'Chrome'
    : /safari/i.test(ua) ? 'Safari' : 'Browser lain'
  const kind = /ipad|tablet/i.test(ua) ? 'Tablet' : /mobile|android|iphone|ipod/i.test(ua) ? 'HP' : 'Desktop'
  return `${browser} · ${os} (${kind})`
}

// Koordinat dari header Vercel dibulatkan ke 1 desimal (~10 km): cukup untuk peta tingkat kota, bukan lokasi rumah
const coarse = (v) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.round(n * 10) / 10 : null }

// source: dipakai bot Discord, karena IP dan perangkat pada permintaannya milik server bot, bukan pengguna
export async function logLookup(req, target, id, source) {
  if (!dbReady()) return
  const ua = String(req.headers['user-agent'] || '')
  if (!source && /bot|crawl|spider|preview|headless/i.test(ua)) return
  const c = clientInfo(req)
  const key = target.toLowerCase()
  const entry = source ? { t: Date.now(), ip: '–', country: '', region: '', city: '', lat: null, lon: null, device: source } : {
    t: Date.now(), ip: maskIp(c.ip), country: c.country, region: c.region, city: c.city,
    lat: coarse(req.headers['x-vercel-ip-latitude']), lon: coarse(req.headers['x-vercel-ip-longitude']), device: parseDevice(ua),
  }
  await db.incr('stalkn:' + key, COUNT_TTL)
  await db.push('stalk:' + key, JSON.stringify(entry), KEEP, LOG_TTL)
  if (id) await notifyStalk(id, entry).catch((e) => console.error('notifikasi stalk gagal', e.message))
}

const countryName = (c) => { try { return c && new Intl.DisplayNames(['id'], { type: 'region' }).of(c) } catch { return c } }
const wibText = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'

// Kirim notifikasi Discord ke pemilik akun Roblox yang dicek (hanya Premium + username terverifikasi)
const MAX_NOTIFY_PER_MIN = 6
export async function notifyStalk(robloxId, v) {
  // Alasan dilewati dicatat di log Vercel (cari "notif stalk"), tanpa URL webhook atau data pengunjung
  const skip = (why) => console.log(`notif stalk dilewati (roblox ${robloxId}): ${why}`)
  const owner = await db.get('rb:' + robloxId)
  if (!owner) return skip('tidak ada akun website yang terhubung (rb: kosong)')
  const raw = await db.get('u:' + owner)
  if (!raw) return skip('data akun tidak ditemukan')
  // Hasil terakhir disimpan supaya bisa dilihat pemilik akun di Pengaturan
  const report = (text) => db.set('nfs:' + owner, JSON.stringify({ t: Date.now(), text }), { ex: LOG_TTL }).catch(() => {})
  const u = JSON.parse(raw)
  const n = u.notify
  if (u.banned) return report('Dilewati: ' + 'akun diblokir')
  if (!n?.on) return report('Dilewati: ' + '"Aktifkan notifikasi" mati')
  if (!isPremium(u)) return report('Dilewati: ' + 'Premium tidak aktif')
  if (u.roblox?.verified !== true || Number(u.roblox.id) !== Number(robloxId)) return report('Dilewati: ' + 'Roblox belum terverifikasi atau tautannya beda')
  if ((await db.incr(`nfc:${u.name}:${Math.floor(Date.now() / 60000)}`, 90)) > MAX_NOTIFY_PER_MIN) return report('Dilewati: ' + 'batas per menit')
  const place = [v.city, v.region, countryName(v.country)].filter(Boolean).join(', ') || 'Tidak diketahui'
  const embed = {
    title: '👀 Akunmu baru dicek',
    description: `Seseorang baru saja mengecek **${u.roblox.name}**.`,
    color: 0x4d8dff,
    fields: [
      { name: 'Waktu', value: wibText(v.t) },
      { name: 'IP (sebagian)', value: '`' + v.ip + '`', inline: true },
      { name: 'Perangkat', value: v.device, inline: true },
      { name: 'Lokasi perkiraan', value: place },
    ],
    footer: { text: 'Cek Akun Roblox by Ferrsyz' },
    timestamp: new Date(v.t).toISOString(),
  }
  const jobs = []
  if (n.webhook) jobs.push(sendWebhook(n.webhook, { embeds: [embed] }))
  if (n.dm && u.discord?.id) jobs.push(sendDm(u.discord.id, { embeds: [embed] }))
  if (!jobs.length) return report('Dilewati: ' + 'tidak ada webhook atau DM yang aktif')
  const names = [n.webhook && 'webhook', n.dm && u.discord?.id && 'DM'].filter(Boolean)
  const results = await Promise.allSettled(jobs)
  const text = results.map((r, i) => {
    if (r.status === 'fulfilled') return names[i] + ': terkirim'
    const why = r.reason?.status ?? r.reason?.message
    console.error('notif stalk gagal dikirim', names[i], why)
    return `${names[i]}: gagal (${why})`
  }).join(', ')
  await report(text)
}

// Total dan daftar pencarian untuk akun Roblox milik pengguna, hanya sejak username itu disimpan
export async function readStalks(u, limit = KEEP) {
  const key = u.roblox.name.toLowerCase()
  const total = Number(await db.get('stalkn:' + key)) || 0
  const rows = await db.range('stalk:' + key, KEEP)
  const items = rows
    .map((v) => { try { return JSON.parse(v) } catch { return null } })
    .filter((x) => x && x.t >= u.roblox.at)
    .slice(0, limit)
  return { count: Math.max(0, total - (u.roblox.base || 0)), items }
}

export const stalkBase = async (name) => Number(await db.get('stalkn:' + name.toLowerCase())) || 0
