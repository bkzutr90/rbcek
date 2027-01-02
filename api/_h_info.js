// Widget "Fitur Baru": membaca channel info Discord (boleh private) lewat bot.
// Yang tampil di website HANYA pesan yang baris pertamanya diawali "Fitur Baru".
const AWALAN = /^fitur baru/i
const TTL = 5 * 60e3
let cache = { at: 0, items: [] }

// Buang mention, link, emoji kustom, dan tanda markdown sebelum dipublikasikan
const bersih = (s) => String(s || '')
  .replace(/<a?:\w+:\d+>|<(?:@[!&]?|#)\d+>|@(?:everyone|here)/g, '')
  .replace(/\[([^\]]*)\]\(<?https?:[^)]*\)/g, '$1')
  .replace(/<?https?:\/\/\S+/g, '')
  .replace(/\*\*|__|~~|`|^#{1,3} /gm, '')
  .trim()

export function ambil(msg) {
  const e = msg.embeds?.[0] || {}
  const teks = bersih([msg.content, e.title, e.description].filter(Boolean).join('\n'))
  const [title, ...isi] = teks.split('\n')
  if (!AWALAN.test(title)) return null
  return { title: title.slice(0, 100), text: isi.join('\n').trim().slice(0, 500), at: msg.timestamp }
}

export default async function handler(req, res) {
  const token = process.env.DISCORD_BOT_TOKEN, channel = process.env.DISCORD_INFO_CHANNEL_ID
  if (token && channel && Date.now() - cache.at > TTL) {
    cache.at = Date.now()
    try {
      const r = await fetch(`https://discord.com/api/v10/channels/${channel}/messages?limit=50`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(5000) })
      if (!r.ok) throw new Error('discord ' + r.status)
      cache.items = (await r.json()).map(ambil).filter(Boolean).slice(0, 3)
    } catch (e) { console.error('info fitur gagal', e.message) }
  }
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')
  res.status(200).json({ items: cache.items })
}
