// The "Offene Punkte" of the cash book: the database answers with a count per key (ledger_open_points); a key that is missing is not
// shown yet (later steps of the cash book add theirs: statements, reimbursements, fees).
export interface OpenPoint {
  key: string
  title: string
  hint: string
  icon: string
  color: string
  count: number
  /** where "Anzeigen" leads: a tab of the cash book with a preset (bookings: status, receipt) */
  query: Record<string, string>
}

const DEFINITIONS: Array<Omit<OpenPoint, 'count'>> = [
  {
    key: 'pending_approval', title: 'Buchungen warten auf Freigabe', icon: 'mdi-account-check-outline', color: 'warning',
    hint: 'Ab der Freigabegrenze muss eine zweite Person aus der Stammesführung freigeben.', query: { tab: 'entries', status: 'pending' },
  },
  {
    key: 'no_receipt', title: 'Buchungen ohne Beleg', icon: 'mdi-paperclip-off', color: 'warning',
    hint: 'Gebuchte Einnahmen und Ausgaben, an denen noch kein Beleg hängt.', query: { tab: 'entries', status: 'booked', receipt: 'without' },
  },
  {
    key: 'drafts', title: 'Entwürfe', icon: 'mdi-pencil-outline', color: 'primary',
    hint: 'Gespeicherte Buchungen, die noch nicht gebucht sind.', query: { tab: 'entries', status: 'draft' },
  },
  {
    key: 'templates_due', title: 'Vorlagen sind fällig', icon: 'mdi-calendar-sync-outline', color: 'warning',
    hint: 'Wiederkehrende Buchungen (z. B. Versicherung, Miete): für sie lassen sich jetzt Entwürfe erzeugen.', query: { tab: 'templates' },
  },
  {
    key: 'statements_unreconciled', title: 'Kontoauszüge nicht abgeglichen', icon: 'mdi-file-document-alert-outline', color: 'warning',
    hint: 'Auszüge, bei denen noch nicht bestätigt ist, dass die Buchungen vollständig sind.', query: { tab: 'statements' },
  },
  {
    key: 'bank_lines_open', title: 'Importierte Umsätze offen', icon: 'mdi-bank-transfer', color: 'primary',
    hint: 'Umsätze aus dem Bankimport, die noch keiner Buchung zugeordnet und nicht ignoriert sind.', query: { tab: 'bank' },
  },
  {
    key: 'claims_open', title: 'Offene Erstattungen', icon: 'mdi-cash-refund', color: 'warning',
    hint: 'Eingereichte Auslagen, die noch geprüft, freigegeben oder erstattet werden müssen.', query: { tab: 'claims' },
  },
  {
    key: 'fees_open', title: 'Offene Beiträge', icon: 'mdi-account-cash-outline', color: 'warning',
    hint: 'Beiträge und Teilnahmegebühren, die noch nicht bezahlt sind.', query: { tab: 'dues' },
  },
]

/** the cards to show, in a fixed order; keys the database does not know yet are left out */
export function openPoints (counts: Record<string, number | string> | null | undefined): OpenPoint[] {
  if (!counts) {
    return []
  }
  return DEFINITIONS.filter(d => d.key in counts).map(d => ({ ...d, count: Number(counts[d.key]) || 0 }))
}

/** how many things need attention in all */
export function openTotal (points: readonly OpenPoint[]): number {
  return points.reduce((sum, p) => sum + p.count, 0)
}
