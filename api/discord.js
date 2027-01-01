// Login dengan Discord (OAuth2): akun tertaut langsung masuk, yang belum ada otomatis didaftarkan.
// Ini satu-satunya jalur pendaftaran akun baru.
import { createHash, randomBytes } from 'node:crypto'
import { db, dbReady } from './_db.js'
import { createSession, hashPassword, newPayCode, USER_RE, OWNER_USERNAME, blockedText, appealToken, bindDevice, blockIfAlt, deviceOwner } from './_auth.js'
import { clientInfo } from './_stats.js'
import { sendWebhook } from './_discord.js'
import { logActivity } from './_log.js'
import { recordLogin } from './_perangkat.js'
import { notifySignup, warnSimilar } from './auth.js'

const SIGNUP_PER_IP = 3 // akun baru per jaringan per 24 jam (operator seluler sering berbagi IP)
// Umur minimal akun Discord untuk mendaftar; 0 = tanpa batas
const minAgeDays = () => Number(process.env.DISCORD_MIN_AGE_DAYS || 7)
// Tanggal pembuatan akun Discord tersimpan di dalam ID-nya (snowflake)
const createdAt = (id) => Number(BigInt(id) >> 22n) + 1420070400000

// Alasan pendaftaran ditolak, atau null bila boleh. Login akun yang sudah ada tidak lewat sini.
async function refusal(req, me) {
  const { id } = me
  const used = await db.get('dcreg:' + id)
  if (used && (await db.get('u:' + used))) return `Discord ini sudah pernah dipakai akun ${used}. Login dengan username dan password akun itu.`
  const owner = await deviceOwner(req)
  if (owner && owner !== OWNER_USERNAME) {
    await notifyRefused(req, id, owner)
    // Diarahkan ke halaman /ditolak, bukan sekadar toast
    return { alt: { akun: owner, dc: String(me.username || '').slice(0, 40), id, t: Date.now() } }
  }
  const days = minAgeDays()
  if (Date.now() - createdAt(id) < days * 86400e3) return `Akun Discord-mu terlalu baru. Minimal berumur ${days} hari untuk mendaftar.`
  return null
}

// Kabari owner saat ada percobaan membuat akun kedua
async function notifyRefused(req, id, owner) {
  const url = process.env.SIGNUP_WEBHOOK_URL
  if (!url) return
  await sendWebhook(url, { embeds: [{
    title: '🚫 Percobaan akun alt ditolak',
    color: 0xef4444,
    fields: [
      { name: 'Discord', value: `<@${id}> (\`${id}\`)`, inline: true },
      { name: 'Akun di perangkat ini', value: `[${owner}](https://${req.headers.host}/admin/user_info?u=${owner})`, inline: true },
    ],
    timestamp: new Date().toISOString(),
  }] }).catch((e) => console.error('notifikasi alt gagal', e.message))
}

// Akun baru otomatis untuk ID Discord yang belum tertaut. Tanpa password sampai pemiliknya membuat sendiri.
async function registerDiscord(req, me) {
  const ref = /(?:^|;\s*)dcref=([a-z0-9_]{3,20})/.exec(req.headers.cookie || '')?.[1]
  const invited = ref && (await db.get('u:' + ref)) ? { ref } : {}
  const base = String(me.username || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 15).padEnd(3, '_')
  for (let i = 0; i < 6; i++) {
    const name = i ? `${base}_${randomBytes(2).toString('hex')}` : base
    if (!USER_RE.test(name) || name === OWNER_USERNAME) continue
    const code = newPayCode()
    const user = { name, pass: await hashPassword(randomBytes(32).toString('hex')), noPass: true, created: Date.now(), roblox: null, premiumUntil: 0, code, discord: { id: me.id, at: Date.now() }, ...invited }
    if (!(await db.set('u:' + name, JSON.stringify(user), { nx: true }))) continue
    await db.set('code:' + code, name)
    await db.set('dc:' + me.id, name)
    await db.set('dcreg:' + me.id, name)
    await notifySignup(req, name, me.id)
    return user
  }
  throw new Error('gagal membuat username')
}

const go = (res, url) => { res.setHeader('Location', url); res.status(302).end() }
const secure = () => (process.env.VERCEL ? '; Secure' : '')
// Pesan dititipkan lewat cookie sebentar (bukan URL, supaya tidak bisa dipalsukan lewat tautan)
const flash = (res, name, value) => res.appendHeader('Set-Cookie', `${name}=${value}; Max-Age=60; Path=/; SameSite=Lax${secure()}`)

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
    // Kode ajakan teman dibawa melewati halaman Discord
    const ref = String(req.query.ref || '').toLowerCase()
    if (USER_RE.test(ref)) res.appendHeader('Set-Cookie', `dcref=${ref}; Max-Age=600; ${flags}`)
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
    let event = 'login-discord'
    if (user?.discord?.id !== me.id) {
      const why = await refusal(req, me)
      if (why?.alt) {
        res.appendHeader('Set-Cookie', `altinfo=${encodeURIComponent(JSON.stringify(why.alt))}; Max-Age=600; Path=/; SameSite=Lax${secure()}`)
        return go(res, '/ditolak')
      }
      if (why) {
        flash(res, 'blokir', encodeURIComponent(why))
        return go(res, '/akun')
      }
      const ipKey = 'signup:' + createHash('sha256').update(clientInfo(req).ip).digest('hex').slice(0, 16)
      if ((await db.incr(ipKey, 86400)) > SIGNUP_PER_IP) {
        flash(res, 'blokir', encodeURIComponent('Terlalu banyak akun dibuat dari jaringan ini. Coba lagi besok.'))
        return go(res, '/akun')
      }
      user = await registerDiscord(req, me)
      event = 'register'
      // Pengaman bila perangkat terikat ke akun lain di antara pemeriksaan dan pendaftaran
      if (!(await blockIfAlt(req, res, user))) await warnSimilar(req, user.name)
    }
    if (user.banned) {
      flash(res, 'banding', await appealToken(user))
      flash(res, 'blokir', encodeURIComponent(blockedText(user)))
      return go(res, '/akun')
    }
    const session = await createSession(res, user.name, user.sv || 0)
    await bindDevice(req, res, user.name)
    await recordLogin(req, user, session)
    await logActivity(event, user.name)
    go(res, '/akun')
  } catch (e) {
    console.error('login discord gagal', e.message)
    go(res, '/akun?discord=gagal')
  }
}
