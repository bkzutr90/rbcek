// Backup harian terenkripsi (berisi hash password, jadi tidak boleh dikirim polos) ke webhook Discord
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { db } from './_db.js'

const PREFIXES = ['u:', 'code:', 'voucher:', 'vused:', 'dc:', 'dcreg:', 'ticket:', 'announce', 'testi:', 'testibonus:']
export const backupReady = () => Boolean(process.env.BACKUP_WEBHOOK_URL && process.env.BACKUP_KEY)

export async function runBackup() {
  const data = {}
  for (const prefix of PREFIXES) {
    const keys = await db.keys(prefix)
    const values = keys.length ? await db.mget(keys) : []
    keys.forEach((k, i) => { data[k] = values[i] })
  }
  const salt = randomBytes(16), iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', scryptSync(process.env.BACKUP_KEY, salt, 32), iv)
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(data))), cipher.final()])
  const file = Buffer.concat([salt, iv, cipher.getAuthTag(), body])
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  const form = new FormData()
  form.append('payload_json', JSON.stringify({ content: `💾 Backup ${day}: ${Object.keys(data).length} data (terenkripsi)` }))
  form.append('files[0]', new Blob([file]), `backup-${day}.bin`)
  const r = await fetch(process.env.BACKUP_WEBHOOK_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error('Discord HTTP ' + r.status)
  return Object.keys(data).length
}

// Paling banyak sekali sehari; dipicu oleh bot yang memanggil bot-watch tiap 5 menit
export async function dailyBackup() {
  if (!backupReady() || !(await db.set('backup:lock', '1', { nx: true, ex: 86400 }))) return
  try { await runBackup() }
  catch (e) {
    await db.set('backup:lock', '1', { ex: 3600 }) // gagal: coba lagi 1 jam lagi
    throw e
  }
}
