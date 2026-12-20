// Member lists: the column catalog and rows built from the database. A list is only the saved choice and order of columns
// of the member table (always members). Rows are read with the viewer's own access: what row-level security hides
// (e.g. health data of other groups) stays empty.
import type { AwardStage, AwardTrack, FieldDefinition, Group, Permission, PersonStatus } from '@/types/db'
import { format, parseISO } from 'date-fns'
import { STATUS_LABELS } from '@/types/db'
import { age } from './format'

export type CellValue = string | number | boolean | null

export interface MemberList {
  id: string
  organization_id: string
  name: string
  /** column keys in the order they are shown */
  columns: string[]
  shared: boolean
  created_by: string | null
  created_at: string
  updated_at: string | null
}

export interface PersonData {
  id: string
  first_name: string
  last_name: string
  nickname: string | null
  birthday: string | null
  email: string | null
  phone: string | null
  mobile: string | null
  status: PersonStatus
  member_no: number | null
  member_since: string | null
  member_until: string | null
  photo_path?: string | null
  photo_consent: boolean | null
  photo_consent_social?: boolean | null
  photo_consent_print?: boolean | null
  custom: Record<string, unknown> | null
  group_memberships: Array<{ group_id: string, function: string }>
  household_members: Array<{
    role: string
    household: {
      name: string
      street: string | null
      zip: string | null
      city: string | null
      phone: string | null
      email: string | null
      household_members: Array<{ role: string, person: { id: string, first_name: string, last_name: string, email: string | null, phone: string | null, mobile: string | null } | null }>
    } | null
  }>
  person_details: Array<{ section: string, data: Record<string, unknown> }>
  emergency_contacts: Array<{ name: string, relation: string | null, phone: string | null, email: string | null, sort: number }>
  person_awards: Array<{ stage: string, awarded_on: string }>
}

/** one line of a list: a member */
export interface ListRow { id: string, person: PersonData }

export interface ColumnContext {
  fields: FieldDefinition[]
  groups: Map<string, Pick<Group, 'name'>>
  stages: AwardStage[]
  tracks: Map<string, AwardTrack>
}

export interface ColumnDef {
  key: string
  label: string
  group: string
  type: 'text' | 'date' | 'number' | 'boolean'
  value: (row: ListRow) => CellValue
}

const join = (list: Array<string | null | undefined>, sep = ', ') => list.filter(Boolean).join(sep) || null

function details (p: PersonData | null, section: string): Record<string, unknown> {
  return p?.person_details.find(d => d.section === section)?.data ?? {}
}

function guardians (p: PersonData | null) {
  if (!p) {
    return []
  }
  const seen = new Set<string>()
  return p.household_members.flatMap(m => m.household?.household_members ?? [])
    .filter(m => m.role === 'guardian' && m.person && m.person.id !== p.id && !seen.has(m.person.id) && seen.add(m.person.id))
    .map(m => m.person!)
}

function home (p: PersonData | null) {
  return p?.household_members.find(m => m.household)?.household ?? null
}

const isEmpty = (v: unknown) => [null, undefined, ''].includes(v as null)

const TYPE_OF_FIELD: Record<string, ColumnDef['type']> = { boolean: 'boolean', date: 'date', number: 'number' }
const columnType = (f: FieldDefinition): ColumnDef['type'] => TYPE_OF_FIELD[f.type] ?? 'text'

function fieldValue (def: FieldDefinition, raw: unknown): CellValue {
  if (isEmpty(raw)) {
    return null
  }
  if (def.type === 'boolean') {
    return raw === true || raw === 'true'
  }
  if (def.type === 'number') {
    return Number(raw)
  }
  return String(raw)
}

/** every column a list can have, for this organization */
export function columnCatalog (ctx: ColumnContext): ColumnDef[] {
  const name = (r: ListRow, k: 'first_name' | 'last_name') => r.person[k]
  const birthday = (r: ListRow) => r.person.birthday
  const cols: ColumnDef[] = [
    { key: 'first_name', label: 'Vorname', group: 'Person', type: 'text', value: r => name(r, 'first_name') },
    { key: 'last_name', label: 'Nachname', group: 'Person', type: 'text', value: r => name(r, 'last_name') },
    { key: 'nickname', label: 'Fahrtenname', group: 'Person', type: 'text', value: r => r.person?.nickname ?? null },
    { key: 'birthday', label: 'Geburtstag', group: 'Person', type: 'date', value: r => birthday(r) },
    { key: 'age', label: 'Alter', group: 'Person', type: 'number', value: r => age(birthday(r)) },
    { key: 'email', label: 'E-Mail', group: 'Person', type: 'text', value: r => r.person?.email ?? null },
    { key: 'phone', label: 'Telefon', group: 'Person', type: 'text', value: r => r.person?.phone ?? null },
    { key: 'mobile', label: 'Mobil', group: 'Person', type: 'text', value: r => r.person?.mobile ?? null },
    { key: 'status', label: 'Status', group: 'Person', type: 'text', value: r => STATUS_LABELS[r.person.status]?.label ?? r.person.status },
    { key: 'member_no', label: 'Mitgliedsnummer', group: 'Person', type: 'number', value: r => r.person?.member_no ?? null },
    { key: 'member_since', label: 'Mitglied seit', group: 'Person', type: 'date', value: r => r.person?.member_since ?? null },
    { key: 'member_until', label: 'Mitglied bis', group: 'Person', type: 'date', value: r => r.person?.member_until ?? null },
    { key: 'photo_consent', label: 'Fotoerlaubnis: Website', group: 'Person', type: 'boolean', value: r => r.person?.photo_consent ?? null },
    { key: 'photo_consent_social', label: 'Fotoerlaubnis: Social Media', group: 'Person', type: 'boolean', value: r => r.person?.photo_consent_social ?? null },
    { key: 'photo_consent_print', label: 'Fotoerlaubnis: Print', group: 'Person', type: 'boolean', value: r => r.person?.photo_consent_print ?? null },
    ...ctx.fields.filter(f => f.section === 'general' && f.active).map(f => ({
      key: `custom.${f.key}`, label: f.label, group: 'Person', type: columnType(f),
      value: (r: ListRow) => fieldValue(f, r.person?.custom?.[f.key]),
    })),

    { key: 'groups', label: 'Gruppen', group: 'Gruppen', type: 'text', value: r => join((r.person?.group_memberships ?? []).map(m => ctx.groups.get(m.group_id)?.name)) },
    { key: 'leads', label: 'Leitet', group: 'Gruppen', type: 'text', value: r => join((r.person?.group_memberships ?? []).filter(m => m.function === 'leader').map(m => ctx.groups.get(m.group_id)?.name)) },

    { key: 'household', label: 'Haushalt', group: 'Haushalt und Eltern', type: 'text', value: r => home(r.person)?.name ?? null },
    { key: 'address', label: 'Adresse', group: 'Haushalt und Eltern', type: 'text', value: r => {
      const h = home(r.person)
      return h ? join([h.street, join([h.zip, h.city], ' ')]) : null
    } },
    { key: 'street', label: 'Straße', group: 'Haushalt und Eltern', type: 'text', value: r => home(r.person)?.street ?? null },
    { key: 'zip', label: 'PLZ', group: 'Haushalt und Eltern', type: 'text', value: r => home(r.person)?.zip ?? null },
    { key: 'city', label: 'Ort', group: 'Haushalt und Eltern', type: 'text', value: r => home(r.person)?.city ?? null },
    { key: 'household_phone', label: 'Telefon (Haushalt)', group: 'Haushalt und Eltern', type: 'text', value: r => home(r.person)?.phone ?? null },
    { key: 'guardians', label: 'Eltern', group: 'Haushalt und Eltern', type: 'text', value: r => join(guardians(r.person).map(g => `${g.first_name} ${g.last_name}`)) },
    { key: 'guardian_phones', label: 'Telefon der Eltern', group: 'Haushalt und Eltern', type: 'text', value: r => join(guardians(r.person).map(g => g.mobile || g.phone ? `${g.first_name}: ${join([g.mobile, g.phone], ' / ')}` : null)) },
    { key: 'guardian_emails', label: 'E-Mail der Eltern', group: 'Haushalt und Eltern', type: 'text', value: r => join(guardians(r.person).map(g => g.email)) },

    { key: 'emergency', label: 'Notfallkontakte', group: 'Notfall und Gesundheit', type: 'text', value: r => join(
      (r.person?.emergency_contacts ?? []).toSorted((a, b) => a.sort - b.sort)
        .map(c => `${c.name}${c.relation ? ` (${c.relation})` : ''}${c.phone ? `: ${c.phone}` : ''}`), '; ') },
    ...ctx.fields.filter(f => f.section === 'health' && f.active).map(f => ({
      key: `health.${f.key}`, label: f.label, group: 'Notfall und Gesundheit', type: columnType(f),
      value: (r: ListRow) => fieldValue(f, details(r.person, 'health')[f.key]),
    })),

    ...ctx.fields.filter(f => f.section === 'bank' && f.active).map(f => ({
      key: `bank.${f.key}`, label: f.label, group: 'Bankverbindung', type: (f.type === 'date' ? 'date' : 'text') as ColumnDef['type'],
      value: (r: ListRow) => fieldValue(f, details(r.person, 'bank')[f.key]),
    })),

    { key: 'halstuch', label: 'Auszeichnung', group: 'Auszeichnungen', type: 'text', value: r => {
      const held = new Set((r.person?.person_awards ?? []).map(a => a.stage))
      const stage = ctx.stages.findLast(s => held.has(s.key))
      return stage ? `${stage.name} (${ctx.tracks.get(stage.track)?.name ?? ''})` : null
    } },

  ]
  return cols
}

/** the value as text, for the table, the search, CSV and PDF */
export function displayValue (col: ColumnDef, v: CellValue): string {
  if (isEmpty(v)) {
    return ''
  }
  if (col.type === 'boolean' || typeof v === 'boolean') {
    return v === true ? 'ja' : 'nein'
  }
  if (col.type === 'date' && typeof v === 'string') {
    return /^\d{4}-\d{2}-\d{2}/.test(v) ? format(parseISO(v.slice(0, 10)), 'dd.MM.yyyy') : v
  }
  return String(v)
}

/** ready-made starting points for new lists */
export const PRESETS: Array<{ key: string, name: string, description: string, columns: string[] }> = [
  { key: 'contacts', name: 'Kontaktliste', description: 'Name, Gruppe, Telefon und E-Mail, Eltern', columns: ['last_name', 'first_name', 'groups', 'mobile', 'email', 'guardians', 'guardian_phones', 'guardian_emails'] },
  { key: 'emergency', name: 'Notfall und Gesundheit', description: 'Für Fahrten: Geburtstag, Notfallkontakte, Eltern, Gesundheitsdaten', columns: ['last_name', 'first_name', 'birthday', 'age', 'emergency', 'guardian_phones', 'health.allergies', 'health.medication', 'health.diet', 'health.swimmer', 'health.insurance'] },
  { key: 'birthdays', name: 'Geburtstage', description: 'Wer wann Geburtstag hat', columns: ['first_name', 'last_name', 'birthday', 'age', 'groups'] },
  { key: 'addresses', name: 'Adressliste', description: 'Postanschrift der Haushalte', columns: ['last_name', 'first_name', 'household', 'street', 'zip', 'city'] },
]

export function canUseLists (session: { can: (p: Permission) => boolean, isLeader: boolean }): boolean {
  return session.can('lists.write') || session.isLeader
}
