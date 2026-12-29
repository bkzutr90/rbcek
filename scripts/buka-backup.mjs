// Pakai: BACKUP_KEY=kunci node scripts/buka-backup.mjs backup-2026-12-26.bin
import { createDecipheriv, scryptSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const file = process.argv[2], f = readFileSync(file)
const d = createDecipheriv('aes-256-gcm', scryptSync(process.env.BACKUP_KEY, f.subarray(0, 16), 32), f.subarray(16, 28))
d.setAuthTag(f.subarray(28, 44))
writeFileSync(file + '.json', gunzipSync(Buffer.concat([d.update(f.subarray(44)), d.final()])))
console.log('Tersimpan:', file + '.json')
