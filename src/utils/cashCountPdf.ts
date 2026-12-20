// The cash count protocol (Kassensturz) as a PDF: what was counted, target and actual, the difference, the signature.
import { format, parseISO } from 'date-fns'
import { DENOMINATIONS } from './ledger'
import { formatCents } from './money'

export interface CashCountDoc {
  organization: string
  account: string
  counted_on: string
  target_cents: number
  actual_cents: number
  difference_cents: number
  denominations: Record<string, number>
  note: string
  signed_by_name: string
  signature: string
  created_at: string
}

export async function cashCountPdf (c: CashCountDoc) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  doc.setFontSize(16)
  doc.text('Kassensturz-Protokoll', 14, 18)
  doc.setFontSize(10)
  doc.setTextColor(90)
  doc.text(`${c.organization} · ${c.account} · ${format(parseISO(c.counted_on), 'dd.MM.yyyy')}`, 14, 25)
  doc.setTextColor(0)

  const counted = DENOMINATIONS.filter(v => (c.denominations[String(v)] ?? 0) > 0)
  autoTable(doc, {
    startY: 32,
    head: [['Schein / Münze', 'Anzahl', 'Betrag']],
    body: counted.map(v => [formatCents(v), String(c.denominations[String(v)]), formatCents(v * c.denominations[String(v)]!)]),
    styles: { fontSize: 10 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
  })
  const after = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  autoTable(doc, {
    startY: after + 8,
    body: [
      ['Soll (laut Kassenbuch)', formatCents(c.target_cents)],
      ['Ist (gezählt)', formatCents(c.actual_cents)],
      ['Differenz', formatCents(c.difference_cents)],
    ],
    styles: { fontSize: 11 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    theme: 'plain',
  })
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8
  if (c.note) {
    doc.setFontSize(10)
    const lines = doc.splitTextToSize(`Bemerkung: ${c.note}`, 180)
    doc.text(lines, 14, y)
    y += lines.length * 5 + 4
  }
  doc.setFontSize(10)
  doc.text('Unterschrift', 14, y + 4)
  doc.addImage(c.signature, 'PNG', 14, y + 7, 70, 28)
  doc.line(14, y + 36, 90, y + 36)
  doc.text(`${c.signed_by_name} · erfasst am ${format(parseISO(c.created_at), 'dd.MM.yyyy HH:mm')}`, 14, y + 41)
  doc.save(`Kassensturz_${c.account.replace(/[^\p{L}\p{N}]+/gu, '_')}_${c.counted_on}.pdf`)
}
