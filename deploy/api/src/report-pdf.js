// The annual cash report as PDF (#315), drawn from the JSON of ledger_report(): overview, accounts, development (line chart), actions and trips, categories
// (horizontal bars), groups (grouped bars with last year), budget (progress bars), previous year, cash counts and open points, the list of all bookings
// with the receipt directory, and a page for the audit signatures.
//   Why these forms: a time series is a line; categories have long names, so they are horizontal bars (easier to read than a pie); groups are compared
//   with last year, so grouped bars; trips and the budget need exact numbers, so tables (the budget with a bar per line).
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import { day, euro, safe } from './ledger-export.js'

const A4 = [595.28, 841.89]
const M = 50
const COLOR = { text: rgb(0.1, 0.1, 0.1), muted: rgb(0.4, 0.4, 0.4), line: rgb(0.75, 0.75, 0.75), brand: rgb(0.5, 0.14, 0.16), income: rgb(0.18, 0.49, 0.2), expense: rgb(0.72, 0.11, 0.11), prev: rgb(0.62, 0.62, 0.62), warn: rgb(0.75, 0.3, 0) }
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
const n = v => Number(v ?? 0)

export async function reportPdf (report) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  let page = doc.addPage(A4)
  let y = A4[1] - M
  const footer = () => page.drawText(safe(font, `${report.organization} · Kassenbericht ${report.year}`), { x: M, y: 25, size: 7, font, color: COLOR.muted })
  footer()
  const newPage = () => {
    page = doc.addPage(A4)
    y = A4[1] - M
    footer()
  }
  const room = h => {
    if (y - h < 45) {
      newPage()
    }
  }
  const text = (t, x, size = 9, f = font, color = COLOR.text) => page.drawText(safe(f, t), { x, y, size, font: f, color })
  const right = (t, xr, size = 9, f = font, color = COLOR.text) => page.drawText(safe(f, t), { x: xr - f.widthOfTextAtSize(safe(f, t), size), y, size, font: f, color })
  const fit = (t, width, size = 9, f = font) => {
    let s = safe(f, t)
    if (f.widthOfTextAtSize(s, size) <= width) {
      return s
    }
    while (s.length > 1 && f.widthOfTextAtSize(`${s}…`, size) > width) {
      s = s.slice(0, -1)
    }
    return `${s}…`
  }
  const heading = (t, size = 13) => {
    room(40)
    y -= 12
    text(t, M, size, bold, COLOR.brand)
    y -= 6
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.6, color: COLOR.brand })
    y -= 14
  }
  const note = t => {
    text(t, M, 8, font, COLOR.muted)
    y -= 12
  }

  /** a table: columns [{ label, x, align?, width? }], rows: arrays of strings (cells may be { t, color, bold }) */
  const table = (columns, rows, { rowHeight = 13 } = {}) => {
    const head = () => {
      for (const c of columns) {
        (c.align === 'right' ? right(c.label, c.x, 8, bold, COLOR.muted) : text(c.label, c.x, 8, bold, COLOR.muted))
      }
      y -= 4
      page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.4, color: COLOR.line })
      y -= rowHeight - 2
    }
    room(40)
    head()
    for (const row of rows) {
      if (y < 55) {
        newPage()
        head()
      }
      for (const [i, cell] of row.entries()) {
        const c = columns[i]
        const { t, color = COLOR.text, strong = false } = typeof cell === 'object' && cell !== null ? cell : { t: cell }
        const f = strong ? bold : font
        const width = (typeof cell === 'object' && cell !== null && cell.width) || c.width
        const out = width ? fit(String(t ?? ''), width, 8.5, f) : String(t ?? '')
        if (c.align === 'right') {
          right(out, c.x, 8.5, f, color)
        } else {
          text(out, c.x, 8.5, f, color)
        }
      }
      y -= rowHeight
    }
    y -= 4
  }

  // ---- title
  text(`Kassenbericht ${report.year}`, M, 22, bold, COLOR.brand)
  y -= 20
  text(`${report.organization} · erstellt am ${day(report.generated_at)}${report.closed ? ' · Jahr abgeschlossen' : ' · Jahr noch offen'}`, M, 9, font, COLOR.muted)
  y -= 8

  // ---- a) overview
  const s = report.summary
  heading('a) Gesamtübersicht')
  table(
    [{ label: '', x: M }, { label: 'Betrag', x: 300, align: 'right' }, { label: `Vorjahr ${report.year - 1}`, x: 450, align: 'right' }],
    [
      ['Anfangsbestand (alle Konten, 1. Januar)', euro(n(s.start_cents)), ''],
      ...(n(s.opened_cents) === 0 ? [] : [['Eröffnungsbestände neuer Konten im Jahr', euro(n(s.opened_cents)), '']]),
      [{ t: 'Einnahmen', color: COLOR.income }, euro(n(s.income_cents)), euro(n(s.prev_income_cents))],
      [{ t: 'Ausgaben', color: COLOR.expense }, euro(n(s.expense_cents)), euro(n(s.prev_expense_cents))],
      [{ t: 'Ergebnis (Einnahmen abzüglich Ausgaben)', strong: true }, { t: euro(n(s.income_cents) - n(s.expense_cents)), strong: true }, euro(n(s.prev_income_cents) - n(s.prev_expense_cents))],
      [{ t: 'Endbestand (alle Konten, 31. Dezember)', strong: true }, { t: euro(n(s.end_cents)), strong: true }, euro(n(s.prev_end_cents))],
    ],
  )
  note('Umbuchungen zwischen Konten verändern den Gesamtbestand nicht und sind in Einnahmen und Ausgaben nicht enthalten.')

  // ---- b) accounts
  heading('b) Kontostände je Konto')
  table(
    [{ label: 'Konto', x: M, width: 150 }, { label: 'Jahresbeginn', x: 270, align: 'right' }, { label: 'Einnahmen', x: 340, align: 'right' }, { label: 'Ausgaben', x: 405, align: 'right' }, { label: 'Umbuchung', x: 470, align: 'right' }, { label: 'Jahresende', x: 545, align: 'right' }],
    report.accounts.map(a => [`${a.name}${a.kind === 'bar' ? ' (bar)' : ''}`, euro(n(a.start_cents) + n(a.opened_cents)), euro(n(a.income_cents)), euro(n(a.expense_cents)), euro(n(a.transfer_cents)), { t: euro(n(a.end_cents)), strong: true }]),
  )

  // ---- c) development (line chart)
  heading('c) Entwicklung der Kontostände (Summe aller Konten, Monatsende)')
  {
    const h = 150
    const w = A4[0] - 2 * M - 60
    room(h + 40)
    const x0 = M + 60
    const top = y
    const vals = report.months.map(m => n(m.balance_cents))
    const lo = Math.min(0, ...vals)
    const hi = Math.max(1, ...vals)
    // a larger balance is higher up on the page
    const yOf = v => top - h + 18 + ((v - lo) / (hi - lo)) * (h - 36)
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4
      const yy = yOf(v)
      page.drawLine({ start: { x: x0, y: yy }, end: { x: x0 + w, y: yy }, thickness: 0.3, color: COLOR.line })
      page.drawText(safe(font, euro(Math.round(v))), { x: M, y: yy - 3, size: 7, font, color: COLOR.muted })
    }
    for (const [i, v] of vals.entries()) {
      const xx = x0 + (w * i) / 11
      if (i > 0) {
        page.drawLine({ start: { x: x0 + (w * (i - 1)) / 11, y: yOf(vals[i - 1]) }, end: { x: xx, y: yOf(v) }, thickness: 1.6, color: COLOR.brand })
      }
      page.drawCircle({ x: xx, y: yOf(v), size: 2, color: COLOR.brand })
      page.drawText(MONTHS[i], { x: xx - 8, y: top - h + 4, size: 7, font, color: COLOR.muted })
    }
    y = top - h - 6
  }

  // ---- d) actions and trips
  heading('d) Aktionen und Fahrten')
  if (report.actions.length === 0) {
    note('Keine Aktionen oder Fahrten in diesem Jahr.')
  } else {
    table(
      [{ label: 'Aktion / Fahrt', x: M, width: 140 }, { label: 'Einnahmen', x: 260, align: 'right' }, { label: 'Ausgaben', x: 320, align: 'right' }, { label: 'Saldo', x: 380, align: 'right' }, { label: 'Teiln.', x: 415, align: 'right' }, { label: 'Kosten/Teiln.', x: 480, align: 'right' }, { label: 'Budget', x: 545, align: 'right' }],
      report.actions.map(a => {
        const cost = n(a.expense_cents) + n(a.km) * n(a.km_rate_cents)
        const income = n(a.income_cents)
        return [a.name, euro(income), euro(n(a.expense_cents)), euro(income - n(a.expense_cents)), a.participants ? String(a.participants) : '–', a.participants ? euro(Math.round(cost / a.participants)) : '–',
          a.budget_cents === null || a.budget_cents === undefined ? '–' : { t: euro(n(a.budget_cents)), color: cost > n(a.budget_cents) ? COLOR.expense : COLOR.text }]
      }),
    )
    note('Kosten je Person: Ausgaben plus Kilometergeld (km × Satz, falls erfasst), geteilt durch die Zahl der Teilnehmenden.')
  }

  // ---- e) categories (horizontal bars)
  const bars = (title, items, color) => {
    if (items.length === 0) {
      return
    }
    const max = Math.max(...items.map(i => i.value), 1)
    room(30 + items.length * 15)
    text(title, M, 9, bold)
    y -= 14
    for (const it of items) {
      text(fit(it.label, 150), M, 8.5)
      const w = ((A4[0] - 2 * M - 150 - 80) * it.value) / max
      page.drawRectangle({ x: M + 155, y: y - 2, width: Math.max(w, 1), height: 9, color })
      text(euro(it.value), M + 160 + w, 8, font, COLOR.muted)
      y -= 15
    }
    y -= 4
  }
  heading('e) Überkategorien')
  bars('Ausgaben', report.categories.filter(c => n(c.expense_cents) > 0).map(c => ({ label: c.name, value: n(c.expense_cents) })).toSorted((a, b) => b.value - a.value), COLOR.expense)
  bars('Einnahmen', report.categories.filter(c => n(c.income_cents) > 0).map(c => ({ label: c.name, value: n(c.income_cents) })).toSorted((a, b) => b.value - a.value), COLOR.income)

  // ---- f) groups (grouped bars with last year)
  heading('f) Stufen und Gruppen')
  {
    const rows = report.groups.filter(g => n(g.expense_cents) + n(g.prev_expense_cents) + n(g.income_cents) + n(g.prev_income_cents) > 0)
    const max = Math.max(1, ...rows.flatMap(g => [n(g.expense_cents), n(g.prev_expense_cents)]))
    if (rows.length === 0) {
      note('Keine Buchungen mit Stufe oder Gruppe.')
    }
    text(`Ausgaben ${report.year} (dunkel) gegen ${report.year - 1} (grau)`, M, 8, font, COLOR.muted)
    y -= 12
    for (const g of rows) {
      room(36)
      text(fit(g.name ?? 'Ohne Stufe/Gruppe', 150), M, 8.5)
      const full = A4[0] - 2 * M - 150 - 80
      page.drawRectangle({ x: M + 155, y: y - 2, width: Math.max((full * n(g.expense_cents)) / max, 1), height: 7, color: COLOR.expense })
      text(euro(n(g.expense_cents)), M + 160 + (full * n(g.expense_cents)) / max, 7.5, font, COLOR.muted)
      y -= 9
      page.drawRectangle({ x: M + 155, y: y - 2, width: Math.max((full * n(g.prev_expense_cents)) / max, 1), height: 7, color: COLOR.prev })
      text(euro(n(g.prev_expense_cents)), M + 160 + (full * n(g.prev_expense_cents)) / max, 7.5, font, COLOR.muted)
      y -= 14
    }
    y -= 4
    if (rows.length > 0) {
      table(
        [{ label: 'Stufe / Gruppe', x: M, width: 180 }, { label: 'Einnahmen', x: 330, align: 'right' }, { label: 'Ausgaben', x: 410, align: 'right' }, { label: `Ausgaben ${report.year - 1}`, x: 500, align: 'right' }],
        rows.map(g => [g.name ?? 'Ohne Stufe/Gruppe', euro(n(g.income_cents)), euro(n(g.expense_cents)), euro(n(g.prev_expense_cents))]),
      )
    }
  }

  // ---- g) budget
  heading('g) Soll-Ist-Vergleich zum Haushaltsplan')
  if (report.budget.length === 0) {
    note('Für dieses Jahr gibt es keinen Haushaltsplan.')
  } else {
    room(30)
    for (const b of report.budget) {
      room(22)
      const plan = n(b.planned_cents)
      const actual = n(b.actual_cents)
      const out = b.direction === 'out'
      text(fit(`${out ? 'Ausgaben' : 'Einnahmen'}: ${b.category}${b.grp ? ` · ${b.grp}` : ''}`, 220), M, 8.5)
      const bx = M + 230
      page.drawRectangle({ x: bx, y: y - 2, width: 120, height: 8, color: rgb(0.9, 0.9, 0.9) })
      const ratio = plan > 0 ? actual / plan : 0
      const over = out ? ratio > 1 : false
      page.drawRectangle({ x: bx, y: y - 2, width: Math.min(ratio, 1) * 120, height: 8, color: over ? COLOR.expense : (out ? COLOR.brand : COLOR.income) })
      right(`${euro(actual)} von ${euro(plan)}${plan > 0 ? ` (${Math.round(ratio * 100)} %)` : ''}`, A4[0] - M, 8, font, over ? COLOR.expense : COLOR.text)
      y -= 15
    }
  }

  // ---- i) cash counts and open points
  heading('i) Kassenstürze und offene Punkte')
  if (report.cash_counts.length === 0) {
    note('Kein Kassensturz in diesem Jahr.')
  } else {
    table(
      [{ label: 'Datum', x: M }, { label: 'Kasse', x: 115, width: 120 }, { label: 'Soll', x: 300, align: 'right' }, { label: 'Ist', x: 360, align: 'right' }, { label: 'Differenz', x: 425, align: 'right' }, { label: 'Unterschrift', x: 440, width: 105 }],
      report.cash_counts.map(k => [day(k.date), k.account, euro(n(k.target_cents)), euro(n(k.actual_cents)), { t: euro(n(k.difference_cents)), color: n(k.difference_cents) === 0 ? COLOR.text : COLOR.expense }, k.signed_by]),
    )
  }
  const o = report.open
  room(50)
  for (const [label, value] of [['Buchungen ohne Beleg', n(o.no_receipt)], ['Entwürfe', n(o.drafts)], ['Buchungen, die auf Freigabe warten', n(o.pending)], ['Kontoauszüge nicht geprüft', n(o.statements_unreviewed)]]) {
    text(`${label}: `, M, 9)
    text(String(value), M + 190, 9, bold, value > 0 ? COLOR.warn : COLOR.text)
    y -= 12
  }

  // ---- j) list of all bookings with the receipt directory
  newPage()
  text('j) Buchungsliste und Belegverzeichnis', M, 13, bold, COLOR.brand)
  y -= 16
  table(
    [{ label: 'Beleg-Nr.', x: M }, { label: 'Datum', x: 105 }, { label: 'Text / Zuordnung', x: 158, width: 205 }, { label: 'Konto', x: 372, width: 70 }, { label: 'Einnahme', x: 490, align: 'right' }, { label: 'Ausgabe', x: 545, align: 'right' }],
    report.entries.flatMap(e => {
      const label = e.receipt_no ? `${e.year}-${String(e.receipt_no).padStart(4, '0')}` : ''
      const inc = e.direction === 'in' ? euro(n(e.amount_cents)) : ''
      const out = e.direction === 'out' ? euro(n(e.amount_cents)) : ''
      const receipts = e.receipts.length > 0 ? `Belege: ${e.receipts.join(', ')}` : (e.kind === 'entry' ? 'Beleg fehlt' : '')
      const rows = [[label, day(e.entry_date), e.text, e.account, inc, out]]
      if (e.assignment || receipts) {
        rows.push([{ t: '' }, { t: '' }, { t: [e.assignment, receipts].filter(Boolean).join(' · '), width: 380, color: e.receipts.length === 0 && e.kind === 'entry' ? COLOR.warn : COLOR.muted }, '', '', ''])
      }
      return rows
    }),
    { rowHeight: 12 },
  )

  // ---- k) signatures
  newPage()
  text('k) Kassenprüfung', M, 13, bold, COLOR.brand)
  y -= 30
  text(`Die Kasse des ${report.organization} für das Jahr ${report.year} wurde geprüft.`, M, 10)
  y -= 14
  text('Bemerkungen der Kassenprüfung:', M, 10)
  y -= 100
  for (const who of ['Kassenwart*in', 'Kassenprüfer*in', 'Kassenprüfer*in']) {
    y -= 40
    page.drawLine({ start: { x: M, y }, end: { x: M + 200, y }, thickness: 0.6, color: COLOR.text })
    page.drawLine({ start: { x: M + 260, y }, end: { x: M + 400, y }, thickness: 0.6, color: COLOR.text })
    y -= 11
    text(`${who}, Unterschrift`, M, 8, font, COLOR.muted)
    text('Datum', M + 260, 8, font, COLOR.muted)
  }
  return Buffer.from(await doc.save())
}
