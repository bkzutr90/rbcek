// Login dengan Discord (OAuth2) untuk akun : akun tertaut langsung masuk, yang belum ada otomatis didaftarkan.
import { randomBytes } from 'node:crypto'
import { db, dbReady } from './_db.js'
import { createSession, hashPassword, newPayCode, USER_RE, OWNER_USERNAME, blockedText, appealToken, bindDevice, blockIfAlt } from './_auth.js'
import { recordLogin } from './_perangkat.js'
import { notifySignup, notifyAlt, warnSimilar } from './auth.js'

// Akun baru otomatis untuk ID Discord yang belum tertaut. Tanpa password sampai pemiliknya membuat sendiri.
async function registerDiscord(req, me) {
  const base = String(me.username || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 15).padEnd(3, '_')
  for (let i = 0; i < 6; i++) {
    const name = i ? `${base}_${randomBytes(2).toString('hex')}` : base
    if (!USER_RE.test(name) || name === OWNER_USERNAME) continue
    const code = newPayCode()
    const user = { name, pass: await hashPassword(randomBytes(32).toString('hex')), noPass: true, created: Date.now(), roblox: null, premiumUntil: 0, code, discord: { id: me.id, at: Date.now() } }
    if (!(await db.set('u:' + name, JSON.stringify(user), { nx: true }))) continue
    await db.set('code:' + code, name)
    await db.set('dc:' + me.id, name)
    await notifySignup(req, name, me.id)
    return user
  }
  throw new Error('gagal membuat username')
}

const go = (res, url) => { res.setHeader('Location', url); res.status(302).end() }

export default async function handler(req, res) {
  const id = process.env.DISCORD_CLIENT_ID, secret = process.env.DISCORD_CLIENT_SECRET
  if (!id || !secret || !dbReady()) return go(res, '/akun?discord=gagal')
  const local = !process.env.VERCEL
  const redirect = `${local ? 'http' : 'https'}://${req.headers.host}/api/discord`
  const flags = `Path=/api/discord; HttpOnly; SameSite=Lax${local ? '' : '; Secure'}`
  const { code, state } = req.query

  if (!code && !req.query.error) {
    const s = randomBytes(16).toString('hex')
    res.setHeader('Set-Cookie', `dcstate=${s}; Max-Age=600; ${flags}`)
    return go(res, 'https://discord.com/oauth2/authorize?' + new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: 'identify', state: s }))
  }

  try {
    const saved = /(?:^|;\s*)dcstate=([a-f0-9]{32})/.exec(req.headers.cookie || '')?.[1]
    if (!code || !saved || saved !== state) throw new Error('state tidak cocok')
    const t = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'authorization_code', code, redirect_uri: redirect }),
      signal: AbortSignal.timeout(7000),
    }).then((r) => r.json())
    const me = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(7000) }).then((r) => r.json())
    if (!/^\d{15,22}$/.test(me.id || '')) throw new Error('data Discord tidak valid')
    const linked = await db.get('dc:' + me.id)
    const raw = linked && (await db.get('u:' + linked))
    let user = raw ? JSON.parse(raw) : null
    if (user?.discord?.id !== me.id) {
      user = await registerDiscord(req, me)
      if (await blockIfAlt(req, res, user)) await notifyAlt(req, user)
      else await warnSimilar(req, user.name)
    }
    if (user.banned) {
      // Pesan dititipkan lewat cookie sebentar (bukan URL, supaya tidak bisa dipalsukan lewat tautan)
      res.appendHeader('Set-Cookie', `banding=${await appealToken(user)}; Max-Age=60; Path=/; SameSite=Lax${local ? '' : '; Secure'}`)
      res.appendHeader('Set-Cookie', `blokir=${encodeURIComponent(blockedText(user))}; Max-Age=60; Path=/; SameSite=Lax${local ? '' : '; Secure'}`)
      return go(res, '/akun')
    }
    const session = await createSession(res, user.name, user.sv || 0)
    await bindDevice(req, res, user.name)
    await recordLogin(req, user, session)
    go(res, '/akun')
  } catch (e) {
    console.error('login discord gagal', e.message)
    go(res, '/akun?discord=gagal')
  }
}
