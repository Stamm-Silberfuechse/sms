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
