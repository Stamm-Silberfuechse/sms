// Sliding-window counters in memory for public forms (#249).
// - IPv6 addresses count per /64 (a client gets that whole range, so a new address per request gains nothing)
// - counters are never wiped as a whole: expired ones go first, then the oldest keys; a flood of new keys can't reset anyone's count

/** key of a client: IPv4 as is, IPv6 reduced to its /64 */
export function clientKey (ip) {
  const address = String(ip ?? '').replace(/^::ffff:/i, '')
  if (!address.includes(':')) {
    return address
  }
  const [head, tail = ''] = address.split('::')
  const front = head === '' ? [] : head.split(':')
  const back = tail === '' ? [] : tail.split(':')
  const groups = address.includes('::') ? [...front, ...Array.from({ length: Math.max(0, 8 - front.length - back.length) }, () => '0'), ...back] : front
  return `${groups.slice(0, 4).map(g => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`
}

export function createLimiter ({ windowMs, maxKeys = 20_000, now = () => Date.now() }) {
  const hits = new Map()
  function prune () {
    const t = now()
    for (const [key, times] of hits) {
      if (times.every(x => t - x >= windowMs)) {
        hits.delete(key)
      }
    }
    // still too many (a flood within the window): drop the oldest keys, not everything
    for (const key of hits.keys()) {
      if (hits.size <= maxKeys) {
        break
      }
      hits.delete(key)
    }
  }
  return {
    /** counts one more hit; false when `max` hits within the window are already there */
    hit (key, max) {
      const t = now()
      const times = (hits.get(key) ?? []).filter(x => t - x < windowMs)
      if (times.length >= max) {
        hits.set(key, times)
        return false
      }
      times.push(t)
      hits.delete(key)
      hits.set(key, times)
      if (hits.size > maxKeys) {
        prune()
      }
      return true
    },
    get size () {
      return hits.size
    },
  }
}
