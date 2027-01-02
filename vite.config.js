import { defineConfig, loadEnv } from 'vite'
import user from './api/user.js'
import list from './api/list.js'
import recent from './api/_h_recent.js'
import hit from './api/_h_hit.js'
import stats from './api/stats.js'
import ip from './api/ip.js'
import img from './api/_h_img.js'
import token from './api/_h_token.js'
import auth from './api/auth.js'
import tako from './api/tako.js'
import users from './api/users.js'
import discord from './api/discord.js'
import v1 from './api/_apikey.js'
import info from './api/_h_info.js'
import { resolve } from 'node:path'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
// /admin -> /admin.html, /akun -> /akun.html (di Vercel ditangani cleanUrls di vercel.json)
const pages = { admin: '/admin.html', akun: '/akun.html', privasi: '/privasi.html', support: '/support.html', jasa: '/jasa.html', docs: '/docs.html', suspended: '/suspended.html', ditolak: '/ditolak.html', reset: '/reset.html', tiket: '/tiket.html' }
const adminRoute = (req, _res, next) => {
  req.url = req.url.replace(/^\/admin\/user_info\/?(?=\?|$)/, '/admin/user_info.html')
  const m = /^\/(admin|akun|privasi|support|jasa|docs|suspended|ditolak|reset|tiket)\/?(\?|$)/.exec(req.url)
  if (m) req.url = pages[m[1]] + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '')
  next()
}

const devApi = {
  name: 'dev-api',
  configurePreviewServer(server) { server.middlewares.use(adminRoute) },
  configureServer(server) {
    server.middlewares.use(adminRoute)
    for (const [path, handler] of [['/api/user', user], ['/api/list', list], ['/api/recent', recent], ['/api/hit', hit], ['/api/stats', stats], ['/api/ip', ip], ['/api/img', img], ['/api/token', token], ['/api/auth', auth], ['/api/tako', tako], ['/api/users', users], ['/api/discord', discord], ['/api/v1/cek', v1], ['/api/info', info]])
    server.middlewares.use(path, (req, res) => {
      req.query = Object.fromEntries(new URL(req.url, 'http://x').searchParams)
      res.status = (c) => ((res.statusCode = c), res)
      res.json = (d) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(d))
      }
      handler(req, res)
    })
  },
}

export default defineConfig(({ mode }) => {
  // Membaca .env agar kunci Open Cloud tersedia untuk api/ saat dev
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of ['ROBLOX_API_KEY', 'UNIVERSE_ID', 'PLACE_ID', 'OWNER_KEY', 'API_SECRET', 'TAKO_API_KEY', 'TAKO_USERNAME', 'DISCORD_BOT_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_MIN_AGE_DAYS', 'SIGNUP_WEBHOOK_URL', 'REDEEM_WEBHOOK_URL', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'ALERT_WEBHOOK_URL', 'BACKUP_WEBHOOK_URL', 'BACKUP_KEY', 'SUPPORT_WEBHOOK_URL', 'PREMIUM_WEBHOOK_URL', 'OWNER_USERNAME', 'BOT_SECRET', 'DISCORD_INFO_CHANNEL_ID'])
    process.env[key] ||= env[key] || ''
  return {
    plugins: [devApi],
    // Tiga halaman: situs publik, akun/profil, dan dashboard owner
    build: { rollupOptions: { input: { main: resolve('index.html'), admin: resolve('admin.html'), akun: resolve('akun.html'), privasi: resolve('privasi.html'), support: resolve('support.html'), jasa: resolve('jasa.html'), docs: resolve('docs.html'), suspended: resolve('suspended.html'), ditolak: resolve('ditolak.html'), reset: resolve('reset.html'), tiket: resolve('tiket.html'), userInfo: resolve('admin/user_info.html') } } },
  }
})
