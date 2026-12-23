// Hooks (#73, #63): which areas and events can notify someone. The catalog lives in the database (public.hook_events, migration 0105):
// the app builds the dialog from it, sms-api takes titles and links from it. A hook only says who hears about an event; each recipient
// gets one notification in the notification center and decides in Mein Konto whether it also comes as a push or an e-mail.
import type { Hook, HookEvent } from '@/types/db'

export interface HookArea { key: string, label: string, events: HookEvent[] }

/** the catalog grouped by area, in its order */
export function groupCatalog (rows: readonly HookEvent[]): HookArea[] {
  const areas: HookArea[] = []
  for (const row of rows.toSorted((a, b) => a.sort - b.sort)) {
    let area = areas.find(a => a.key === row.area)
    if (!area) {
      area = { key: row.area, label: row.area_label, events: [] }
      areas.push(area)
    }
    area.events.push(row)
  }
  return areas
}

export function areaLabel (catalog: readonly HookEvent[], key: string): string {
  return catalog.find(e => e.area === key)?.area_label ?? key
}

export function eventLabel (catalog: readonly HookEvent[], area: string, key: string): string {
  return catalog.find(e => e.area === area && e.event === key)?.label ?? key
}

/** the effective permissions of a role, like app.expand_permissions(): write includes read, approve includes read, all is everything */
export function grants (perms: readonly string[], permission: string): boolean {
  return perms.includes('all') || perms.includes(permission)
    || (permission.endsWith('.read') && perms.includes(permission.replace(/\.read$/, '.write')))
    || (permission === 'mails.read' && perms.includes('mails.approve'))
    || (permission === 'ledger.read' && perms.includes('ledger.approve'))
}

/**
 * May the members of a role hear about this event? Without the event's permission (gate) they only get it for objects they can see
 * anyway (e.g. an event of their own group) and never for deleted ones; the dialog says so.
 */
export function roleSeesAll (event: Pick<HookEvent, 'gate'> | undefined, perms: readonly string[]): boolean {
  return !event?.gate || grants(perms, event.gate)
}

/** who gets it, as short texts for chips: "Ersteller*in", "Auslöser", the names of the roles */
export function recipientLabels (hook: Pick<Hook, 'to_creator' | 'to_actor' | 'to_roles'>, roleNames: Record<string, string>): string[] {
  return [
    ...(hook.to_creator ? ['Ersteller*in'] : []),
    ...(hook.to_actor ? ['Wer es ausgelöst hat'] : []),
    ...hook.to_roles.map(key => roleNames[key] ?? key),
  ]
}

/** a hook needs at least one recipient (the database checks it too) */
export function hasRecipient (hook: Pick<Hook, 'to_creator' | 'to_actor' | 'to_roles'>): boolean {
  return hook.to_creator || hook.to_actor || hook.to_roles.length > 0
}

/** the result of "Test auslösen" */
export function testSummary ({ recipients, pushed, mailed }: { recipients: number, pushed: number, mailed: number }): string {
  if (recipients === 0) {
    return 'Test: niemand hat eine Benachrichtigung bekommen.'
  }
  const who = recipients === 1 ? '1 Person' : `${recipients} Personen`
  return `Test: ${who} ${recipients === 1 ? 'hat' : 'haben'} eine Benachrichtigung bekommen (${pushed} Push, ${mailed} ${mailed === 1 ? 'E-Mail' : 'E-Mails'}).`
}
