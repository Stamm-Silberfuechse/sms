// Reading bank statement files for the cash book (#18): CSV exports of German banks, CAMT.053 (XML) and MT940. Pure functions, no I/O.
//   parseStatement(bytes, name) -> { format, lines, closing, period }
//     lines:   [{ booking_date, value_date, direction 'in'|'out', amount_cents, counterparty, iban, purpose, reference }]
//     closing: { cents, date } the closing balance the file reports (CAMT, MT940), else null
//   fingerprints(lines) -> a stable hash per row (date, amount, direction, texts, reference + the how-many-th identical row), so a row of an
//     overlapping file is recognized as a duplicate while two equal payments on one day stay two rows
import { createHash } from 'node:crypto'

export class StatementError extends Error {}

const MAX_LINES = 5000

// ------------------------------------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------------------------------------
function decode (bytes) {
  const buf = Buffer.from(bytes)
  const text = buf.toString('utf8')
  // not UTF-8 (many German CSV exports are Windows-1252): read it as that
  if (text.includes('�')) {
    try {
      return new TextDecoder('windows-1252').decode(buf)
    } catch {
      return buf.toString('latin1')
    }
  }
  return text.replace(/^\uFEFF/, '')
}

const squash = s => String(s ?? '').replaceAll(/\s+/g, ' ').trim()

/** "1.234,56", "-12,50", "1,234.56", "12.50", "12,50 EUR", "12,50 S" -> cents (signed), or null */
export function parseAmount (raw) {
  let s = String(raw ?? '').replaceAll(/\s|€|EUR/gi, '')
  let sign = 1
  if (/[SH]$/i.test(s)) {
    sign = /S$/i.test(s) ? -1 : 1
    s = s.slice(0, -1)
  }
  if (s.startsWith('-')) {
    sign = -sign
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  } else if (s.endsWith('-')) {
    sign = -sign
    s = s.slice(0, -1)
  }
  if (!/^\d[\d.,']*$/.test(s)) {
    return null
  }
  const comma = s.lastIndexOf(',')
  const dot = s.lastIndexOf('.')
  // the last separator followed by one or two digits is the decimal one
  let whole = s
  let frac = ''
  const sep = Math.max(comma, dot)
  if (sep !== -1 && s.length - sep - 1 <= 2) {
    whole = s.slice(0, sep)
    frac = s.slice(sep + 1)
  }
  whole = whole.replaceAll(/[.,']/g, '')
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(frac)) {
    return null
  }
  return sign * (Number(whole) * 100 + Number(frac.padEnd(2, '0')))
}

/** "31.12.2026", "31.12.26", "2026-12-31", "31/12/2026", "20261231" -> "2026-12-31", or null */
export function parseDate (raw) {
  const s = String(raw ?? '').trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  let y, mo, d
  if (m) {
    [, y, mo, d] = m
  } else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(s))) {
    [, d, mo, y] = m
    if (y.length === 2) {
      y = `20${y}`
    }
  } else if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) {
    [, y, mo, d] = m
  } else {
    return null
  }
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso
}

function cleanIban (raw) {
  const s = String(raw ?? '').replaceAll(/\s+/g, '').toUpperCase()
  return /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) ? s : ''
}

function line ({ booking_date: bookingDate, value_date: valueDate, cents, counterparty, iban, purpose, reference }) {
  return {
    booking_date: bookingDate,
    value_date: valueDate || null,
    direction: cents < 0 ? 'out' : 'in',
    amount_cents: Math.abs(cents),
    counterparty: squash(counterparty).slice(0, 200),
    iban: cleanIban(iban),
    purpose: squash(purpose).slice(0, 1000),
    reference: squash(reference === 'NOTPROVIDED' ? '' : reference).slice(0, 200),
  }
}

function period (lines) {
  const days = lines.map(l => l.booking_date).toSorted()
  return days.length > 0 ? { from: days[0], to: days.at(-1) } : null
}

// ------------------------------------------------------------------------------------------------
// CSV
// ------------------------------------------------------------------------------------------------
/** rows of a CSV text (quotes, doubled quotes, line breaks inside quotes) */
export function csvRows (text, sep) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') {
        quoted = false
      } else {
        cell += c
      }
    } else {
      switch (c) {
        case '"': {
          quoted = true

          break
        }
        case sep: {
          row.push(cell)
          cell = ''

          break
        }
        case '\n':
        case '\r': {
          if (c === '\r' && text[i + 1] === '\n') {
            i++
          }
          row.push(cell)
          rows.push(row)
          row = []
          cell = ''

          break
        }
        default: {
          cell += c
        }
      }
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter(r => r.some(c => c.trim() !== ''))
}

function norm (s) {
  return String(s).toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss').replaceAll(/\(.*?\)/g, '').replaceAll(/[^a-z0-9/ -]/g, ' ').replaceAll(/\s+/g, ' ').trim()
}

// column names of German bank exports (Sparkasse, Volksbank, DKB, ING, Postbank, Commerzbank, GLS, N26, ...), most specific first
const COLUMNS = {
  booking: ['buchungstag', 'buchungsdatum', 'buchung', 'datum', 'booking date', 'date', 'umsatztag'],
  value: ['valutadatum', 'valuta', 'wertstellung', 'wertstellungsdatum', 'value date'],
  amount: ['betrag', 'umsatz', 'betrag eur', 'amount', 'umsatz in eur', 'betrag in eur'],
  debit: ['soll', 'ausgang', 'belastung', 'debit'],
  credit: ['haben', 'eingang', 'gutschrift', 'credit'],
  sign: ['soll/haben', 's/h', 'soll haben'],
  counterparty: [
    'beguenstigter/zahlungspflichtiger', 'name zahlungsbeteiligter', 'zahlungsempfaenger/in', 'zahlungsempfaenger', 'auftraggeber/beguenstigter',
    'auftraggeber / beguenstigter', 'beguenstigter / zahlungspflichtiger', 'zahlungspflichtige/r', 'empfaenger', 'auftraggeber', 'beguenstigter',
    'name', 'gegenpartei', 'payee', 'counterparty', 'partner name',
  ],
  iban: ['kontonummer/iban', 'iban zahlungsbeteiligter', 'iban auftraggeber', 'iban', 'kontonummer', 'gegenkonto', 'account number', 'partner iban'],
  purpose: ['verwendungszweck', 'vorgang/verwendungszweck', 'zahlungsreferenz', 'payment reference', 'purpose', 'beschreibung', 'buchungsdetails'],
  reference: ['kundenreferenz', 'end-to-end-referenz', 'end to end referenz', 'referenz', 'reference'],
  status: ['status', 'buchungsstatus', 'info'],
}

function findColumns (header) {
  const names = header.map(h => norm(h))
  const used = new Set()
  const col = {}
  for (const [key, options] of Object.entries(COLUMNS)) {
    for (const option of options) {
      const i = names.findIndex((n, j) => !used.has(j) && (n === option || (option.length > 4 && n.startsWith(option))))
      if (i !== -1) {
        col[key] = i
        used.add(i)
        break
      }
    }
  }
  return col
}

function parseCsv (text) {
  const first = text.split(/\r?\n/).slice(0, 30)
  const sep = [';', '\t', ','].map(s => [s, first.reduce((n, l) => n + l.split(s).length - 1, 0)]).toSorted((a, b) => b[1] - a[1])[0][0]
  const rows = csvRows(text, sep)
  // the header: the first row that names a date and an amount (some banks put account details above it)
  let start = -1
  let col = {}
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const c = findColumns(rows[i])
    if (c.booking !== undefined && (c.amount !== undefined || (c.debit !== undefined && c.credit !== undefined))) {
      start = i
      col = c
      break
    }
  }
  if (start === -1) {
    throw new StatementError('In der CSV-Datei fehlt eine Kopfzeile mit Datum und Betrag (z. B. „Buchungstag“ und „Betrag“).')
  }
  const lines = []
  for (const row of rows.slice(start + 1)) {
    const cell = key => (col[key] === undefined ? '' : String(row[col[key]] ?? '').trim())
    if (/vorgemerkt|pending|offen/i.test(cell('status'))) {
      continue
    }
    const date = parseDate(cell('booking'))
    let cents
    if (col.amount === undefined) {
      const debit = parseAmount(cell('debit'))
      const credit = parseAmount(cell('credit'))
      cents = credit ? Math.abs(credit) : (debit ? -Math.abs(debit) : null)
    } else {
      cents = parseAmount(cell('amount'))
      if (cents !== null && /^S/i.test(cell('sign'))) {
        cents = -Math.abs(cents)
      }
    }
    if (!date || !cents) {
      // closing lines, totals and empty rows
      continue
    }
    lines.push(line({
      booking_date: date, value_date: parseDate(cell('value')), cents, counterparty: cell('counterparty'), iban: cell('iban'),
      purpose: cell('purpose'), reference: cell('reference'),
    }))
  }
  return { format: 'csv', lines, closing: null }
}

// ------------------------------------------------------------------------------------------------
// CAMT.053 (XML)
// ------------------------------------------------------------------------------------------------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
function unescapeXml (s) {
  return s.replaceAll(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1))
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e] ?? m
  })
}

/** a small XML tree: { name (without namespace prefix), attrs, children, text }; enough for bank files (no DTD) */
export function parseXml (text) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m
  while ((m = re.exec(text))) {
    const top = stack.at(-1)
    if (m[1] !== undefined) {
      top.text += m[1]
    } else if (m[6] !== undefined) {
      top.text += unescapeXml(m[6])
    } else if (m[3]) {
      const name = m[3].replace(/^.*:/, '')
      if (m[2] === '/') {
        if (stack.length > 1 && top.name === name) {
          stack.pop()
        } else {
          throw new StatementError('Die XML-Datei ist nicht wohlgeformt.')
        }
      } else {
        const attrs = {}
        for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          attrs[a[1].replace(/^.*:/, '')] = unescapeXml(a[2] ?? a[3])
        }
        const node = { name, attrs, children: [], text: '' }
        top.children.push(node)
        if (!m[5]) {
          stack.push(node)
        }
      }
    }
  }
  return root
}

const kids = (node, name) => (node?.children ?? []).filter(c => c.name === name)
const kid = (node, ...path) => path.reduce((n, p) => kids(n, p)[0], node)
const txt = (node, ...path) => squash(kid(node, ...path)?.text)
function all (node, name) {
  const out = []
  const walk = n => {
    for (const c of n.children) {
      if (c.name === name) {
        out.push(c)
      }
      walk(c)
    }
  }
  walk(node)
  return out
}

function camtCents (amtNode, ind) {
  const cents = parseAmount(amtNode?.text?.trim().replace('.', ','))
  return cents === null ? null : (ind === 'DBIT' ? -cents : cents)
}

/** the rows of one CAMT entry (one, or one per payment of a batch) appended to lines */
function camtEntry (ntry, lines) {
  if (txt(ntry, 'Sts') === 'PDNG' || txt(ntry, 'Sts', 'Cd') === 'PDNG') {
    return
  }
  const ind = txt(ntry, 'CdtDbtInd')
  const date = parseDate(txt(ntry, 'BookgDt', 'Dt') || txt(ntry, 'BookgDt', 'DtTm'))
  const valueDate = parseDate(txt(ntry, 'ValDt', 'Dt') || txt(ntry, 'ValDt', 'DtTm'))
  const details = all(ntry, 'TxDtls')
  // a batch (e.g. a direct debit file) can list each payment; one row per payment then, else one per entry
  const parts = details.length > 1 && details.every(d => kid(d, 'Amt') || kid(d, 'AmtDtls')) ? details : [details[0]]
  for (const tx of parts) {
    const amt = details.length > 1 && parts.length > 1 ? (kid(tx, 'Amt') ?? kid(tx, 'AmtDtls', 'TxAmt', 'Amt')) : kid(ntry, 'Amt')
    const cents = camtCents(amt, txt(tx, 'CdtDbtInd') || ind)
    if (!date || !cents) {
      continue
    }
    // the other party: the debtor of an incoming payment, the creditor of an outgoing one
    const other = ind === 'CRDT' ? 'Dbtr' : 'Cdtr'
    const parties = kid(tx, 'RltdPties')
    const name = txt(parties, other, 'Nm') || txt(parties, other, 'Pty', 'Nm') || txt(parties, `Ultmt${other}`, 'Nm')
    const iban = txt(parties, `${other}Acct`, 'Id', 'IBAN')
    const purpose = kids(kid(tx, 'RmtInf'), 'Ustrd').map(u => squash(u.text)).join(' ') || txt(ntry, 'AddtlNtryInf')
    const reference = txt(tx, 'Refs', 'EndToEndId') || txt(tx, 'Refs', 'MndtId') || txt(ntry, 'AcctSvcrRef')
    lines.push(line({ booking_date: date, value_date: valueDate, cents, counterparty: name, iban, purpose, reference }))
  }
}

function parseCamt (text) {
  const doc = parseXml(text)
  const statements = [...all(doc, 'Stmt'), ...all(doc, 'Rpt')]
  if (statements.length === 0) {
    throw new StatementError('Die XML-Datei ist kein CAMT-Kontoauszug (camt.053 oder camt.052).')
  }
  const lines = []
  let closing = null
  for (const st of statements) {
    for (const bal of kids(st, 'Bal')) {
      const code = txt(bal, 'Tp', 'CdOrPrtry', 'Cd')
      if (code === 'CLBD' || code === 'CLAV') {
        const cents = camtCents(kid(bal, 'Amt'), txt(bal, 'CdtDbtInd'))
        const date = parseDate(txt(bal, 'Dt', 'Dt') || txt(bal, 'Dt', 'DtTm'))
        if (cents !== null && date && (code === 'CLBD' || !closing) && (!closing || date >= closing.date)) {
          closing = { cents, date }
        }
      }
    }
    for (const ntry of kids(st, 'Ntry')) {
      camtEntry(ntry, lines)
    }
  }
  return { format: 'camt', lines, closing }
}

// ------------------------------------------------------------------------------------------------
// MT940
// ------------------------------------------------------------------------------------------------
function mt940Fields (text) {
  const fields = []
  for (const raw of text.split(/\r?\n/)) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(raw)
    if (m) {
      fields.push({ tag: m[1], value: m[2] })
    } else if (fields.length > 0 && !/^-\}?$/.test(raw.trim()) && !/^\{/.test(raw)) {
      fields.at(-1).value += `\n${raw}`
    }
  }
  return fields
}

/** the German structured :86: field: ?00 posting text, ?20-?29 and ?60-?63 purpose, ?31 IBAN/account, ?32/?33 name */
export function mt940Details (value) {
  const flat = value.replaceAll(/\r?\n/g, '')
  if (!/^\d{3}\?/.test(flat)) {
    return { purpose: squash(flat), name: '', iban: '', reference: '' }
  }
  const sub = {}
  for (const m of flat.slice(3).matchAll(/\?(\d{2})([^?]*)/g)) {
    sub[m[1]] = (sub[m[1]] ?? '') + m[2]
  }
  const purposeParts = Object.keys(sub).filter(k => (k >= '20' && k <= '29') || (k >= '60' && k <= '63')).toSorted().map(k => sub[k])
  let purpose = purposeParts.join('')
  // SEPA purpose keywords: EREF+ (end-to-end reference), SVWZ+ (the actual purpose), KREF+, MREF+, ...
  let reference = ''
  const keyed = [...purpose.matchAll(/(EREF|KREF|MREF|CRED|DEBT|SVWZ|ABWA|ABWE|IBAN|BIC)\+/g)]
  if (keyed.length > 0) {
    const parts = {}
    for (const [i, k] of keyed.entries()) {
      parts[k[1]] = purpose.slice(k.index + k[0].length, keyed[i + 1]?.index ?? purpose.length).trim()
    }
    reference = parts.EREF ?? ''
    purpose = parts.SVWZ ?? purpose
  }
  return { purpose: squash(purpose), name: squash(`${sub['32'] ?? ''}${sub['33'] ?? ''}`), iban: sub['31'] ?? '', reference, text: sub['00'] ?? '' }
}

function mt940Balance (value) {
  const m = /^([CD])(\d{6})[A-Z]{3}([\d,]+)/.exec(value.trim())
  if (!m) {
    return null
  }
  const cents = parseAmount(m[3])
  const date = parseDate(`20${m[2]}`)
  return cents === null || !date ? null : { cents: m[1] === 'D' ? -cents : cents, date }
}

function parseMt940 (text) {
  const fields = mt940Fields(text)
  if (!fields.some(f => f.tag === '61')) {
    throw new StatementError('Die Datei enthält keine MT940-Umsätze (Feld :61:).')
  }
  const lines = []
  let closing = null
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (f.tag === '62F' || f.tag === '62M') {
      const b = mt940Balance(f.value)
      if (b && (!closing || b.date >= closing.date)) {
        closing = b
      }
    }
    if (f.tag !== '61') {
      continue
    }
    const m = /^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])[A-Z]?([\d,]+)/.exec(f.value)
    if (!m) {
      continue
    }
    const [, yy, mm, dd, entry, mark, amount] = m
    const valueDate = parseDate(`20${yy}${mm}${dd}`)
    // the booking date has no year: the value date's, one off at the turn of the year
    let bookingDate = valueDate
    if (entry) {
      let y = Number(`20${yy}`)
      const em = Number(entry.slice(0, 2))
      if (em === 12 && Number(mm) === 1) {
        y--
      } else if (em === 1 && Number(mm) === 12) {
        y++
      }
      bookingDate = parseDate(`${y}${entry}`) ?? valueDate
    }
    const cents = parseAmount(amount)
    if (!bookingDate || !cents) {
      continue
    }
    // RC = reversal of a credit (money goes out), RD = reversal of a debit (money comes back)
    const out = mark === 'D' || mark === 'RC'
    const refMatch = /\/\/(\S+)/.exec(f.value.split('\n', 1)[0])
    const details = fields[i + 1]?.tag === '86' ? mt940Details(fields[i + 1].value) : { purpose: '', name: '', iban: '', reference: '' }
    lines.push(line({
      booking_date: bookingDate, value_date: valueDate, cents: out ? -cents : cents, counterparty: details.name, iban: details.iban,
      purpose: details.purpose || details.text, reference: details.reference || (refMatch?.[1] === 'NONREF' ? '' : (refMatch?.[1] ?? '')),
    }))
  }
  return { format: 'mt940', lines, closing }
}

// ------------------------------------------------------------------------------------------------
export function parseStatement (bytes, name = '') {
  const text = decode(bytes)
  const head = text.slice(0, 2000).trimStart()
  let result
  if (head.startsWith('<') && /camt\.05[23]|<(?:\w+:)?BkToCstmr/i.test(text.slice(0, 5000))) {
    result = parseCamt(text)
  } else if (/^(?:\{1:|:20:)|\n:20:/.test(head) || /\.(?:sta|mt940|940)$/i.test(name)) {
    result = parseMt940(text)
  } else if (head.startsWith('<')) {
    throw new StatementError('Die XML-Datei ist kein CAMT-Kontoauszug (camt.053 oder camt.052).')
  } else {
    result = parseCsv(text)
  }
  if (result.lines.length === 0) {
    throw new StatementError('In der Datei stehen keine Umsätze.')
  }
  if (result.lines.length > MAX_LINES) {
    throw new StatementError(`Die Datei hat mehr als ${MAX_LINES} Umsätze; bitte einen kürzeren Zeitraum exportieren.`)
  }
  return { ...result, period: period(result.lines) }
}

export function fingerprints (lines) {
  const seen = new Map()
  return lines.map(l => {
    const base = [l.booking_date, l.direction, l.amount_cents, norm(l.counterparty), norm(l.purpose).replaceAll(' ', ''), l.reference].join('|')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 40)
  })
}
