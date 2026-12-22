// Hooks (#73): which areas and events can notify someone. Mirrors the check constraints of `hooks` (migration 0045) and the texts of
// deploy/api/src/hooks.js; a new area is added in all three places.
import type { Hook } from '@/types/db'

export interface HookArea { key: Hook['area'], label: string, events: Array<{ key: Hook['event'], label: string }> }

export const HOOK_AREAS: HookArea[] = [
  {
    key: 'fundsachen',
    label: 'Fundsachen',
    events: [
      { key: 'created', label: 'angelegt' },
      { key: 'updated', label: 'geändert' },
      { key: 'claimed', label: 'als abgeholt markiert' },
      { key: 'archived', label: 'archiviert' },
      { key: 'deleted', label: 'gelöscht' },
    ],
  },
]

export const HOOK_ACTIONS: Array<{ key: Hook['action'], label: string, icon: string }> = [
  { key: 'mail', label: 'E-Mail', icon: 'mdi-email-outline' },
  { key: 'push', label: 'Push', icon: 'mdi-bell-outline' },
]

export function areaLabel (key: string): string {
  return HOOK_AREAS.find(a => a.key === key)?.label ?? key
}

export function eventLabel (area: string, key: string): string {
  return HOOK_AREAS.find(a => a.key === area)?.events.find(e => e.key === key)?.label ?? key
}

export function actionLabel (key: string): string {
  return HOOK_ACTIONS.find(a => a.key === key)?.label ?? key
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
