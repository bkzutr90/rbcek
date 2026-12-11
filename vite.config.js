import { defineConfig } from 'vite'
import handler from './api/user.js'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
const devApi = {
  name: 'dev-api',
  configureServer(server) {
    server.middlewares.use('/api/user', (req, res) => {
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

export default defineConfig({ plugins: [devApi] })
