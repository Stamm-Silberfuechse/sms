// Address and place search for event locations and household addresses (OpenStreetMap data via
// Photon, which allows search-as-you-type). Answers are cached; every user has a small budget.
//   GET /api/geo/search?q=&lat=&lon=    suggestions, near lat/lon when given
//   GET /api/public/tiles/:z/:x/:y.png  map tiles, fetched by the server so no visitor's address reaches OpenStreetMap
import { HttpError } from '../errors.js'

const CACHE_SIZE = 2000
const CACHE_TTL = 24 * 3600 * 1000
const PER_MINUTE = 60
// the public service is sometimes slow: wait a while, and don't retry a failed query for a moment
const TIMEOUT = 12_000
const FAILURE_TTL = 30_000

/** one Photon feature -> what the app shows and stores */
export function toPlace (feature) {
  const p = feature.properties ?? {}
  const [lon, lat] = feature.geometry?.coordinates ?? []
  const street = [p.street, p.housenumber].filter(Boolean).join(' ')
  const city = p.city ?? p.town ?? p.village ?? ''
  const area = ['city', 'district', 'locality', 'county', 'state', 'country'].includes(p.type)
  // a named place (a scout hut, a campsite) keeps its name in front of the address
  const named = p.name && p.type !== 'street' && !area && p.name !== street ? p.name : ''
  const town = [p.postcode, city || (area ? p.name : '')].filter(Boolean).join(' ')
  const abroad = p.countrycode && p.countrycode !== 'DE' ? p.country : ''
  const label = [named, street || (p.type === 'street' ? p.name : ''), town, area && !town ? p.state : '', abroad]
    .filter((part, i, all) => part && all.indexOf(part) === i)
    .join(', ')
  return {
    label,
    name: named,
    street: street || (p.type === 'street' ? p.name ?? '' : ''),
    zip: p.postcode ?? '',
    city,
    country: p.countrycode ?? '',
    lat,
    lon,
  }
}

const TILE_CACHE = 600
const TILE_TTL = 7 * 24 * 3600 * 1000

export default async function geo (app, {
  geocoderUrl = 'https://photon.komoot.io', tileUrl = 'https://tile.openstreetmap.org', userAgent, fetchImpl = fetch,
}) {
  const tiles = new Map()

  app.get('/api/public/tiles/:z/:x/:file', async (req, reply) => {
    const z = Number(req.params.z)
    const x = Number(req.params.x)
    const y = Number(/^(\d+)\.png$/.exec(req.params.file)?.[1])
    if (![z, x, y].every(n => Number.isInteger(n)) || z < 0 || z > 19 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
      throw new HttpError(404, 'Diese Kachel gibt es nicht.')
    }
    const key = `${z}/${x}/${y}`
    let hit = tiles.get(key)
    if (!hit || Date.now() - hit.at > TILE_TTL) {
      let res
      try {
        res = await fetchImpl(`${tileUrl}/${key}.png`, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(TIMEOUT) })
      } catch {
        res = null
      }
      if (!res?.ok) {
        throw new HttpError(502, 'Die Karte ist gerade nicht erreichbar.')
      }
      hit = { at: Date.now(), body: Buffer.from(await res.arrayBuffer()) }
      tiles.delete(key)
      tiles.set(key, hit)
      if (tiles.size > TILE_CACHE) {
        tiles.delete(tiles.keys().next().value)
      }
    }
    return reply.header('content-type', 'image/png').header('cache-control', 'public, max-age=604800').send(hit.body)
  })

  const cache = new Map()
  const budget = new Map()
  const failed = new Map()

  function spend (user) {
    const now = Date.now()
    const recent = (budget.get(user) ?? []).filter(t => now - t < 60_000)
    if (recent.length >= PER_MINUTE) {
      throw new HttpError(429, 'Zu viele Suchanfragen. Bitte kurz warten.')
    }
    recent.push(now)
    budget.set(user, recent)
  }

  app.get('/api/geo/search', async req => {
    const q = String(req.query.q ?? '').trim().replace(/\s+/g, ' ')
    if (q.length < 3 || q.length > 200) {
      return []
    }
    const lat = Number(req.query.lat)
    const lon = Number(req.query.lon)
    const near = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    const key = `${q.toLowerCase()}|${near ? `${lat.toFixed(1)},${lon.toFixed(1)}` : ''}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_TTL) {
      return hit.places
    }
    if (Date.now() - (failed.get(key) ?? 0) < FAILURE_TTL) {
      throw new HttpError(502, 'Die Adresssuche ist gerade nicht erreichbar.')
    }
    spend(req.claims.sub)

    const url = new URL('/api/', geocoderUrl)
    url.searchParams.set('q', q)
    url.searchParams.set('lang', 'de')
    url.searchParams.set('limit', '7')
    if (near) {
      url.searchParams.set('lat', lat.toFixed(4))
      url.searchParams.set('lon', lon.toFixed(4))
    }
    let res
    try {
      res = await fetchImpl(url, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(TIMEOUT) })
    } catch {
      failed.set(key, Date.now())
      throw new HttpError(502, 'Die Adresssuche ist gerade nicht erreichbar.')
    }
    if (!res.ok) {
      failed.set(key, Date.now())
      throw new HttpError(502, 'Die Adresssuche ist gerade nicht erreichbar.')
    }
    const body = await res.json()
    const seen = new Set()
    const places = (body.features ?? []).map(feature => toPlace(feature)).filter(p => {
      if (!p.label || !Number.isFinite(p.lat) || seen.has(p.label)) {
        return false
      }
      seen.add(p.label)
      return true
    })

    cache.set(key, { at: Date.now(), places })
    if (cache.size > CACHE_SIZE) {
      cache.delete(cache.keys().next().value)
    }
    return places
  })
}
