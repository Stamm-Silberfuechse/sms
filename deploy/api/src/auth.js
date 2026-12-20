// Every request carries the user's Authentik access token, the same one PostgREST sees. We verify
// it against Authentik's keys and hand its claims to the database (see db.js), so the database's
// access rules decide what this user may do here too.
import { createRemoteJWKSet, jwtVerify } from 'jose'

export function createVerifier ({ issuer, clientId }) {
  let jwks
  async function keys () {
    if (!jwks) {
      const res = await fetch(new URL('.well-known/openid-configuration', issuer.endsWith('/') ? issuer : `${issuer}/`))
      if (!res.ok) {
        throw new Error(`OIDC discovery failed: ${res.status}`)
      }
      jwks = createRemoteJWKSet(new URL((await res.json()).jwks_uri))
    }
    return jwks
  }

  /** claims of a valid token, or null */
  return async function verify (authorization) {
    const token = /^Bearer (.+)$/i.exec(authorization ?? '')?.[1]
    if (!token) {
      return null
    }
    try {
      const { payload } = await jwtVerify(token, await keys(), { issuer, audience: clientId })
      return payload.role === 'authenticated' && payload.sub ? payload : null
    } catch {
      return null
    }
  }
}
