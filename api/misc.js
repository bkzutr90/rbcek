// Satu Serverless Function untuk 4 endpoint kecil (batas 12 function di paket Hobby Vercel).
// URL lama (/api/token, /api/recent, /api/hit, /api/img) tetap dipakai lewat rewrites di vercel.json.
import token from './_h_token.js'
import recent from './_h_recent.js'
import hit from './_h_hit.js'
import img from './_h_img.js'
import v1 from './_apikey.js'
import info from './_h_info.js'

const handlers = { token, recent, hit, img, v1, info }

export default async function handler(req, res) {
  const fn = String(req.query.fn || '')
  if (!Object.hasOwn(handlers, fn)) return res.status(404).json({ error: 'Endpoint tidak dikenal.' })
  return handlers[fn](req, res)
}
