// What sms-api writes into its log about a request (#88, data protection): the method, the path without the query string (it can carry
// search texts, names or tokens) and the client address shortened to its network, IPv4 to /24 (last block 0), IPv6 to /48. Enough to see
// errors, load and a misbehaving network; not enough to tell who it was. No headers, no port, no body. The containers' logs are also
// capped in size (x-logging in compose.yaml), so they are overwritten continuously.

/** the client address without its host part: 203.0.113.7 -> 203.0.113.0, 2001:db8:1:2::5 -> 2001:db8:1::; '' when unknown */
export function shortenIp (ip) {
  if (typeof ip !== 'string' || ip === '') {
    return ''
  }
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  const v4 = mapped ? mapped[1] : ip
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    return v4.replace(/\.\d+$/, '.0')
  }
  if (!ip.includes(':')) {
    return ''
  }
  const [head, tail = ''] = ip.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === '' ? [] : tail.split(':')
  const groups = ip.includes('::') ? [...left, ...Array.from({ length: 8 - left.length - right.length }, () => '0'), ...right] : left
  return `${groups.slice(0, 3).map(g => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':')}::`
}

/** Fastify's request serializer, replacing the default one (which logs the full address and port) */
export function serializeRequest (req) {
  return { method: req.method, url: String(req.url ?? '').split('?', 1)[0], client: shortenIp(req.ip) }
}

export const loggerOptions = level => ({ level, serializers: { req: serializeRequest } })
