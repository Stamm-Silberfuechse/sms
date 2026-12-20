// Export of the bookings list (what the filters show): CSV (German Excel) and XLSX. One row per booking; the assignment of splits is joined as text.
import type { LedgerEntry } from '@/types/db'
import { format } from 'date-fns'
import { download, toCsv } from './csv'
import { receiptLabel, signedCents } from './ledger'
import { centsToInput } from './money'

export interface Lookups {
  account: (id: string) => string
  category: (id: string | null) => string
  action: (id: string | null) => string
  group: (id: string | null) => string
}

const STATUS: Record<string, string> = { draft: 'Entwurf', pending: 'Wartet auf Freigabe', booked: 'Gebucht', reversed: 'Storniert' }
const HEADER = ['Beleg-Nr.', 'Datum', 'Konto', 'Text', 'Kategorie', 'Aktion/Fahrt', 'Stufe/Gruppe', 'Einnahme', 'Ausgabe', 'Status', 'Belege']

const joinUnique = (list: string[]) => [...new Set(list.filter(Boolean))].join(', ')

/** the cells of one booking; amounts in euros as numbers */
export function entryRow (e: LedgerEntry, look: Lookups): Array<string | number> {
  const parts = e.ledger_splits ?? []
  const cents = signedCents(e)
  return [
    receiptLabel(e), e.entry_date, look.account(e.account_id), e.text,
    joinUnique(parts.map(s => look.category(s.category_id))), joinUnique(parts.map(s => look.action(s.action_id))), joinUnique(parts.map(s => look.group(s.group_id))),
    cents > 0 ? cents / 100 : '', cents < 0 ? -cents / 100 : '', STATUS[e.status] ?? e.status, e.ledger_receipts?.length ?? 0,
  ]
}

const fileName = (ext: string) => `Kassenbuch_${format(new Date(), 'yyyy-MM-dd')}.${ext}`

export function exportEntriesCsv (entries: LedgerEntry[], look: Lookups) {
  const rows = entries.map(e => entryRow(e, look).map((c, i) => (typeof c === 'number' && (i === 7 || i === 8) ? centsToInput(Math.round(c * 100)) : c)))
  download(fileName('csv'), toCsv(HEADER, rows))
}

export async function exportEntriesXlsx (entries: LedgerEntry[], look: Lookups) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const cell = (c: string | number, i: number) => {
    if (c === '') {
      return null
    }
    if (i === 1) {
      return { value: new Date(`${c}T00:00:00Z`), type: Date, format: 'dd.mm.yyyy' }
    }
    if (typeof c === 'number') {
      return { value: c, type: Number, ...(i === 7 || i === 8 ? { format: '#,##0.00' } : {}) }
    }
    return { value: c, type: String }
  }
  const data = [HEADER.map(h => ({ value: h, fontWeight: 'bold' as const })), ...entries.map(e => entryRow(e, look).map((c, i) => cell(c, i)))]
  await writeXlsxFile(data as never, {
    columns: [12, 12, 18, 40, 22, 22, 18, 12, 12, 18, 8].map(width => ({ width })),
    stickyRowsCount: 1,
    sheet: 'Kassenbuch',
  } as never).toFile(fileName('xlsx'))
}
