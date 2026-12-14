import { getRecent } from './_recent.js'
import { guard } from './_guard.js'
import { mask } from './_mask.js'

export default async function handler(req, res) {
  if (!(await guard(req, res, { name: 'recent', limit: 60 }))) return
  try {
    // private: jangan di-cache CDN, supaya token/rate limit selalu dicek
    res.setHeader('Cache-Control', 'private, max-age=5')
    // Publik hanya menerima nama tersensor; nama asli hanya lewat /api/stats (owner)
    const items = (await getRecent()).map((u) => ({ displayName: mask(u.displayName), head: u.head }))
    res.status(200).json({ items })
  } catch (e) {
    console.error('recent gagal', e.message)
    res.status(200).json({ items: [] })
  }
}
