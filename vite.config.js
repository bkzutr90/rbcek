import { defineConfig, loadEnv } from 'vite'
import user from './api/user.js'
import list from './api/list.js'
import recent from './api/recent.js'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
const devApi = {
  name: 'dev-api',
  configureServer(server) {
    for (const [path, handler] of [['/api/user', user], ['/api/list', list], ['/api/recent', recent]])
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
  for (const key of ['ROBLOX_API_KEY', 'UNIVERSE_ID', 'PLACE_ID'])
    process.env[key] ||= env[key] || ''
  return { plugins: [devApi] }
})
