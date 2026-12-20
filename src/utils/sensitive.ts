// Health and bank data, and diet/allergies/answers of registrations, are stored encrypted (docs/privacy.md). The app
// reads and writes them only through sms-api, which decrypts what row-level security lets the user see and logs it.
import { api } from './api'

export type SensitiveSection = 'health' | 'bank'
export const SENSITIVE_SECTIONS: SensitiveSection[] = ['health', 'bank']

export interface SensitiveValues { health?: Record<string, unknown>, bank?: Record<string, unknown> }
export interface RegistrationSecrets { diet: string | null, allergies: string | null, answers: Record<string, unknown> }

/** health/bank data of persons (all the user may see when ids is omitted), by person id */
export async function loadSensitive (orgId: string, opts: { ids?: string[], sections?: SensitiveSection[], purpose: string }): Promise<Record<string, SensitiveValues>> {
  const result: Record<string, SensitiveValues> = {}
  const ids = opts.ids
  if (ids && ids.length === 0) {
    return result
  }
  // big lists in parts, so a request stays small
  const parts = ids ? Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) => ids.slice(i * 1000, i * 1000 + 1000)) : [undefined]
  for (const part of parts) {
    const res = await api<{ persons: Record<string, SensitiveValues> }>('/sensitive/persons', {
      method: 'POST',
      body: JSON.stringify({ org: orgId, ids: part, sections: opts.sections, purpose: opts.purpose }),
    })
    Object.assign(result, res.persons)
  }
  return result
}

/** saves a section (only configured fields count); returns what is stored now */
export async function saveSensitive (personId: string, section: SensitiveSection, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await api<{ data: Record<string, unknown> }>(`/sensitive/persons/${personId}/${section}`, {
    method: 'PUT', body: JSON.stringify({ data }),
  })
  return res.data
}

/** diet, allergies and answers of an event's registrations, by registration id */
export async function loadRegistrationSecrets (eventId: string, purpose: string): Promise<Record<string, RegistrationSecrets>> {
  const res = await api<{ registrations: Record<string, RegistrationSecrets> }>('/sensitive/registrations', {
    method: 'POST', body: JSON.stringify({ event: eventId, purpose }),
  })
  return res.registrations
}

/** an export containing health or bank data goes into the activity log */
export async function logSensitiveExport (orgId: string, sections: SensitiveSection[], info: { purpose: string, rows: number, format: string }): Promise<void> {
  if (sections.length > 0) {
    await api('/sensitive/exported', { method: 'POST', body: JSON.stringify({ org: orgId, sections, ...info }) })
  }
}

/** which sensitive sections a set of list columns (or filter fields) touches */
export function sectionsOf (keys: string[]): SensitiveSection[] {
  return SENSITIVE_SECTIONS.filter(s => keys.some(k => k.startsWith(`${s}.`)))
}
