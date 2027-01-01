// Log aktivitas halaman /akun ke webhook yang sama dengan '💾 Backup' (BACKUP_WEBHOOK_URL).
// Password, kode verifikasi/redeem, kunci API, URL webhook, dan IP tidak pernah ikut dikirim.
import { sendWebhook } from './_discord.js'

const onOff = (v) => (v ? 'aktif' : 'nonaktif')
const maskEmail = (e) => String(e || '').replace(/^(.{2})[^@]*/, '$1***')

// aksi -> (isi permintaan, jawaban server, akun sebelum aksi) => [judul, rincian]. null = tidak dicatat.
const LABELS = {
  login: () => ['🔑 Login'],
  logout: () => ['🚪 Logout'],
  roblox: (b) => ['🎮 Mulai verifikasi Roblox', b.roblox],
  'roblox-verify': (b, d) => ['✅ Roblox terverifikasi', d.user?.roblox?.name],
  trial: () => ['🎁 Klaim trial Premium'],
  password: () => ['🔒 Ganti password'],
  delete: () => ['🗑️ Hapus akun'],
  forgot: (b) => ['❓ Lupa password', 'lewat ' + (b.method || '-')],
  'reset-link': () => ['🔁 Reset password lewat tautan'],
  'discord-verify': (b, d) => ['🔗 Tautkan Discord', d.user?.discord?.id],
  'discord-unlink': (b, d, u) => ['✂️ Putuskan Discord', u?.discord?.id],
  notify: (b, d) => d.user && ['🔔 Notifikasi stalk', `${onOff(d.user.notify.on)}, DM ${onOff(d.user.notify.dm)}, webhook ${d.user.notify.webhook ? 'terpasang' : 'kosong'}${b.test ? ' (kirim tes)' : ''}`],
  hide: (b) => ['🙈 Sembunyikan dari stalk', onOff(b.on === true)],
  fav: (b) => [b.on ? '⭐ Tambah favorit' : '➖ Hapus favorit', b.name],
  watch: (b, d, u) => b.history !== undefined ? null
    : b.mode !== undefined ? ['👁️ Mode pantau', b.mode === 'daily' ? 'ringkasan harian' : 'langsung']
      : b.remove ? ['➖ Hapus pantauan', u?.watch?.find((w) => w.id === Number(b.remove))?.name || b.remove]
        : ['👁️ Tambah pantauan', b.name],
  'history-clear': () => ['🧹 Hapus riwayat cek'],
  'sessions-revoke': () => ['📴 Keluarkan perangkat lain'],
  'email-send': (b) => ['📧 Minta kode email', maskEmail(b.email)],
  'email-verify': (b, d) => ['📧 Email terverifikasi', maskEmail(d.user?.email)],
  redeem: (b, d) => ['🎟️ Pakai kode redeem', d.days ? `+${d.days} hari` : ''],
  testimonial: (b) => ['📝 Kirim ulasan', `nilai ${b.rating}`],
  checkin: () => ['📅 Check-in harian'],
  apikey: (b) => ({ create: ['🗝️ Buat kunci API'], revoke: ['🗝️ Hapus kunci API'], ips: ['🗝️ Ubah whitelist IP API'], show: ['🗝️ Lihat kunci API'] })[b.op] || null,
  'pay-create': (b) => ['💳 Buat pesanan Premium', `paket ${b.plan}${b.gift ? `, hadiah untuk ${b.gift}` : ''}`],
  register: () => ['🆕 Daftar akun lewat Discord'],
  'login-discord': () => ['🔑 Login lewat Discord'],
}
export const isLogged = (action) => Object.hasOwn(LABELS, action)

// Gagal kirim tidak boleh menggagalkan aksi pengguna
export async function logActivity(action, name, body = {}, data = {}, before = null) {
  const url = process.env.BACKUP_WEBHOOK_URL
  if (!url || !isLogged(action)) return
  try {
    const entry = LABELS[action](body, data, before)
    if (!entry) return
    const clean = (v) => String(v ?? '').replace(/[`\n]/g, ' ').slice(0, 100).trim()
    const detail = clean(entry[1])
    await sendWebhook(url, { content: `${entry[0]} · \`${clean(name) || '?'}\`${detail ? `\n\`${detail}\`` : ''}` })
  } catch (e) { console.error('log aktivitas gagal', action, e.status ?? e.message) }
}
