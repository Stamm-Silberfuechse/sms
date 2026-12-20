import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
// The receipt export of an action or trip (#314): a cover with the list of bookings, then every receipt in the order of the receipt numbers,
// as one PDF (receipts that are PDFs are copied, images become pages) or as a ZIP with the files and the list.
import sharp from 'sharp'
import { buildZip } from './zip.js'

const A4 = [595.28, 841.89]
export const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100).replaceAll(' ', ' ')
export const day = iso => (iso ? iso.slice(0, 10).split('-').toReversed().join('.') : '')
export const receiptLabel = e => `${e.year}-${String(e.receipt_no).padStart(4, '0')}`

/** text the standard font can write (the rest becomes a question mark) */
export function safe (font, text) {
  return Array.from(String(text ?? ''), ch => {
    try {
      font.encodeText(ch)
      return ch
    } catch {
      return '?'
    }
  }).join('')
}

/** the list of bookings with the totals; rows: [{ label, date, text, share (signed cents), receipts (count), status }] */
export async function coverPdf ({ organization, title, period, rows }) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const cut = (f, size, text, width) => {
    let t = safe(f, text)
    if (f.widthOfTextAtSize(t, size) <= width) {
      return t
    }
    while (t.length > 1 && f.widthOfTextAtSize(`${t}…`, size) > width) {
      t = t.slice(0, -1)
    }
    return `${t}…`
  }
  const income = rows.filter(r => r.share > 0).reduce((n, r) => n + r.share, 0)
  const expense = rows.filter(r => r.share < 0).reduce((n, r) => n - r.share, 0)
  const missing = rows.filter(r => r.receipts === 0).length
  let page = doc.addPage(A4)
  let y = A4[1] - 60
  const text = (t, x, size = 10, f = font, color = rgb(0, 0, 0)) => page.drawText(safe(f, t), { x, y, size, font: f, color })
  text(title, 50, 18, bold)
  y -= 20
  text(`${organization}${period ? ` · ${period}` : ''}`, 50, 10, font, rgb(0.35, 0.35, 0.35))
  y -= 14
  text(`Erstellt am ${day(new Date().toISOString())}`, 50, 9, font, rgb(0.35, 0.35, 0.35))
  y -= 30
  const columns = [[50, 'Beleg-Nr.'], [115, 'Datum'], [175, 'Text'], [430, 'Betrag'], [500, 'Belege']]
  const header = () => {
    for (const [x, label] of columns) {
      text(label, x, 9, bold)
    }
    y -= 5
    page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.5, color: rgb(0.5, 0.5, 0.5) })
    y -= 13
  }
  header()
  for (const r of rows) {
    if (y < 90) {
      page = doc.addPage(A4)
      y = A4[1] - 60
      header()
    }
    const color = r.receipts === 0 ? rgb(0.75, 0.3, 0) : rgb(0, 0, 0)
    text(r.label, 50, 9, font, color)
    text(day(r.date), 115, 9, font, color)
    text(cut(font, 9, r.text, 245), 175, 9, font, color)
    text(r.share === 0 ? '' : euro(r.share), 430, 9, font, color)
    text(r.receipts === 0 ? 'fehlt' : String(r.receipts), 500, 9, font, color)
    y -= 14
  }
  y -= 10
  if (y < 110) {
    page = doc.addPage(A4)
    y = A4[1] - 60
  }
  page.drawLine({ start: { x: 50, y: y + 6 }, end: { x: 545, y: y + 6 }, thickness: 0.5, color: rgb(0.5, 0.5, 0.5) })
  text(`Einnahmen ${euro(income)}   Ausgaben ${euro(expense)}   Saldo ${euro(income - expense)}`, 50, 10, bold)
  y -= 16
  text(`${rows.length} Buchungen, ${missing} ohne Beleg`, 50, 9, font, missing ? rgb(0.75, 0.3, 0) : rgb(0.35, 0.35, 0.35))
  return doc
}

/** appends the receipts to the document; receipts: [{ label, name, mime, bytes }] */
export async function appendReceipts (doc, receipts) {
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const stamp = (page, label) => page.drawText(safe(font, label), { x: 20, y: page.getHeight() - 14, size: 7, font, color: rgb(0.4, 0.4, 0.4) })
  for (const r of receipts) {
    const label = `Beleg ${r.label} · ${r.name}`
    try {
      if (r.mime === 'application/pdf') {
        const src = await PDFDocument.load(r.bytes, { ignoreEncryption: true })
        for (const page of await doc.copyPages(src, src.getPageIndices())) {
          doc.addPage(page)
          stamp(page, label)
        }
        continue
      }
      // pdf-lib reads JPEG and PNG; WebP becomes PNG first
      const png = r.mime === 'image/webp' ? await sharp(r.bytes).png().toBuffer() : null
      const image = r.mime === 'image/jpeg' ? await doc.embedJpg(r.bytes) : await doc.embedPng(png ?? r.bytes)
      const page = doc.addPage(A4)
      const scale = Math.min((A4[0] - 40) / image.width, (A4[1] - 60) / image.height, 1)
      page.drawImage(image, { x: (A4[0] - image.width * scale) / 2, y: A4[1] - 30 - image.height * scale, width: image.width * scale, height: image.height * scale })
      stamp(page, label)
    } catch {
      const page = doc.addPage(A4)
      stamp(page, label)
      page.drawText('Dieser Beleg lässt sich nicht in das Sammel-PDF übernehmen (ZIP-Export nutzen).', { x: 50, y: A4[1] / 2, size: 10, font })
    }
  }
}

const fileSafe = text => String(text).replaceAll(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(0, 80) || 'Datei'

/** the ZIP: the files named by receipt number, the list as PDF and as CSV */
export async function exportZip ({ organization, title, period, rows, receipts }) {
  const cover = await coverPdf({ organization, title, period, rows })
  const csv = ['Beleg-Nr.;Datum;Text;Betrag;Belege', ...rows.map(r => [r.label, day(r.date), `"${String(r.text).replaceAll('"', '""')}"`, (r.share / 100).toFixed(2).replace('.', ','), r.receipts].join(';'))].join('\r\n')
  const files = [
    { name: 'Buchungsliste.pdf', data: Buffer.from(await cover.save()) },
    { name: 'Buchungsliste.csv', data: Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(`${csv}\r\n`, 'utf8')]) },
  ]
  const counter = new Map()
  for (const r of receipts) {
    const n = (counter.get(r.label) ?? 0) + 1
    counter.set(r.label, n)
    const ext = r.name.includes('.') ? r.name.slice(r.name.lastIndexOf('.')) : ''
    files.push({ name: `Belege/${r.label}_${n}_${fileSafe(r.name.replace(/\.[^.]+$/, ''))}${ext}`, data: r.bytes })
  }
  return buildZip(files)
}

export async function exportPdf ({ organization, title, period, rows, receipts }) {
  const doc = await coverPdf({ organization, title, period, rows })
  await appendReceipts(doc, receipts)
  return Buffer.from(await doc.save())
}
