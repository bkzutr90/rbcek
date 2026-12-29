// Daftar transaksi untuk tab Transaksi di /admin: pesanan Tako, riwayat pembayaran, dan yang tidak sesuai
import { db } from './_db.js'

const parse = (v) => { try { return JSON.parse(v) } catch { return null } }
const PAID = ['tako', 'saweria', 'hadiah']

export async function transactions() {
  const rows = new Map() // id -> baris

  // Pembayaran berhasil yang sudah tercatat (termasuk era Saweria)
  for (const key of await db.keys('pays:')) {
    const target = key.slice(5)
    for (const p of (await db.range(key, 50)).map(parse)) {
      if (!p || !(p.amount > 0) || !PAID.includes(p.via)) continue
      const id = String(p.id || `${target}-${p.t}`)
      rows.set(id, { id, t: p.t, buyer: p.via === 'hadiah' ? '' : target, target, amount: p.amount, via: p.via, status: 'sukses' })
    }
  }

  // Pesanan Tako (pending, gagal, sukses)
  const orders = (await db.mget(await db.keys('tk:'))).map(parse).filter(Boolean)
  const open = new Set((await db.keys('tkp:')).map((k) => k.slice(4)))
  for (const o of orders) {
    const id = String(o.id)
    let { status } = o
    let note = ''
    if (open.has(id)) status = 'pending'
    else if (!status || status === 'pending') {
      status = (await db.get('pay:' + id)) ? 'sukses' : 'gagal'
      if (status === 'gagal') note = 'Kedaluwarsa atau dibatalkan'
    }
    if (status === 'cek') continue // diambil dari daftar tidak sesuai di bawah
    const old = rows.get(id)
    rows.set(id, { id, t: o.t || old?.t || 0, buyer: o.buyer, target: o.target, amount: o.amount, via: o.gift ? 'hadiah' : 'tako', status, note })
  }

  for (const p of (await db.range('pay:unmatched', 50)).map(parse).filter(Boolean)) {
    const id = String(p.id)
    rows.set(id, { id, t: p.t, buyer: p.name, target: '', amount: p.amount, via: rows.get(id)?.via || '', status: 'cek', note: p.message || '' })
  }
  return [...rows.values()].sort((a, b) => b.t - a.t)
}
