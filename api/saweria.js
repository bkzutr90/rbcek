import { createHmac, timingSafeEqual } from 'node:crypto'
import { guard } from './_guard.js'
import { db, dbReady } from './_db.js'
import { PRICE, readBody, addPremium, logPayment, grantPremium } from './_auth.js'
import { notifyPremium, wibDate } from './_discord.js'

// Webhook Saweria (Dashboard Saweria -> Integrasi -> Webhook): arahkan ke https://DOMAINMU/api/saweria
// Env: SAWERIA_STREAM_KEY (Stream Key dari Saweria, dipakai memverifikasi tanda tangan)
// Pembayaran dicocokkan ke akun lewat kode "RBC-XXXXXX" yang ditulis pembayar di kolom pesan.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' })
  if (!(await guard(req, res, { name: 'saweria', limit: 120, token: false }))) return
  const key = process.env.SAWERIA_STREAM_KEY
  if (!key) return res.status(503).json({ error: 'SAWERIA_STREAM_KEY belum diatur di environment.' })
  if (!dbReady()) return res.status(503).json({ error: 'Database (Redis) belum diatur di server.' })

  const b = await readBody(req)
  // Tanda tangan = HMAC-SHA256(streamKey, version + id + amount_raw + donator_name + donator_email)
  const signed = `${b.version}${b.id}${b.amount_raw}${b.donator_name}${b.donator_email}`
  const want = Buffer.from(createHmac('sha256', key).update(signed).digest('hex'))
  const got = Buffer.from(String(req.headers['saweria-callback-signature'] || ''))
  if (want.length !== got.length || !timingSafeEqual(want, got)) {
    console.error('Saweria: tanda tangan tidak cocok (cek SAWERIA_STREAM_KEY)')
    return res.status(401).json({ error: 'Tanda tangan tidak valid.' })
  }
  // Dokumen Saweria tidak mencantumkan `type`; tolak hanya bila ada dan bukan donasi
  if ((b.type && b.type !== 'donation') || !b.id) return res.status(200).json({ ok: true, ignored: true })

  const amount = Number(b.amount_raw) || 0
  const months = Math.min(Math.floor(amount / PRICE), 12)
  const code = /RBC[-\s]?([A-Z2-9]{6})/i.exec(String(b.message || ''))?.[1]?.toUpperCase()
  const name = code && (await db.get('code:' + code))
  const raw = name && (await db.get('u:' + name))

  if (!raw || months < 1) {
    // Donasi sah tapi tidak bisa dicocokkan: simpan untuk dicek pemilik, lalu aktifkan manual lewat /api/auth?action=grant
    console.warn(`Saweria: donasi ${b.id} (Rp${amount}) tidak cocok ke akun mana pun`)
    await db.push('pay:unmatched', JSON.stringify({ t: Date.now(), id: b.id, amount, name: b.donator_name, message: String(b.message || '').slice(0, 120) }), 50, 90 * 86400).catch(() => {})
    // nx: Saweria bisa mengirim ulang webhook, jadi satu donasi cukup dikabarkan sekali
    if (await db.set('paywarn:' + b.id, '1', { nx: true, ex: 90 * 86400 }).catch(() => false))
      await notifyPremium('⚠️ Donasi belum cocok ke akun', 0xfaa61a, [
        ['Donatur', b.donator_name], ['Jumlah', 'Rp' + amount.toLocaleString('id-ID')], ['Pesan', b.message], ['Tindakan', 'Cek, lalu aktifkan manual lewat /admin bila perlu'],
      ])
    return res.status(200).json({ ok: true, matched: false })
  }
  // Satu donasi hanya boleh dipakai sekali (Saweria bisa mengirim ulang webhook)
  if (!(await db.set('pay:' + b.id, name, { nx: true, ex: 400 * 86400 }))) return res.status(200).json({ ok: true, duplicate: true })

  const until = await addPremium(JSON.parse(raw), months)
  await logPayment(name, { id: b.id, amount, months, via: 'saweria' }).catch(() => {})
  await rewardReferrer(name).catch((e) => console.error('bonus referral gagal', e.message))
  await notifyPremium('💰 Premium dibeli', 0xf1c40f, [
    ['Username', name], ['Jumlah', 'Rp' + amount.toLocaleString('id-ID')], ['Durasi', months + ' bulan'], ['Donatur', b.donator_name], ['Berlaku sampai', wibDate(until)],
  ])
  res.status(200).json({ ok: true, matched: true, months })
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
