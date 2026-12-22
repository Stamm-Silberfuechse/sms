// Runtime configuration, read from /config.json before the app starts. The deployment writes that
// file (deploy/build-frontend.sh), so one build works for every installation.

export interface RuntimeConfig {
  /** short platform name, shown in the app bar and on the login page */
  title: string
  oidc: {
    /** Authentik provider issuer, e.g. https://auth.example.org/application/o/sms/ */
    issuer: string
    clientId: string
  }
  supabase: {
    /** origin that serves /rest/v1, /storage/v1, /realtime/v1 (usually the app's own) */
    url: string
    anonKey: string
  }
  /** which installation this is, e.g. { name: 'sms-dev', stage: 'development' } */
  deployment?: {
    name?: string
    stage?: 'development' | 'beta' | 'staging' | 'production'
  }
  /** sign-in with Google through Authentik (#42): the source's slug and the Authentik application to return to */
  google?: {
    source: string
    application: string
  }
  /** look before an organization is known (login page) */
  branding?: {
    primary?: string
    primaryDark?: string
    logo?: string
  }
}

let config: RuntimeConfig | null = null

export async function loadConfig (): Promise<RuntimeConfig> {
  const res = await fetch('/config.json', { cache: 'no-store' })
  if (!res.ok) {
    throw new Error(`config.json fehlt (${res.status})`)
  }
  config = await res.json() as RuntimeConfig
  return config
}

export function useConfig (): RuntimeConfig {
  if (!config) {
    throw new Error('loadConfig() must run before the app starts')
  }
  return config
}

/**
 * The address that starts "Mit Google" at Authentik (#42), or null when it isn't set up. Signed in at Authentik, it links the
 * Google account to that login; otherwise it signs in a linked account or registers a new one (waiting for approval). Authentik
 * only follows relative `next` addresses, so it returns through its own launch page of the application.
 */
export function googleUrl (cfg: Pick<RuntimeConfig, 'oidc' | 'google'>): string | null {
  if (!cfg.google?.source) {
    return null
  }
  const origin = new URL(cfg.oidc.issuer).origin
  const next = `/application/launch/${encodeURIComponent(cfg.google.application)}/`
  return `${origin}/source/oauth/login/${encodeURIComponent(cfg.google.source)}/?next=${encodeURIComponent(next)}`
}
