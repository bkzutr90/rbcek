import { getRecent } from './_recent.js'

export default async function handler(req, res) {
  try {
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=10')
    res.status(200).json({ items: await getRecent() })
  } catch (e) {
    console.error('recent gagal', e.message)
    res.status(200).json({ items: [] })
  }
}
