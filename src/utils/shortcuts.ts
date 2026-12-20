// All keyboard shortcuts in one table: the key handler (composables/shortcuts.ts), the help dialog and the hints in the search read it.
// Sequences like "g m" are typed one after the other (within 1.5 s, not while typing in a field); the rest are single presses.

export interface Shortcut {
  /** what is typed, as written: "g m", "/", "Strg+K" */
  keys: string
  label: string
  /** a route name the shortcut leads to (only offered when the user may open it) */
  route?: string
  /** "search" opens the search dialog, "help" the list of shortcuts */
  action?: 'search' | 'help'
}

export const SHORTCUTS: Shortcut[] = [
  { keys: 'Strg+K', label: 'Suchen und springen', action: 'search' },
  { keys: '/', label: 'Suchen und springen', action: 'search' },
  { keys: '?', label: 'Diese Übersicht', action: 'help' },
  { keys: 'g h', label: 'Übersicht', route: 'home' },
  { keys: 'g m', label: 'Mitglieder', route: 'members' },
  { keys: 'g g', label: 'Gruppen', route: 'groups' },
  { keys: 'g k', label: 'Kalender', route: 'calendar' },
  { keys: 'g f', label: 'Chronik (Fotos)', route: 'galleries' },
  { keys: 'g n', label: 'Mails', route: 'mails' },
  { keys: 'g d', label: 'Fundsachen', route: 'fundsachen' },
  { keys: 'g b', label: 'Kassenbuch', route: 'ledger' },
  { keys: 'g a', label: 'Verwaltung', route: 'admin' },
  { keys: 'g c', label: 'Mein Konto', route: 'account' },
  { keys: 'g e', label: 'Einstellungen', route: 'settings' },
]

/** the shortcut that leads to a route, for the hint next to a result */
export function shortcutFor (route: string): string | undefined {
  return SHORTCUTS.find(s => s.route === route)?.keys
}

/** true while the user types somewhere: shortcuts stay out of the way */
export function isTyping (target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

export const SEQUENCE_TIMEOUT = 1500

/** the next state of a key sequence: what has been typed so far and whether it completes a shortcut */
export function nextKey (typed: string, key: string): { typed: string, match?: Shortcut } {
  const sequences = SHORTCUTS.filter(s => s.keys.includes(' '))
  const candidate = typed ? `${typed} ${key}` : key
  const match = sequences.find(s => s.keys === candidate)
  if (match) {
    return { typed: '', match }
  }
  return { typed: sequences.some(s => s.keys.startsWith(`${key} `)) && !typed ? key : '' }
}
