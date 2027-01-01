// Tiket support. Disimpan 180 hari. ID tiket acak (10 karakter) sekaligus menjadi kunci untuk membukanya.
import { randomBytes } from 'node:crypto'
import { db } from './_db.js'
import { mailReady, sendMail } from './_mail.js'
import { sendWebhook, sendDm, botReady } from './_discord.js'

export const CATEGORIES = { cek: 'Masalah pengecekan akun', hilang: 'Akun tidak ditemukan', web: 'Error website', login: 'Masalah login', bug: 'Laporan bug', saran: 'Saran fitur', lain: 'Lainnya' }
export const STATUSES = ['Pending', 'Processing', 'Resolved']
export const ID_RE = /^TK-[A-Z2-9]{10}$/
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const TTL = 180 * 86400
const parse = (v) => { try { return JSON.parse(v) } catch { return null } }

export const newId = () => 'TK-' + Array.from(randomBytes(10), (b) => ABC[b % ABC.length]).join('')
export const getTicket = async (id) => (ID_RE.test(id) ? parse(await db.get('ticket:' + id)) : null)
export const saveTicket = (t) => db.set('ticket:' + t.id, JSON.stringify({ ...t, updated: Date.now() }), { ex: TTL })
export const allTickets = async () => {
  const keys = await db.keys('ticket:')
  return keys.length ? (await db.mget(keys)).map(parse).filter(Boolean).sort((a, b) => b.updated - a.updated) : []
}
// Email tidak dikirim balik ke browser pengguna
export const publicTicket = ({ email, account, ...t }) => ({ ...t, category: CATEGORIES[t.category] || t.category })

export async function tellOwner(req, t, text, title) {
  const url = process.env.SUPPORT_WEBHOOK_URL
  if (!url) return
  const fields = [
    { name: 'Ticket ID', value: '`' + t.id + '`', inline: true },
    { name: 'Username login', value: '`' + t.username + '`', inline: true },
    { name: 'Email', value: t.email ? '`' + t.email + '`' : '–', inline: true },
    { name: 'Kategori', value: CATEGORIES[t.category] },
    { name: 'Pesan', value: text },
    { name: 'Balas', value: `[Buka dashboard admin](https://${req.headers.host}/admin/user_info)` },
  ]
  await sendWebhook(url, { embeds: [{ title, color: 0x4d8dff, fields }] }).catch((e) => console.error('webhook tiket gagal', e.message))
}

// DM Discord ke pemilik tiket yang login saat mengirim dan sudah menautkan Discord
export async function tellUser(req, t) {
  if (t.email && mailReady()) await sendMail(t.email, `Tiket ${t.id} sudah dibalas`, { title: 'Tiketmu sudah dibalas', intro: `Admin membalas tiket ${t.id} (status: ${t.status}).`, button: { label: 'Baca balasan', url: `https://${req.headers.host}/tiket#${t.id}` }, note: 'Link ini membuka tiketmu langsung, jadi jangan dibagikan ke orang lain.' }).catch((e) => console.error('email tiket gagal', e.message))
  const u = t.account && parse(await db.get('u:' + t.account))
  if (!u?.discord?.id || !botReady()) return
  await sendDm(u.discord.id, { content: `🔔 Tiket **${t.id}** dibalas admin (status: ${t.status}).\nhttps://${req.headers.host}/tiket#${t.id}` }).catch((e) => console.error('DM tiket gagal', e.message))
}
