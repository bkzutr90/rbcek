import { defineConfig } from 'vite'
import user from './api/user.js'
import list from './api/list.js'

// Menjalankan /api/user saat `npm run dev` (di Vercel otomatis jadi function)
const devApi = {
  name: 'dev-api',
  configureServer(server) {
    for (const [path, handler] of [['/api/user', user], ['/api/list', list]])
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

export default defineConfig({ plugins: [devApi] })
