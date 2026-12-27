// What the installation tells without a login (#89): the organization's name, the privacy contact and the addresses of its privacy notice
// and imprint (Verwaltung → Datenschutz), when the installation has exactly one organization. For pages before sign-in (Anmeldung,
// Registrieren, Passwort vergessen) and for a login that belongs to no organization yet. Fetched once per page load, without a token.
import { ref } from 'vue'

export interface PublicInfo {
  organization: string | null
  contact: string | null
  privacy_url: string | null
  imprint_url: string | null
}

const info = ref<PublicInfo>({ organization: null, contact: null, privacy_url: null, imprint_url: null })
let loading: Promise<void> | null = null

export function usePublicInfo () {
  loading ??= fetch('/api/public/info')
    .then(res => (res.ok ? res.json() : null))
    .then((data: Partial<PublicInfo> | null) => {
      if (data) {
        info.value = { ...info.value, ...data }
      }
    })
    .catch(() => {
      loading = null
    })
  return info
}
