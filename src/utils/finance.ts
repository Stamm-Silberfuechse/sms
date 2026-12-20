// Finances: downloads of SEPA files.
import { apiDownload } from './api'

export function downloadSepa (org: string, id: string) {
  return apiDownload(`/finance/sepa/${id}/xml?org=${org}`, 'sepa.xml')
}
