// Exporting a list: CSV (Excel, German), XLSX and PDF (landscape when wide). The libraries load only when used.
import type { CellValue, ColumnDef, ListRow } from './lists'
import { format } from 'date-fns'
import { download, toCsv } from './csv'
import { displayValue } from './lists'

export function fileBase (name: string): string {
  return `${(name.trim() || 'Liste').replace(/[^\p{L}\p{N}_ -]+/gu, '').replace(/\s+/g, '_')}_${format(new Date(), 'yyyy-MM-dd')}`
}

const cellText = (col: ColumnDef, row: ListRow) => displayValue(col, col.value(row))

export function exportCsv (name: string, columns: ColumnDef[], rows: ListRow[]) {
  download(`${fileBase(name)}.csv`, toCsv(columns.map(c => c.label), rows.map(r => columns.map(c => cellText(c, r)))))
}

export async function exportXlsx (name: string, columns: ColumnDef[], rows: ListRow[]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const cell = (c: ColumnDef, v: CellValue) => {
    if (v === null || v === '') {
      return null
    }
    if (c.type === 'number' && typeof v === 'number') {
      return { value: v, type: Number }
    }
    if (c.type === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
      return { value: new Date(`${v.slice(0, 10)}T00:00:00Z`), type: Date, format: 'dd.mm.yyyy' }
    }
    return { value: displayValue(c, v), type: String, wrap: true }
  }
  const data = [
    columns.map(c => ({ value: c.label, fontWeight: 'bold' as const })),
    ...rows.map(r => columns.map(c => cell(c, c.value(r)))),
  ]
  await writeXlsxFile(data as never, {
    columns: columns.map(c => ({ width: Math.min(50, Math.max(10, c.label.length + 2, ...rows.slice(0, 200).map(r => cellText(c, r).length * 0.9))) })),
    stickyRowsCount: 1,
    sheet: name.slice(0, 31) || 'Liste',
  } as never).toFile(`${fileBase(name)}.xlsx`)
}

export async function exportPdf (name: string, columns: ColumnDef[], rows: ListRow[], subtitle = '') {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: columns.length > 5 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' })
  doc.setFontSize(14)
  doc.text(name || 'Liste', 14, 15)
  doc.setFontSize(9)
  doc.setTextColor(110)
  doc.text([subtitle, `Stand ${format(new Date(), 'dd.MM.yyyy HH:mm')} · ${rows.length} Einträge`].filter(Boolean).join(' · '), 14, 21)
  autoTable(doc, {
    startY: 25,
    head: [columns.map(c => c.label)],
    body: rows.map(r => columns.map(c => cellText(c, r))),
    styles: { fontSize: columns.length > 8 ? 7 : 8, cellPadding: 1.5, overflow: 'linebreak' },
    headStyles: { fillColor: [141, 29, 35] },
    alternateRowStyles: { fillColor: [245, 245, 245] },
    margin: { left: 10, right: 10 },
    didDrawPage: () => {
      const page = doc.getNumberOfPages()
      doc.setFontSize(8)
      doc.setTextColor(140)
      doc.text(`Seite ${page}`, doc.internal.pageSize.getWidth() - 25, doc.internal.pageSize.getHeight() - 6)
    },
  })
  doc.save(`${fileBase(name)}.pdf`)
}
