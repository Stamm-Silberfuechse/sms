// Suggestions for imported bank rows (#18), pure functions:
//   entryCandidates(line, entries, taken)  bookings of the same account with the same direction and amount, at most 7 days apart (closest first)
//   dueCandidates(line, dues, ibanPersons) open claims (yearly fee, participation fee) with the same amount, ranked by how well the row names
//                                          the member: IBAN known from the member's bank details, last and first name, "Beitrag", event title, year
// A suggestion is only a suggestion: the treasurer decides (link, draft, assign).

const DAY = 86_400_000
const STOP = new Set(['und', 'der', 'die', 'das', 'fuer', 'von', 'zum', 'zur', 'mit', 'beitrag', 'teilnahme', 'lager', 'fahrt'])

export function fold (s) {
  return String(s ?? '').toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss').normalize('NFKD').replaceAll(/\p{M}/gu, '').replaceAll(/[^a-z0-9]+/g, ' ').trim()
}

const hasWord = (hay, word) => word.length >= 2 && ` ${hay} `.includes(` ${word} `)

export function entryCandidates (line, entries, taken = new Set()) {
  const day = Date.parse(line.booking_date)
  return entries
    .filter(e => e.account_id === line.account_id && e.direction === line.direction && Number(e.amount_cents) === Number(line.amount_cents)
      && e.status !== 'reversed' && !taken.has(e.id))
    .map(e => ({ entry: e, days: Math.abs(Date.parse(e.entry_date) - day) / DAY }))
    .filter(c => c.days <= 7)
    .toSorted((a, b) => a.days - b.days || String(a.entry.id).localeCompare(String(b.entry.id)))
    .slice(0, 3)
    .map(c => ({ id: c.entry.id, entry_date: c.entry.entry_date, text: c.entry.text, status: c.entry.status, receipt_no: c.entry.receipt_no ?? null, year: c.entry.year ?? null }))
}

/** how well a row fits a claim: points and the reasons in words */
export function dueScore (line, due, ibanPersons = new Map()) {
  const purpose = fold(line.purpose)
  const hay = `${fold(line.counterparty)} ${purpose}`
  const words = fold(due.person_name).split(' ').filter(Boolean)
  const first = words[0] ?? ''
  const last = words.at(-1) ?? ''
  let score = 0
  const why = []
  if (line.iban && ibanPersons.get(line.iban)?.has(due.person_id)) {
    score += 5
    why.push('IBAN aus den Bankdaten')
  }
  if (words.length > 1 && hasWord(hay, last)) {
    score += 3
    why.push('Nachname')
  }
  if (first && hasWord(hay, first)) {
    score += 3
    why.push('Vorname')
  }
  if (due.kind === 'fee' && /\b(?:beitrag|mitglied|jahresbeitrag)/.test(purpose)) {
    score += 1
    why.push('„Beitrag“')
  }
  if (due.kind === 'event') {
    const title = fold(String(due.label ?? '').replace(/^Teilnahme:\s*/, '')).split(' ').filter(w => w.length >= 4 && !STOP.has(w))
    if (title.some(w => hasWord(purpose, w))) {
      score += 2
      why.push('Termin')
    }
  }
  if (due.year && hasWord(purpose, String(due.year))) {
    score += 1
    why.push(String(due.year))
  }
  return { score, why }
}

export function dueCandidates (line, dues, ibanPersons = new Map()) {
  if (line.direction !== 'in') {
    return []
  }
  return dues
    .filter(d => !d.paid && Number(d.amount_cents) === Number(line.amount_cents))
    .map(d => ({ due: d, ...dueScore(line, d, ibanPersons) }))
    .filter(c => c.score >= 3)
    .toSorted((a, b) => b.score - a.score || String(a.due.person_name).localeCompare(String(b.due.person_name), 'de'))
    .slice(0, 3)
    .map(c => ({ kind: c.due.kind, ref_id: c.due.ref_id, person_name: c.due.person_name, label: c.due.label, score: c.score, why: c.why }))
}
