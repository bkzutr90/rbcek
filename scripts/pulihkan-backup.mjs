// Kembalikan isi backup ke database. Butuh env BACKUP_KEY dan env Redis yang sama dengan di Vercel.
//   node scripts/pulihkan-backup.mjs backup.bin           -> hanya menghitung, tidak menulis
//   node scripts/pulihkan-backup.mjs backup.bin --tulis   -> tulis data yang HILANG saja
//   ... --tulis --timpa                                   -> timpa juga data yang sudah ada
import { createDecipheriv, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { db } from '../api/_db.js'
import { shared } from '../api/_recent.js'

const [file, ...flags] = process.argv.slice(2)
if (!file || !process.env.BACKUP_KEY) throw new Error('Beri nama file dan isi env BACKUP_KEY.')
if (!shared) throw new Error('Env Redis belum diisi, tidak ada database tujuan.')

const f = readFileSync(file)
const d = createDecipheriv('aes-256-gcm', scryptSync(process.env.BACKUP_KEY, f.subarray(0, 16), 32), f.subarray(16, 28))
d.setAuthTag(f.subarray(28, 44))
const data = JSON.parse(gunzipSync(Buffer.concat([d.update(f.subarray(44)), d.final()])))

const write = flags.includes('--tulis'), over = flags.includes('--timpa')
let done = 0, skipped = 0
for (const [key, value] of Object.entries(data)) {
  if (value == null) continue
  // Kembalikan masa kedaluwarsa untuk kode redeem dan tiket
  let ex
  if (key.startsWith('voucher:')) { ex = Math.floor((JSON.parse(value).exp - Date.now()) / 1000); if (ex <= 0) { skipped++; continue } }
  if (key.startsWith('ticket:')) ex = 180 * 86400
  const exists = (await db.get(key)) !== null
  if (exists && !over) { skipped++; continue }
  if (write) await db.set(key, value, { ex })
  done++
}
console.log(`${write ? 'Ditulis' : 'Akan ditulis'}: ${done}, dilewati: ${skipped}${write ? '' : '  (tambahkan --tulis untuk menjalankan)'}`)
