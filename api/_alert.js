// Beri tahu owner bila satu bagian gagal 3 kali dalam 10 menit (sekali per jendela waktu)
import { db } from './_db.js'
import { sendWebhook } from './_discord.js'

export async function alertError(where, message) {
  try {
    const url = process.env.ALERT_WEBHOOK_URL || process.env.SIGNUP_WEBHOOK_URL
    if (!url || (await db.incr('err:' + where, 600)) !== 3) return
    await sendWebhook(url, { embeds: [{ title: '🔥 API bermasalah', color: 0xef4444, description: `**${where}** gagal 3 kali dalam 10 menit.\n\`${String(message).replace(/`/g, "'").slice(0, 300)}\``, timestamp: new Date().toISOString() }] })
  } catch (e) { console.error('alert gagal', e.message) }
}
