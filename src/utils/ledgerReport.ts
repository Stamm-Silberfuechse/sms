// The annual cash report (ledger_report): its type and the Excel/CSV export. The PDF and the archive are built by sms-api from the same document.
import { format } from 'date-fns'
import { download, toCsv } from './csv'

export interface ReportEntry {
  id: string
  year: number
  receipt_no: number | null
  entry_date: string
  status: string
  kind: string
  direction: 'in' | 'out'
  amount_cents: number
  text: string
  account: string
  assignment: string | null
  receipts: string[]
}

export interface Report {
  year: number
  organization: string
  generated_at: string
  closed: boolean
  summary: { start_cents: number, opened_cents: number, income_cents: number, expense_cents: number, end_cents: number, prev_income_cents: number, prev_expense_cents: number, prev_end_cents: number }
  accounts: Array<{ id: string, name: string, kind: string, start_cents: number, opened_cents: number, income_cents: number, expense_cents: number, transfer_cents: number, end_cents: number }>
  months: Array<{ month: number, balance_cents: number }>
  actions: Array<{ id: string, name: string, starts_on: string | null, ends_on: string | null, budget_cents: number | null, participants: number | null, km: number | null, km_rate_cents: number, income_cents: number, expense_cents: number }>
  categories: Array<{ id: string, name: string, income_cents: number, expense_cents: number, prev_income_cents: number, prev_expense_cents: number }>
  groups: Array<{ id: string | null, name: string | null, income_cents: number, expense_cents: number, prev_income_cents: number, prev_expense_cents: number }>
  budget: Array<{ id: string, category: string, direction: 'in' | 'out', grp: string | null, planned_cents: number, actual_cents: number }>
  cash_counts: Array<{ date: string, account: string, target_cents: number, actual_cents: number, difference_cents: number, signed_by: string, note: string }>
  open: { drafts: number, pending: number, no_receipt: number, statements_unreviewed: number }
  entries: ReportEntry[]
}

const euros = (cents: number | string | null | undefined) => Number(cents ?? 0) / 100
const label = (e: Pick<ReportEntry, 'year' | 'receipt_no'>) => (e.receipt_no ? `${e.year}-${String(e.receipt_no).padStart(4, '0')}` : '')
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

type Cell = string | number | null
/** the sheets of the Excel file: a header row and the rows; amounts in euros as numbers */
export function reportSheets (r: Report): Array<{ sheet: string, header: string[], rows: Cell[][] }> {
  const s = r.summary
  return [
    {
      sheet: 'Übersicht', header: ['Position', `Betrag ${r.year}`, `Vorjahr ${r.year - 1}`],
      rows: [
        ['Anfangsbestand (1. Januar)', euros(s.start_cents), null],
        ['Eröffnungsbestände neuer Konten', euros(s.opened_cents), null],
        ['Einnahmen', euros(s.income_cents), euros(s.prev_income_cents)],
        ['Ausgaben', euros(s.expense_cents), euros(s.prev_expense_cents)],
        ['Ergebnis', euros(s.income_cents - s.expense_cents), euros(s.prev_income_cents - s.prev_expense_cents)],
        ['Endbestand (31. Dezember)', euros(s.end_cents), euros(s.prev_end_cents)],
      ],
    },
    { sheet: 'Konten', header: ['Konto', 'Art', 'Jahresbeginn', 'Eröffnung im Jahr', 'Einnahmen', 'Ausgaben', 'Umbuchungen', 'Jahresende'], rows: r.accounts.map(a => [a.name, a.kind === 'bar' ? 'Barkasse' : 'Bankkonto', euros(a.start_cents), euros(a.opened_cents), euros(a.income_cents), euros(a.expense_cents), euros(a.transfer_cents), euros(a.end_cents)]) },
    { sheet: 'Verlauf', header: ['Monat', 'Kontostand am Monatsende'], rows: r.months.map(m => [MONTHS[m.month - 1]!, euros(m.balance_cents)]) },
    {
      sheet: 'Aktionen', header: ['Aktion / Fahrt', 'Einnahmen', 'Ausgaben', 'Saldo', 'Teilnehmer', 'Kosten je Teilnehmer', 'Budget'],
      rows: r.actions.map(a => {
        const cost = Number(a.expense_cents) + Number(a.km ?? 0) * Number(a.km_rate_cents)
        return [a.name, euros(a.income_cents), euros(a.expense_cents), euros(Number(a.income_cents) - Number(a.expense_cents)), a.participants, a.participants ? euros(Math.round(cost / a.participants)) : null, a.budget_cents === null ? null : euros(a.budget_cents)]
      }),
    },
    { sheet: 'Kategorien', header: ['Überkategorie', 'Einnahmen', 'Ausgaben', `Einnahmen ${r.year - 1}`, `Ausgaben ${r.year - 1}`], rows: r.categories.map(c => [c.name, euros(c.income_cents), euros(c.expense_cents), euros(c.prev_income_cents), euros(c.prev_expense_cents)]) },
    { sheet: 'Stufen', header: ['Stufe / Gruppe', 'Einnahmen', 'Ausgaben', `Einnahmen ${r.year - 1}`, `Ausgaben ${r.year - 1}`], rows: r.groups.map(g => [g.name ?? 'Ohne Stufe/Gruppe', euros(g.income_cents), euros(g.expense_cents), euros(g.prev_income_cents), euros(g.prev_expense_cents)]) },
    { sheet: 'Haushaltsplan', header: ['Kategorie', 'Richtung', 'Stufe / Gruppe', 'Soll', 'Ist', 'Differenz'], rows: r.budget.map(b => [b.category, b.direction === 'in' ? 'Einnahmen' : 'Ausgaben', b.grp ?? '', euros(b.planned_cents), euros(b.actual_cents), euros(b.direction === 'out' ? b.planned_cents - b.actual_cents : b.actual_cents - b.planned_cents)]) },
    { sheet: 'Kassenstürze', header: ['Datum', 'Kasse', 'Soll', 'Ist', 'Differenz', 'Unterschrift', 'Bemerkung'], rows: r.cash_counts.map(k => [k.date, k.account, euros(k.target_cents), euros(k.actual_cents), euros(k.difference_cents), k.signed_by, k.note]) },
    { sheet: 'Buchungen', header: ['Beleg-Nr.', 'Datum', 'Konto', 'Text', 'Zuordnung', 'Einnahme', 'Ausgabe', 'Belege'], rows: r.entries.map(e => [label(e), e.entry_date, e.account, e.text, e.assignment ?? '', e.direction === 'in' ? euros(e.amount_cents) : null, e.direction === 'out' ? euros(e.amount_cents) : null, e.receipts.join(', ')]) },
  ]
}

export async function exportReportXlsx (r: Report) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const isDate = (v: Cell) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)
  const cell = (v: Cell) => {
    if (v === null || v === '') {
      return null
    }
    if (typeof v === 'number') {
      return { value: v, type: Number, format: Number.isInteger(v) ? '0' : '#,##0.00' }
    }
    return isDate(v) ? { value: new Date(`${v.slice(0, 10)}T00:00:00Z`), type: Date, format: 'dd.mm.yyyy' } : { value: v, type: String }
  }
  const sheets = reportSheets(r).map(({ sheet, header, rows }) => ({
    sheet,
    data: [header.map(h => ({ value: h, fontWeight: 'bold' as const })), ...rows.map(row => row.map(c => cell(c)))],
    stickyRowsCount: 1,
    columns: header.map((h, i) => ({ width: i === 0 ? 34 : Math.max(14, h.length + 2) })),
  }))
  await writeXlsxFile(sheets as never).toFile(`Kassenbericht_${r.year}.xlsx`)
}

/** all bookings of the year as CSV (German Excel) */
export function exportReportCsv (r: Report) {
  const { header, rows } = reportSheets(r).find(s => s.sheet === 'Buchungen')!
  download(`Buchungsliste_${r.year}_${format(new Date(), 'yyyy-MM-dd')}.csv`, toCsv(header, rows.map(row => row.map(c => (typeof c === 'number' ? c.toFixed(2).replace('.', ',') : c)))))
}
