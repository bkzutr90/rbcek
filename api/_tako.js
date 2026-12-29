// Pembayaran Premium lewat Tako (https://tako.id/api/v1/openapi.json)
// Env: TAKO_API_KEY (dashboard Tako, /me/api-keys) dan TAKO_USERNAME (username kreator penerima)
// Status selalu dibaca langsung dari API Tako; isi callback tidak pernah dipercaya.
import { db } from './_db.js'
import { PLANS } from './_paket.js'
import { logPayment, grantPremium } from './_auth.js'
import { notifyPremium, wibDate, sendDm, botReady } from './_discord.js'

export const METHODS = ['qris']
export const takoReady = () => Boolean(process.env.TAKO_API_KEY && process.env.TAKO_USERNAME)

const KEEP = 7 * 86400 // pesanan yang belum dibayar disimpan 7 hari
const HIST = 90 * 86400 // catatan pesanan untuk tab Transaksi di /admin
const DEAD = ['failed', 'reversed', 'refunded']
const mark = (order, status) => db.set('tk:' + order.id, JSON.stringify({ ...order, status }), { ex: HIST })

async function tako(path, body) {
  const r = await fetch('https://tako.id/api/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + process.env.TAKO_API_KEY,
      'User-Agent': 'CekAkunRoblox/1.0', // wajib, tanpa ini Tako menjawab 403
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.result) throw Object.assign(new Error(d.error?.message || 'Tako HTTP ' + r.status), { status: r.status })
  return d.result
}

export async function createOrder({ buyer, target, plan: key, method, email }) {
  const plan = PLANS.find((p) => p.key === key)
  const gift = target !== buyer
  const res = await tako('/gift/' + encodeURIComponent(process.env.TAKO_USERNAME), {
    name: buyer,
    email,
    amount: plan.price,
    paymentMethod: method,
    message: `Premium ${plan.label} untuk ${target}`,
  })
  const order = { id: res.giftId, buyer, target, gift, amount: plan.price, days: plan.days, t: Date.now(), status: 'pending' }
  await db.set('tk:' + order.id, JSON.stringify(order), { ex: HIST })
  await db.set('tktx:' + res.transactionId, order.id, { ex: KEEP })
  await db.set('tkp:' + order.id, '1', { ex: KEEP }) // penanda "belum selesai"
  await db.push('tku:' + buyer, order.id, 5, KEEP)
  return res.paymentUrl
}

// Cek satu pesanan ke Tako; aktifkan Premium bila sudah lunas. true = baru saja diaktifkan.
export async function settle(id) {
  if (!(await db.get('tkp:' + id))) return false
  const order = JSON.parse((await db.get('tk:' + id)) || 'null')
  if (!order) return false
  const pay = await tako('/gift/' + encodeURIComponent(id))
  if (DEAD.includes(pay.status)) { await mark(order, 'gagal'); await db.del('tkp:' + id); return false }
  if (pay.status !== 'success') return false
  // Satu pembayaran hanya boleh dipakai sekali (callback dan cek status bisa datang bersamaan)
  if (!(await db.set('pay:' + id, order.target, { nx: true, ex: 400 * 86400 }))) return false

  const { buyer, target, gift, days } = order
  const amount = Number(pay.amount) || 0
  const user = JSON.parse((await db.get('u:' + target)) || 'null')
  if (!user || (gift && user.banned) || amount < order.amount) {
    await mark(order, 'cek')
    await db.del('tkp:' + id)
    await db.push('pay:unmatched', JSON.stringify({ t: Date.now(), id, amount, name: buyer, message: `Untuk ${target}` }), 50, 90 * 86400).catch(() => {})
    await notifyPremium('⚠️ Pembayaran Tako perlu dicek', 0xfaa61a, [
      ['Pembeli', buyer], ['Untuk', target], ['Jumlah', 'Rp' + amount.toLocaleString('id-ID')], ['Tindakan', 'Cek, lalu aktifkan manual lewat /admin bila perlu'],
    ])
    return false
  }

  let until
  try { until = await grantPremium(user, { days }) } catch (e) { await db.del('pay:' + id); throw e }
  await mark(order, 'sukses').catch(() => {})
  await db.del('tkp:' + id)
  await logPayment(target, { id, amount, days, via: gift ? 'hadiah' : 'tako' }).catch(() => {})
  // Hadiah tidak memicu bonus referral
  if (!gift) await rewardReferrer(target).catch((e) => console.error('bonus referral gagal', e.message))
  else if (user.discord?.id && botReady()) await sendDm(user.discord.id, { content: `🎁 Kamu dapat hadiah Premium ${days} hari dari **${buyer}**!` }).catch((e) => console.error('DM hadiah gagal', e.message))
  await notifyPremium(gift ? '🎁 Premium dihadiahkan' : '💰 Premium dibeli', 0xf1c40f, [
    ['Username', target], ['Jumlah', 'Rp' + amount.toLocaleString('id-ID')], ['Durasi', days + ' hari'], ...(gift ? [['Dari', buyer]] : []), ['Berlaku sampai', wibDate(until)],
  ], process.env.BACKUP_WEBHOOK_URL) // webhook yang sama dengan '💾 Backup'
  return true
}

// Cek beberapa pesanan; satu yang gagal tidak menghentikan yang lain
export async function settleAll(ids) {
  let done = 0, failed = 0
  for (const id of ids) {
    try { if (await settle(id)) done++ } catch (e) { failed++; console.error('cek Tako gagal', id, e.status ?? e.message) }
  }
  return { done, failed }
}

// Cadangan bila callback tidak sampai: cek sebagian pesanan yang belum selesai (acak, agar semua kebagian)
export async function sweep() {
  if (!takoReady() || !(await db.set('tksweep', '1', { nx: true, ex: 20 }))) return
  const ids = (await db.keys('tkp:')).map((k) => k.slice(4)).sort(() => Math.random() - 0.5).slice(0, 3)
  return settleAll(ids)
}

// Pengajak dapat bonus hanya sekali, saat temannya pertama kali membayar
async function rewardReferrer(name) {
  const buyer = JSON.parse((await db.get('u:' + name)) || 'null')
  if (!buyer?.ref) return
  const friend = JSON.parse((await db.get('u:' + buyer.ref)) || 'null')
  if (!friend || friend.banned || !(await db.set('refpaid:' + name, friend.name, { nx: true }))) return
  await grantPremium(friend, { days: 3 })
  await logPayment(friend.name, { amount: 0, via: 'referral', days: 3 })
}
