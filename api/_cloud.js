// Mengambil daftar teman lewat Open Cloud Luau Execution (tanpa cookie)
const BASE = 'https://apis.roblox.com/cloud/v2/'
const cache = new Map()

export const cloudReady = () =>
  Boolean(process.env.ROBLOX_API_KEY && process.env.UNIVERSE_ID && process.env.PLACE_ID)

const fail = (friendly) => Object.assign(new Error(friendly), { friendly })

async function call(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    headers: { 'x-api-key': process.env.ROBLOX_API_KEY, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(7000),
  })
  if (r.ok) return r.json()
  console.error('Open Cloud', r.status, await r.text())
  if (r.status === 429) throw fail('Batas Open Cloud tercapai. Coba lagi sekitar 1 menit.')
  if ([401, 403].includes(r.status)) throw fail('API key ditolak. Cek izin luau-execution dan pembatasan IP.')
  if (r.status === 404) throw fail('UNIVERSE_ID atau PLACE_ID salah.')
  throw fail(`Open Cloud gagal (HTTP ${r.status}).`)
}

// userId sudah dipastikan hanya angka oleh pemanggil
const script = (userId) => `
local pages = game:GetService("Players"):GetFriendsAsync(${userId})
local list = {}
while true do
  for _, f in pages:GetCurrentPage() do
    table.insert(list, { id = f.Id, name = f.Username, displayName = f.DisplayName })
  end
  if pages.IsFinished then break end
  pages:AdvanceToNextPageAsync()
end
return list
`

export async function cloudFriends(userId, { fresh = false } = {}) {
  const hit = cache.get(userId)
  if (!fresh && hit && Date.now() - hit.time < 300000) return hit.list

  const { UNIVERSE_ID, PLACE_ID } = process.env
  let task = await call(`${BASE}universes/${UNIVERSE_ID}/places/${PLACE_ID}/luau-execution-session-tasks`, {
    method: 'POST',
    body: JSON.stringify({ script: script(userId), timeout: '30s' }),
  })
  const end = Date.now() + 30000
  while (['QUEUED', 'PROCESSING', 'STATE_UNSPECIFIED', undefined].includes(task.state)) {
    if (Date.now() > end) throw fail('Roblox terlalu lama memproses. Coba lagi.')
    await new Promise((r) => setTimeout(r, 1500))
    task = await call(BASE + task.path)
  }
  if (task.state !== 'COMPLETE') {
    console.error('Task gagal', task.error)
    throw fail(`Script gagal: ${task.error?.message ?? task.state}`)
  }
  // Tabel Luau kosong bisa kembali sebagai objek, bukan array
  const result = task.output?.results?.[0]
  const list = Array.isArray(result) ? result : []
  cache.set(userId, { time: Date.now(), list })
  return list
}
