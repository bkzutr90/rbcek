// DM dari bot saat Premium mau habis (H-3 dan H-1), untuk akun yang menautkan Discord.
// Dipicu bot lewat bot-watch (tiap 5 menit); di sini dibatasi 1x per jam, hanya pukul 09.00–20.59 WIB.
import { db } from './_db.js'
import { isOwner, isPermanent } from './_auth.js'
import { botReady, sendDm, wibDate } from './_discord.js'

const DAY = 86400e3
const PER_RUN = 10 // supaya fungsi Vercel tidak kehabisan waktu; sisanya dikirim jam berikutnya
const parse = (v) => { try { return JSON.parse(v) } catch { return null } }

// 'h1' = sisa 1 hari atau kurang, 'h3' = sisa 3 hari atau kurang, null = belum perlu
export function reminderStage(u, now = Date.now()) {
  if (!u?.discord?.id || u.banned || isOwner(u) || isPermanent(u)) return null
  const left = Number(u.premiumUntil) - now
  if (!(left > 0) || left > 3 * DAY) return null
  if (left <= DAY) return 'h1'
  // Trial cuma 3 hari: jangan langsung diingatkan begitu diklaim
  if (u.trial && u.premiumUntil - u.trial <= 3 * DAY + 60e3) return null
  return 'h3'
}

export async function remindExpiring(site, now = Date.now()) {
  const hour = new Date(now + 7 * 3600e3).getUTCHours()
  if (!botReady() || hour < 9 || hour >= 21) return 0
  if (!(await db.set('remind:lock', '1', { nx: true, ex: 3600 }))) return 0

  const users = (await db.mget(await db.keys('u:'))).map(parse)
  let tried = 0, sent = 0
  for (const u of users) {
    if (tried >= PER_RUN) break
    const stage = reminderStage(u, now)
    if (!stage) continue
    // Penanda memuat tanggal habis, jadi setelah diperpanjang bisa diingatkan lagi
    const mark = `remind:${stage}:${u.name}:${u.premiumUntil}`
    if (!(await db.set(mark, '1', { nx: true, ex: 7 * 86400 }))) continue
    tried++
    const hours = Math.ceil((u.premiumUntil - now) / 3600e3)
    const left = hours > 24 ? `${Math.ceil(hours / 24)} hari lagi` : `${hours} jam lagi`
    try {
      await sendDm(u.discord.id, { embeds: [{
        title: '⏰ Premium kamu mau habis',
        color: stage === 'h1' ? 0xef4444 : 0xf59e0b,
        description: `Halo **${u.name}**, Premium Roblox Checker kamu berakhir **${left}** (${wibDate(u.premiumUntil)}).\n\nPerpanjang supaya cek tanpa batas, catatan stalk, dan pantau akun tetap terbuka:\n${site}/akun#premium`,
        footer: { text: 'Cek Akun Roblox by Ferrsyz' },
      }] })
      sent++
    } catch (e) {
      console.error('DM pengingat gagal', u.name, e.status ?? e.message)
      if (e.status !== 403) await db.del(mark) // 403 = DM ditutup, percuma diulang; selain itu coba lagi
    }
  }
  return sent
}
