import { defineConfig, loadEnv } from 'vite'
import user from './api/user.js'
import list from './api/list.js'
import recent from './api/recent.js'
import hit from './api/hit.js'
import stats from './api/stats.js'
import ip from './api/ip.js'
import img from './api/img.js'
import token from './api/token.js'
import auth from './api/auth.js'
import saweria from './api/saweria.js'
import users from './api/users.js'
import discord from './api/discord.js'
import { resolve } from 'node:path'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
// /admin -> /admin.html, /akun -> /akun.html (di Vercel ditangani cleanUrls di vercel.json)
const pages = { admin: '/admin.html', akun: '/akun.html', privasi: '/privasi.html', support: '/support.html', suspended: '/suspended.html' }
const adminRoute = (req, _res, next) => {
  req.url = req.url.replace(/^\/admin\/user_info\/?(?=\?|$)/, '/admin/user_info.html')
  const m = /^\/(admin|akun|privasi|support|suspended)\/?(\?|$)/.exec(req.url)
  if (m) req.url = pages[m[1]] + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '')
  next()
}

const devApi = {
  name: 'dev-api',
  configurePreviewServer(server) { server.middlewares.use(adminRoute) },
  configureServer(server) {
    server.middlewares.use(adminRoute)
    for (const [path, handler] of [['/api/user', user], ['/api/list', list], ['/api/recent', recent], ['/api/hit', hit], ['/api/stats', stats], ['/api/ip', ip], ['/api/img', img], ['/api/token', token], ['/api/auth', auth], ['/api/saweria', saweria], ['/api/users', users], ['/api/discord', discord]])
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
  for (const key of ['ROBLOX_API_KEY', 'UNIVERSE_ID', 'PLACE_ID', 'OWNER_KEY', 'API_SECRET', 'SAWERIA_USER', 'SAWERIA_STREAM_KEY', 'DISCORD_BOT_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'SIGNUP_WEBHOOK_URL', 'REDEEM_WEBHOOK_URL', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'ALERT_WEBHOOK_URL', 'BACKUP_WEBHOOK_URL', 'BACKUP_KEY', 'SUPPORT_WEBHOOK_URL', 'PREMIUM_WEBHOOK_URL', 'OWNER_USERNAME', 'BOT_SECRET'])
    process.env[key] ||= env[key] || ''
  return {
    plugins: [devApi],
    // Tiga halaman: situs publik, akun/profil, dan dashboard owner
    build: { rollupOptions: { input: { main: resolve('index.html'), admin: resolve('admin.html'), akun: resolve('akun.html'), privasi: resolve('privasi.html'), support: resolve('support.html'), suspended: resolve('suspended.html'), userInfo: resolve('admin/user_info.html') } } },
  }
})
