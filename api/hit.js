import { track } from './_stats.js'
import { guard } from './_guard.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' })
  if (!(await guard(req, res, { name: 'hit', limit: 20, token: false }))) return
  await track(req).catch((e) => console.error('hit gagal', e.message))
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ ok: true })
}
