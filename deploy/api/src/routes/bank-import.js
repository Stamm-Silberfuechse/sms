// Importing bank statements into the cash book (#18). The file (CSV, CAMT.053, MT940; src/bank-statements.js) is read here, never stored; its rows go
// into public.ledger_bank_lines as the user (row-level security: ledger.write), the IBAN of the other party encrypted (vault.js). The rows are
// only suggestions until the treasurer decides (database functions ledger_line_draft/link/ignore, called by the app through PostgREST).
//   POST /api/ledger/bank-import?org=&account=&name=   the file as the request body (5 MB) -> counts, closing balance of the file and of the books
//   GET  /api/ledger/bank-lines?org=&account=&show=open|all
//        rows (without IBAN, only its last four characters) with suggestions: matching bookings, and for incoming money the open claims
//        (yearly fees, participation fees; only with fees.read). A member's IBAN from their bank details counts only when the user may read
//        those (row-level security), and comparing them is logged.
import { randomUUID } from 'node:crypto'
import { dueCandidates, entryCandidates } from '../bank-match.js'
import { fingerprints, parseStatement, StatementError } from '../bank-statements.js'
import { HttpError } from '../errors.js'
import { createMfa } from '../mfa.js'
import { context, openObject, personRow } from '../vault.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_FILE = 5 * 1024 * 1024

const ibanContext = (org, id) => context(org, 'ledger-bank', 'iban', id)

export default async function bankImport (app, { db, vault, mfa = createMfa({ required: false }) }) {
  app.addContentTypeParser(
    ['application/octet-stream', 'text/csv', 'application/xml', 'text/xml'],
    { parseAs: 'buffer', bodyLimit: MAX_FILE + 1024 },
    (_req, body, done) => done(null, body),
  )

  app.post('/api/ledger/bank-import', async (req, reply) => {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
    const { org, account } = req.query
    const name = String(req.query.name ?? '').trim().slice(0, 200) || 'Kontoauszug'
    const bytes = req.body
    if (!UUID.test(org ?? '') || !UUID.test(account ?? '') || !Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new HttpError(400, 'Bitte ein Konto und eine Datei angeben.')
    }
    let parsed
    try {
      parsed = parseStatement(bytes, name)
    } catch (error) {
      if (error instanceof StatementError) {
        throw new HttpError(422, error.message)
      }
      throw error
    }
    const prints = fingerprints(parsed.lines)
    const importId = randomUUID()
    const result = await db.asUser(req.claims, async tx => {
      const [acc] = await tx`select id from public.ledger_accounts where id = ${account} and organization_id = ${org}`
      if (!acc) {
        throw new HttpError(404, 'Dieses Konto gibt es nicht, oder du darfst es nicht sehen.')
      }
      await tx`
        insert into public.ledger_bank_imports (id, organization_id, account_id, name, format, period_from, period_to, closing_cents, closing_date, created_by)
        values (${importId}, ${org}, ${account}, ${name}, ${parsed.format}, ${parsed.period?.from ?? null}, ${parsed.period?.to ?? null},
          ${parsed.closing?.cents ?? null}, ${parsed.closing?.date ?? null}, ${req.claims.sub})`
      let added = 0
      for (const [i, l] of parsed.lines.entries()) {
        const id = randomUUID()
        const iban = l.iban ? vault.seal(l.iban, ibanContext(org, id)) : null
        const rows = await tx`
          insert into public.ledger_bank_lines (id, organization_id, account_id, import_id, booking_date, value_date, direction, amount_cents,
            counterparty, iban, iban_hint, purpose, reference, fingerprint, created_by)
          values (${id}, ${org}, ${account}, ${importId}, ${l.booking_date}, ${l.value_date}, ${l.direction}, ${l.amount_cents},
            ${l.counterparty}, ${iban}, ${l.iban.slice(-4)}, ${l.purpose}, ${l.reference}, ${prints[i]}, ${req.claims.sub})
          on conflict (account_id, fingerprint) do nothing
          returning id`
        added += rows.length
      }
      await tx`update public.ledger_bank_imports set lines_total = ${parsed.lines.length}, lines_new = ${added} where id = ${importId}`
      const [book] = parsed.closing
        ? await tx`select public.ledger_book_balance(${account}, ${parsed.closing.date}) as cents`
        : [null]
      return { added, book: book ? Number(book.cents) : null }
    })
    await db.logEvent(org, req.claims.sub, 'ledger.bank.import', 'ledger', name,
      { format: parsed.format, lines: parsed.lines.length, new: result.added }, { import_id: importId })
    return reply.code(201).send({
      id: importId,
      format: parsed.format,
      total: parsed.lines.length,
      added: result.added,
      duplicates: parsed.lines.length - result.added,
      period: parsed.period,
      closing: parsed.closing,
      book_cents: result.book,
    })
  })

  app.get('/api/ledger/bank-lines', async req => {
    const { org, account } = req.query
    const all = req.query.show === 'all'
    if (!UUID.test(org ?? '') || (account !== undefined && account !== '' && !UUID.test(account))) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const acc = account || null
    const data = await db.asUser(req.claims, async tx => {
      const lines = await tx`
        select l.id, l.account_id, l.import_id, l.booking_date::text, l.value_date::text, l.direction, l.amount_cents::bigint, l.counterparty, l.iban,
          l.iban_hint, l.purpose, l.reference, l.status, l.entry_id,
          e.status as entry_status, e.text as entry_text, e.receipt_no as entry_receipt_no, e.year as entry_year
        from public.ledger_bank_lines l left join public.ledger_entries e on e.id = l.entry_id
        where l.organization_id = ${org} and (${acc}::uuid is null or l.account_id = ${acc}::uuid)
          and (${all} or (l.status = 'open' and (l.entry_id is null or e.status <> 'reversed')))
        order by l.booking_date desc, l.id
        limit 1000`
      const imports = await tx`
        select i.id, i.account_id, i.name, i.format, i.lines_total, i.lines_new, i.period_from::text, i.period_to::text, i.closing_cents::bigint,
          i.closing_date::text, i.created_at,
          case when i.closing_date is not null then public.ledger_book_balance(i.account_id, i.closing_date) end as book_cents
        from public.ledger_bank_imports i
        where i.organization_id = ${org} and (${acc}::uuid is null or i.account_id = ${acc}::uuid)
        order by i.created_at desc limit 20`
      if (lines.length === 0) {
        return { lines, imports, entries: [], dues: [], banks: [], fees: false }
      }
      const days = lines.map(l => l.booking_date).toSorted()
      const entries = await tx`
        select e.id, e.account_id, e.entry_date::text, e.direction, e.amount_cents::bigint, e.text, e.status, e.receipt_no, e.year
        from public.ledger_entries e
        where e.organization_id = ${org} and e.kind = 'entry' and e.status <> 'reversed'
          and e.entry_date between ${days[0]}::date - 7 and ${days.at(-1)}::date + 7
          and not exists (select 1 from public.ledger_bank_lines b where b.entry_id = e.id)`
      // claims need fees.read too; without it there are simply no claim suggestions
      let dues = []
      let fees = true
      try {
        dues = await tx.savepoint(sp => sp`select kind, ref_id, person_id, person_name, label, amount_cents::bigint, paid, entry_id, year from public.ledger_dues(${org})`)
      } catch (error) {
        if (error?.code !== '42501') {
          throw error
        }
        fees = false
      }
      const persons = [...new Set(dues.filter(d => !d.paid).map(d => d.person_id).filter(Boolean))]
      // members' IBANs are compared only after a sign-in with a second factor (#117); suggestions by name and amount stay
      const banks = mfa.ok(req.claims) && persons.length > 0 && lines.some(l => l.iban)
        ? await tx`select person_id, data from public.person_details where organization_id = ${org} and section = 'bank' and person_id = any (${persons}::uuid[])`
        : []
      return { lines, imports, entries, dues, banks, fees }
    })

    // IBANs: the rows' (encrypted here) and the members' from their bank details, compared only on the server
    const ibanPersons = new Map()
    if (vault.configured && data.banks.length > 0) {
      for (const b of data.banks) {
        try {
          const iban = String(openObject(vault, b.data, { org, section: 'bank', row: personRow(b.person_id) }).values?.iban ?? '').replaceAll(/\s+/g, '').toUpperCase()
          if (iban) {
            ibanPersons.set(iban, (ibanPersons.get(iban) ?? new Set()).add(b.person_id))
          }
        } catch {
          // a value under an unknown key: no suggestion from it
        }
      }
      await db.logEvent(org, req.claims.sub, 'ledger.bank.match', 'ledger', '', { persons: data.banks.length }, {})
    }
    const assigned = new Set(data.dues.filter(d => d.entry_id).map(d => d.entry_id))
    const lines = data.lines.map(l => {
      let iban = ''
      if (l.iban && vault.configured && ibanPersons.size > 0) {
        try {
          iban = vault.open(l.iban, ibanContext(org, l.id))
        } catch {
          iban = ''
        }
      }
      const row = { ...l, iban: undefined, amount_cents: Number(l.amount_cents) }
      const entries = l.entry_id || l.status !== 'open' ? [] : entryCandidates(row, data.entries)
      // claims: for incoming rows without a booking yet, or whose booking has no claim assigned
      const dues = l.status === 'open' && (!l.entry_id || !assigned.has(l.entry_id)) ? dueCandidates({ ...row, iban }, data.dues, ibanPersons) : []
      return { ...row, suggestions: { entries, dues } }
    }).filter(l => all || !l.entry_id || l.entry_status !== 'booked' || l.suggestions.dues.length > 0)
    return {
      lines,
      imports: data.imports.map(i => ({
        ...i, closing_cents: i.closing_cents === null ? null : Number(i.closing_cents), book_cents: i.book_cents === null ? null : Number(i.book_cents),
      })),
      fees: data.fees,
    }
  })
}
