import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dueCandidates, entryCandidates } from '../src/bank-match.js'
import { csvRows, fingerprints, mt940Details, parseAmount, parseDate, parseStatement, parseXml } from '../src/bank-statements.js'

// made-up statements in the formats German banks export (no real accounts: the IBANs are the standard examples)
const SPARKASSE_CSV = [
  '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"',
  '"DE02120300000000202051";"02.03.26";"02.03.26";"GUTSCHR. UEBERW.";"Beitrag 2026 Max Muster";"Erika Muster";"DE89370400440532013000";"COBADEFFXXX";"48,00";"EUR";"Umsatz gebucht"',
  '"DE02120300000000202051";"03.03.26";"03.03.26";"KARTENZAHLUNG";"Baumarkt Material";"Baumarkt GmbH";"";"";"-1.019,99";"EUR";"Umsatz gebucht"',
  '"DE02120300000000202051";"04.03.26";"04.03.26";"GUTSCHR. UEBERW.";"Sommerlager Lisa";"Peter Beispiel";"DE75512108001245126199";"";"120,00";"EUR";"Umsatz vorgemerkt"',
].join('\r\n')

const DKB_CSV = [
  '"Konto:";"DE02120300000000202051"',
  '"Kontostand vom 31.03.2026:";"1.234,56 EUR"',
  '',
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
  '"05.03.26";"05.03.26";"Gebucht";"Erika Muster";"Stamm";"Beitrag Max";"Eingang";"DE89 3704 0044 0532 0130 00";"48";"";"";"E2E-1"',
  '"06.03.26";"06.03.26";"Vorgemerkt";"Stamm";"Shop";"Zelt";"Ausgang";"";"-200";"";"";""',
].join('\n')

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt>
  <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-02-28</Dt></Dt></Bal>
  <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1028.01</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-03-31</Dt></Dt></Bal>
  <Ntry><Amt Ccy="EUR">48.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-03-02</Dt></BookgDt><ValDt><Dt>2026-03-02</Dt></ValDt>
    <NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
      <RltdPties><Dbtr><Pty><Nm>Erika Muster</Nm></Pty></Dbtr><DbtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></DbtrAcct></RltdPties>
      <RmtInf><Ustrd>Beitrag 2026</Ustrd><Ustrd>Max Muster &amp; Co</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
  <Ntry><Amt Ccy="EUR">19.99</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-03-03</Dt></BookgDt>
    <NtryDtls><TxDtls><Refs><EndToEndId>RE-77</EndToEndId></Refs><RltdPties><Cdtr><Nm>Baumarkt GmbH</Nm></Cdtr></RltdPties>
      <RmtInf><Ustrd>Material</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
  <Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts><BookgDt><Dt>2026-03-04</Dt></BookgDt></Ntry>
</Stmt></BkToCstmrStmt></Document>`

const MT940 = [
  ':20:STARTUMSE',
  ':25:12030000/0000202051',
  ':28C:00000/001',
  ':60F:C260228EUR1000,00',
  ':61:2603020302CR48,00NTRFNONREF',
  ':86:166?00GUTSCHR. UEBERWEISUNG?20EREF+NOTPROVIDED?21SVWZ+Beitrag 2026 Max?22 Muster?30COBADEFFXXX?31DE89370400440532013000?32Erika Muster',
  ':61:2603030303DR19,99NDDTRE-77//BANKREF1',
  ':86:105?00LASTSCHRIFT?20Material?32Baumarkt GmbH',
  ':61:2512311231RC10,00NTRFNONREF',
  ':86:Storno einer Gutschrift',
  ':62F:C260331EUR1018,01',
  '-',
].join('\r\n')

test('amounts and dates in the German and the international spelling', () => {
  assert.equal(parseAmount('1.234,56'), 123_456)
  assert.equal(parseAmount('-12,5'), -1250)
  assert.equal(parseAmount('1,234.56'), 123_456)
  assert.equal(parseAmount('48'), 4800)
  assert.equal(parseAmount('12,50 S'), -1250)
  assert.equal(parseAmount('12,50-'), -1250)
  assert.equal(parseAmount('1.234'), 123_400)
  assert.equal(parseAmount('abc'), null)
  assert.equal(parseDate('02.03.26'), '2026-03-02')
  assert.equal(parseDate('2026-03-02T10:00:00'), '2026-03-02')
  assert.equal(parseDate('31.02.2026'), null)
  assert.deepEqual(csvRows('a;"b;""c"""\r\n"x\ny";z\n', ';'), [['a', 'b;"c"'], ['x\ny', 'z']])
})

test('CSV of a savings bank: header found, booked rows only, signs and IBAN', () => {
  const r = parseStatement(Buffer.from(SPARKASSE_CSV, 'latin1'), 'umsaetze.csv')
  assert.equal(r.format, 'csv')
  assert.equal(r.lines.length, 2, 'the pending row is left out')
  assert.deepEqual(r.lines[0], {
    booking_date: '2026-03-02', value_date: '2026-03-02', direction: 'in', amount_cents: 4800, counterparty: 'Erika Muster',
    iban: 'DE89370400440532013000', purpose: 'Beitrag 2026 Max Muster', reference: '',
  })
  assert.equal(r.lines[1].direction, 'out')
  assert.equal(r.lines[1].amount_cents, 101_999)
  assert.deepEqual(r.period, { from: '2026-03-02', to: '2026-03-03' })
  assert.equal(r.closing, null)
})

test('CSV with account details above the header (DKB), umlauts in UTF-8', () => {
  const r = parseStatement(Buffer.from(DKB_CSV, 'utf8'), 'dkb.csv')
  assert.equal(r.lines.length, 1)
  assert.equal(r.lines[0].iban, 'DE89370400440532013000')
  assert.equal(r.lines[0].reference, 'E2E-1')
  assert.equal(r.lines[0].amount_cents, 4800)
})

test('CAMT.053: entries, parties, purpose, closing balance, pending left out', () => {
  const r = parseStatement(Buffer.from(CAMT), 'auszug.xml')
  assert.equal(r.format, 'camt')
  assert.equal(r.lines.length, 2)
  assert.equal(r.lines[0].counterparty, 'Erika Muster')
  assert.equal(r.lines[0].iban, 'DE89370400440532013000')
  assert.equal(r.lines[0].purpose, 'Beitrag 2026 Max Muster & Co')
  assert.equal(r.lines[0].reference, '')
  assert.equal(r.lines[1].direction, 'out')
  assert.equal(r.lines[1].amount_cents, 1999)
  assert.equal(r.lines[1].reference, 'RE-77')
  assert.deepEqual(r.closing, { cents: 102_801, date: '2026-03-31' })
  assert.equal(parseXml('<a x="1"><b>t</b><c/></a>').children.at(0).children.length, 2)
})

test('MT940: structured :86:, booking date over the turn of the year, reversals, closing balance', () => {
  const r = parseStatement(Buffer.from(MT940), 'auszug.sta')
  assert.equal(r.format, 'mt940')
  assert.equal(r.lines.length, 3)
  assert.deepEqual(r.lines[0], {
    booking_date: '2026-03-02', value_date: '2026-03-02', direction: 'in', amount_cents: 4800, counterparty: 'Erika Muster',
    iban: 'DE89370400440532013000', purpose: 'Beitrag 2026 Max Muster', reference: '',
  })
  assert.equal(r.lines[1].counterparty, 'Baumarkt GmbH')
  assert.equal(r.lines[1].reference, 'BANKREF1')
  assert.equal(r.lines[2].direction, 'out', 'RC: a credit taken back')
  assert.equal(r.lines[2].booking_date, '2025-12-31')
  assert.equal(r.lines[2].purpose, 'Storno einer Gutschrift')
  assert.deepEqual(r.closing, { cents: 101_801, date: '2026-03-31' })
  assert.equal(mt940Details('820?20Hallo').purpose, 'Hallo')
})

test('files without rows or of another kind are refused in German', () => {
  assert.throws(() => parseStatement(Buffer.from('Name;Wert\nx;1\n'), 'x.csv'), /Kopfzeile/)
  assert.throws(() => parseStatement(Buffer.from('<html><body/></html>'), 'x.xml'), /CAMT/)
  assert.throws(() => parseStatement(Buffer.from('Buchungstag;Betrag\n'), 'x.csv'), /keine Umsätze/)
})

test('fingerprints: the same row in two files is the same, two equal payments on one day are two', () => {
  const a = parseStatement(Buffer.from(SPARKASSE_CSV, 'latin1')).lines
  const b = parseStatement(Buffer.from(CAMT)).lines
  assert.equal(fingerprints([a[0]])[0], fingerprints([a[0], a[1]])[0])
  const twice = fingerprints([a[0], a[0]])
  assert.notEqual(twice[0], twice[1])
  assert.notEqual(fingerprints([a[0]])[0], fingerprints([b[1]])[0])
})

test('suggestions: bookings of the same amount nearby, claims ranked by IBAN and names', () => {
  const line = { account_id: 'acc', booking_date: '2026-03-02', direction: 'in', amount_cents: 4800, counterparty: 'Erika Muster', purpose: 'Beitrag 2026 Max', iban: 'DE89370400440532013000' }
  const entries = [
    { id: 'e1', account_id: 'acc', entry_date: '2026-03-01', direction: 'in', amount_cents: 4800, text: 'Beitrag', status: 'booked' },
    { id: 'e2', account_id: 'acc', entry_date: '2026-03-20', direction: 'in', amount_cents: 4800, text: 'zu spät', status: 'booked' },
    { id: 'e3', account_id: 'other', entry_date: '2026-03-02', direction: 'in', amount_cents: 4800, text: 'anderes Konto', status: 'booked' },
    { id: 'e4', account_id: 'acc', entry_date: '2026-03-02', direction: 'out', amount_cents: 4800, text: 'Ausgabe', status: 'draft' },
  ]
  assert.deepEqual(entryCandidates(line, entries).map(c => c.id), ['e1'])
  const dues = [
    { kind: 'fee', ref_id: 'f1', person_id: 'p1', person_name: 'Max Muster', label: 'Beitrag 2026', amount_cents: 4800, paid: false, year: 2026 },
    { kind: 'fee', ref_id: 'f2', person_id: 'p2', person_name: 'Lena Andere', label: 'Beitrag 2026', amount_cents: 4800, paid: false, year: 2026 },
    { kind: 'fee', ref_id: 'f3', person_id: 'p3', person_name: 'Max Muster', label: 'Beitrag 2025', amount_cents: 4800, paid: true, year: 2025 },
    { kind: 'event', ref_id: 'r1', person_id: 'p1', person_name: 'Max Muster', label: 'Teilnahme: Sommerlager', amount_cents: 12_000, paid: false, year: 2026 },
  ]
  const found = dueCandidates(line, dues)
  assert.deepEqual(found.map(c => c.ref_id), ['f1'])
  assert.deepEqual(found[0].why, ['Nachname', 'Vorname', '„Beitrag“', '2026'])
  // an IBAN known from a member's bank details is enough on its own
  const byIban = dueCandidates({ ...line, counterparty: 'Konto', purpose: 'Zahlung' }, dues, new Map([['DE89370400440532013000', new Set(['p2'])]]))
  assert.deepEqual(byIban.map(c => c.ref_id), ['f2'])
  assert.deepEqual(dueCandidates({ ...line, direction: 'out' }, dues), [])
  const camp = dueCandidates({ ...line, amount_cents: 12_000, counterparty: 'P. Muster', purpose: 'Sommerlager' }, dues)
  assert.deepEqual(camp.map(c => c.ref_id), ['r1'])
})
