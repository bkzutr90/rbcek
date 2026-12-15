import { defineConfig, loadEnv } from 'vite'
import user from './api/user.js'
import list from './api/list.js'
import recent from './api/recent.js'
import hit from './api/hit.js'
import stats from './api/stats.js'
import ip from './api/ip.js'
import img from './api/img.js'
import token from './api/token.js'
import { resolve } from 'node:path'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
// /admin -> /admin.html (di Vercel ditangani cleanUrls di vercel.json)
const adminRoute = (req, _res, next) => {
  if (/^\/admin\/?(\?|$)/.test(req.url)) req.url = '/admin.html' + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '')
  next()
}

const devApi = {
  name: 'dev-api',
  configurePreviewServer(server) { server.middlewares.use(adminRoute) },
  configureServer(server) {
    // /admin -> admin.html (di Vercel ditangani cleanUrls di vercel.json)
    server.middlewares.use((req, _res, next) => {
      if (/^\/admin(\?|$)/.test(req.url)) req.url = req.url.replace('/admin', '/admin.html')
      next()
    })
    server.middlewares.use(adminRoute)
    for (const [path, handler] of [['/api/user', user], ['/api/list', list], ['/api/recent', recent], ['/api/hit', hit], ['/api/stats', stats], ['/api/ip', ip], ['/api/img', img], ['/api/token', token]])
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
  for (const key of ['ROBLOX_API_KEY', 'UNIVERSE_ID', 'PLACE_ID', 'OWNER_KEY', 'API_SECRET'])
    process.env[key] ||= env[key] || ''
  return {
    plugins: [devApi],
    // Dua halaman: situs publik dan dashboard owner
    build: { rollupOptions: { input: { main: resolve('index.html'), admin: resolve('admin.html') } } },
  }
})
