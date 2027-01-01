import { guard } from './_guard.js'
import { db, dbReady } from './_db.js'
import { PLANS } from './_paket.js'
import { readBody, getUser, USER_RE } from './_auth.js'
import { logActivity } from './_log.js'
import { METHODS, takoReady, createOrder, settle, settleAll, sweep } from './_tako.js'

// POST /api/tako?action=create  -> buat pembayaran, balas { paymentUrl }
// POST /api/tako?action=check   -> cek pesanan milik akun yang login
// POST /api/tako                -> Callback URL (diatur di dashboard API Key Tako)
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' })
  const action = String(req.query.action || '')
  if (!['', 'create', 'check'].includes(action)) return res.status(404).json({ error: 'Aksi tidak dikenal.' })
  const limit = { '': 60, create: 6, check: 20 }[action]
  if (!(await guard(req, res, { name: 'tako-' + (action || 'callback'), limit, token: action !== '' }))) return
  res.setHeader('Cache-Control', 'no-store')
  if (!takoReady()) return res.status(503).json({ error: 'TAKO_API_KEY / TAKO_USERNAME belum diatur di server.' })
  if (!dbReady()) return res.status(503).json({ error: 'Database (Redis) belum diatur di server.' })

  try {
    if (!action) return await callback(req, res)
    const me = await getUser(req)
    if (!me) return res.status(401).json({ error: 'Masuk dulu.' })
    if (action === 'check') {
      const { done } = await settleAll(await db.range('tku:' + me.name, 5))
      return res.status(200).json({ activated: done > 0 })
    }
    return await create(req, res, me)
  } catch (e) {
    console.error('tako gagal', action || 'callback', e.status ?? '', e.message)
    res.status(502).json({ error: action === 'create' ? 'Pembayaran gagal dibuat. Coba lagi sebentar.' : 'Gagal memproses pembayaran.' })
  }
}

async function create(req, res, me) {
  const body = await readBody(req)
  const fail = (error, code = 400) => res.status(code).json({ error })
  const email = String(body.email || '').trim()
  const target = String(body.gift || '').trim().toLowerCase().replace(/^@/, '') || me.name
  if (!PLANS.some((p) => p.key === body.plan)) return fail('Pilih paket.')
  if (!METHODS.includes(body.method)) return fail('Pilih metode pembayaran.')
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Email tidak valid.')
  if (target !== me.name) {
    const u = USER_RE.test(target) && JSON.parse((await db.get('u:' + target)) || 'null')
    if (!u || u.banned) return fail('Username penerima hadiah tidak ditemukan.', 404)
  }
  if ((await db.incr('tkn:' + me.name, 3600)) > 10) return fail('Terlalu banyak pesanan. Coba lagi dalam 1 jam.', 429)
  const paymentUrl = await createOrder({ buyer: me.name, target, plan: body.plan, method: body.method, email })
  await logActivity('pay-create', me.name, { plan: body.plan, gift: target !== me.name ? target : '' })
  res.status(200).json({ paymentUrl })
}

// Format callback tidak didokumentasikan Tako, jadi hanya dipakai sebagai "sinyal": ambil ID-nya,
// cocokkan dengan pesanan kita, lalu tanyakan status aslinya ke API Tako.
async function callback(req, res) {
  const raw = JSON.stringify((await readBody(req).catch(() => ({}))) || {}) + req.url
  const found = [...new Set(raw.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi) || [])].slice(0, 5)
  const ids = []
  for (const x of found) {
    const id = (await db.get('tktx:' + x)) || ((await db.get('tk:' + x)) && x)
    if (id && !ids.includes(id)) ids.push(id)
  }
  // Bila cek status gagal, settle melempar error dan dibalas 502
  if (ids.length) await Promise.all(ids.map(settle))
  else await sweep()
  res.status(200).json({ ok: true })
}
