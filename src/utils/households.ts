// Household lists: the row shape of the Haushalte tab and its search.
import type { HouseholdRole } from '@/types/db'
import { matchesQuery } from './search'

export interface HouseholdRow {
  id: string
  organization_id: string
  name: string
  street: string
  zip: string
  city: string
  phone: string
  email: string
  household_members: Array<{ role: HouseholdRole, person: { id: string, first_name: string, last_name: string } | null }>
  household_logins: Array<{ count: number }>
}

export const ROLE_LABELS: Record<HouseholdRole, string> = { guardian: 'Erziehungsberechtigt', child: 'Kind', adult: 'Erwachsen' }

/** the members of one role (persons hidden by access rules are left out) */
export function membersOf (h: Pick<HouseholdRow, 'household_members'>, role: HouseholdRole) {
  return h.household_members.flatMap(m => m.person && m.role === role ? [m.person] : [])
}

export function addressOf (h: Pick<HouseholdRow, 'street' | 'zip' | 'city'>): string {
  return [h.street, [h.zip, h.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

/** household name, member names and city */
export function matchesHousehold (h: HouseholdRow, query: string): boolean {
  return matchesQuery(query, [h.name, h.city, h.zip, h.street, ...h.household_members.map(m => m.person ? `${m.person.first_name} ${m.person.last_name}` : '')])
}
