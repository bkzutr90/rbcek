// Pengiriman pesan Discord: webhook milik pengguna atau DM lewat bot (DISCORD_BOT_TOKEN).
const API = 'https://discord.com/api/v10'
export const WEBHOOK_RE = /^https:\/\/(?:discord|discordapp)\.com\/api\/(?:v\d+\/)?webhooks\/\d{15,25}\/[\w-]{20,120}$/
export const DISCORD_ID_RE = /^\d{15,25}$/
export const botReady = () => Boolean(process.env.DISCORD_BOT_TOKEN)

export async function sendWebhook(url, payload, files = []) {
  if (!WEBHOOK_RE.test(url)) throw new Error('Webhook tidak valid.')
  let body = JSON.stringify({ username: 'Cek Akun Roblox', allowed_mentions: { parse: [] }, ...payload })
  let headers = { 'Content-Type': 'application/json' }
  if (files.length) { // lampiran gambar dikirim sebagai multipart, Content-Type diisi otomatis oleh fetch
    const form = new FormData()
    form.append('payload_json', body)
    files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.data], { type: f.type }), f.name))
    body = form
    headers = {}
  }
  const r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(files.length ? 15000 : 3500) })
  if (!r.ok) throw Object.assign(new Error('webhook ' + r.status), { status: r.status })
}

export async function sendDm(userId, payload) {
  if (!botReady()) throw new Error('Bot Discord belum diatur di server.')
  if (!DISCORD_ID_RE.test(userId)) throw new Error('ID Discord tidak valid.')
  const headers = { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }
  const ch = await fetch(`${API}/users/@me/channels`, { method: 'POST', headers, body: JSON.stringify({ recipient_id: userId }), signal: AbortSignal.timeout(3500) })
  if (!ch.ok) throw Object.assign(new Error('dm channel ' + ch.status), { status: ch.status })
  const { id } = await ch.json()
  const r = await fetch(`${API}/channels/${id}/messages`, { method: 'POST', headers, body: JSON.stringify({ allowed_mentions: { parse: [] }, ...payload }), signal: AbortSignal.timeout(3500) })
  if (!r.ok) throw Object.assign(new Error('dm send ' + r.status), { status: r.status })
}

// Notifikasi Premium ke owner (beli / trial). Env PREMIUM_WEBHOOK_URL, cadangan SIGNUP_WEBHOOK_URL.
// Tanpa keduanya dilewati. Gagal kirim tidak boleh menggagalkan pembelian atau klaim.
export async function notifyPremium(title, color, fields, hook) {
  const url = hook || process.env.PREMIUM_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
  if (!url) return
  try {
    await sendWebhook(url, { embeds: [{
      title, color, timestamp: new Date().toISOString(),
      fields: fields.map(([name, value]) => ({ name, value: String(value || '-').slice(0, 1000), inline: true })),
    }] })
  } catch (e) { console.error('notifikasi premium gagal', e.status ?? e.message) }
}

export const wibDate = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) + ' WIB'
