import type { ListRow, PersonData } from './lists'
// Reading the rows of a list: all members of the organization, with everything the columns need. Row-level security
// decides what comes back. Health and bank data are encrypted: they come from sms-api, and only when a column needs them.
import { supabase } from '@/plugins/supabase'
import { loadSensitive, type SensitiveSection } from './sensitive'

const PERSON = `id, first_name, last_name, nickname, birthday, email, phone, mobile, status, member_no, member_since, member_until,
  photo_path, photo_consent, photo_consent_social, photo_consent_print, custom, group_memberships(group_id, function),
  household_members(role, household:households(name, street, zip, city, phone, email,
    household_members(role, person:persons(id, first_name, last_name, email, phone, mobile)))),
  emergency_contacts(name, relation, phone, email, sort), person_awards(stage, awarded_on)`

/** what a list needs of the encrypted data */
export interface ListNeeds { sections: SensitiveSection[], purpose: string }

/** the column keys decide: health.*, bank.* */
export function needsOf (keys: string[], purpose: string): ListNeeds {
  return { sections: (['health', 'bank'] as const).filter(s => keys.some(k => k.startsWith(`${s}.`))), purpose }
}

/** every member the viewer may see, with the encrypted sections the columns need */
export async function loadMembers (orgId: string, needs: ListNeeds): Promise<ListRow[]> {
  const { data, error } = await supabase.from('persons').select(PERSON).eq('organization_id', orgId).limit(5000)
  if (error) {
    throw error
  }
  const persons = data as unknown as PersonData[]
  const sensitive = needs.sections.length > 0
    ? await loadSensitive(orgId, { ids: persons.map(p => p.id), sections: needs.sections, purpose: needs.purpose })
    : {}
  for (const p of persons) {
    p.person_details = Object.entries(sensitive[p.id] ?? {}).map(([section, data]) => ({ section, data: data ?? {} }))
  }
  return persons.map(person => ({ id: person.id, person }))
}
