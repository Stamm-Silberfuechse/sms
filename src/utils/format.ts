import { differenceInYears, format, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'

/** "1. März 2014" */
export function formatDate (iso: string | null | undefined): string {
  return iso ? format(parseISO(iso), 'd. MMMM yyyy', { locale: de }) : ''
}

/** "Fr, 14. Mai, 18:00" or, for all-day events, "Fr, 14. Mai" */
export function formatDateTime (iso: string, allDay = false): string {
  return format(parseISO(iso), allDay ? 'EEEEEE, d. MMMM' : 'EEEEEE, d. MMMM, HH:mm', { locale: de })
}

export function age (birthday: string | null | undefined): number | null {
  return birthday ? differenceInYears(new Date(), parseISO(birthday)) : null
}

export function fullName (p: { first_name: string, last_name: string, nickname?: string | null }): string {
  return p.nickname ? `${p.first_name} „${p.nickname}“ ${p.last_name}` : `${p.first_name} ${p.last_name}`
}

/** "65,00 €" */
export function formatEuro (amount: number): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount)
}

/** imported descriptions may contain HTML from the old system: as plain text with line breaks */
export function plainText (text: string): string {
  if (!/<[a-z][\s\S]*>/i.test(text)) {
    return text
  }
  const doc = new DOMParser().parseFromString(text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n'), 'text/html')
  return doc.body.textContent?.trim() ?? ''
}

/** a date field (v-date-input: Date) from a stored date "2026-06-01" and back; local days, no time zone shifts */
export const isoToDate = (iso: string | null | undefined): Date | null => iso ? parseISO(iso) : null
export const dateToIso = (date: Date | null | undefined): string => date ? format(date, 'yyyy-MM-dd') : ''
