import { spawn } from 'node:child_process'
// Finances (Kassenwart): SEPA direct debits of the yearly fees.
//   POST   /api/finance/sepa                 build the XML for the open fees of a year (fees.write and bank.read)
//   GET    /api/finance/sepa/:id/xml?org=     download a run's XML again (fees.read)
//   DELETE /api/finance/sepa/:id?org=&note=  undo a run: its fees are open again; up to 7 days old it is deleted, older it is marked as
//                                            cancelled (note = the reason), booked in the ledger it is refused (public.sepa_run_undo)
//   GET    /api/finance/bank-status?org=     per member only what is missing for a debit, no bank details
//   GET    /api/finance/event-debit/preview?org=&event=   who would be debited for an event, and who is left out (fees.read and bank.read)
//   POST   /api/finance/event-debit          build the XML for the registered members of an event, registration closed (fees.write and bank.read)
//   POST   /api/finance/free-debit           build the XML for chosen members and amounts, tied to no event or year (fees.write and bank.read)
// Bank details and the XML (IBANs, names) are stored encrypted (vault.js).
// The fees and bank details are read as the user (row-level security); the XML is built by sepa/sepa_build.py
// (python-sepaxml, schema-validated; adapted from the sepa-tool repository).
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HttpError, requirePermission } from '../errors.js'
import { createMfa } from '../mfa.js'
import { context, openObject, personRow } from '../vault.js'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../sepa/sepa_build.py')
const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** runs the Python builder: JSON in, JSON out */
export function runSepa (request, { python = 'python3', script = SCRIPT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', d => {
      out += d
    })
    child.stderr.on('data', d => {
      err += d
    })
    child.on('error', reject)
    child.on('close', () => {
      try {
        resolve(JSON.parse(out))
      } catch {
        reject(new Error(`sepa_build.py: ${err.slice(0, 300) || 'no output'}`))
      }
    })
    child.stdin.end(JSON.stringify(request))
  })
}

/** an entry's amount in cents: its own, or the year's amount for its months */
export function amountCents (entry, yearAmount) {
  const euros = entry.amount ?? (Number(yearAmount) * entry.months / 12)
  return Math.round(Number(euros) * 100)
}

/** IBAN check digits (ISO 13616) */
export function ibanValid (raw) {
  const iban = String(raw ?? '').replaceAll(/\s+/g, '').toUpperCase()
  if (iban.length < 15 || !/^[A-Z]{2}[0-9A-Z]+$/.test(iban)) {
    return false
  }
  let rest = 0
  for (const d of [...iban.slice(4) + iban.slice(0, 4)].map(c => Number.parseInt(c, 36).toString()).join('')) {
    rest = (rest * 10 + Number(d)) % 97
  }
  return rest === 1
}

/** what is missing for a direct debit, or '' (same rules as the app's bankProblem) */
export function bankProblem (bank) {
  if (!bank?.iban) {
    return 'keine IBAN'
  }
  if (!ibanValid(bank.iban)) {
    return 'IBAN ungültig'
  }
  if (!bank.mandate_ref) {
    return 'keine Mandatsreferenz'
  }
  if (!bank.mandate_date) {
    return 'kein Mandatsdatum'
  }
  if (!bank.account_holder) {
    return 'Kontoinhaber*in fehlt'
  }
  return ''
}

/**
 * Who is debited for an event: registered, unpaid members with a usable bank account and mandate. Everyone else is listed with the
 * reason. A person registered twice counts once. `registrations`: id, person_id, first_name, last_name, paid, bank (opened values or null).
 */
export function eventDebitItems (registrations, fee) {
  const items = []
  const skipped = []
  const seen = new Set()
  for (const r of registrations) {
    const name = `${r.first_name} ${r.last_name}`.trim()
    const reason = r.person_id ? (r.paid ? 'bereits bezahlt' : bankProblem(r.bank)) : 'kein Mitglied'
    if (r.person_id && seen.has(r.person_id)) {
      continue
    }
    if (reason) {
      skipped.push({ registration_id: r.id, person_id: r.person_id, name, reason })
      continue
    }
    seen.add(r.person_id)
    items.push({ registration_id: r.id, person_id: r.person_id, name, amount: Number(fee), bank: r.bank, first_name: r.first_name })
  }
  return { items, skipped }
}

/**
 * Who is debited in a free debit: the chosen persons with their amounts (euros, more than 0). Everyone without a usable bank account
 * and mandate is listed with the reason. `chosen`: person_id, amount; `people`: id -> { first_name, last_name, bank }.
 */
export function freeDebitItems (chosen, people) {
  const items = []
  const skipped = []
  const seen = new Set()
  for (const c of chosen) {
    const person = people.get(c.person_id)
    const amount = Math.round(Number(c.amount) * 100) / 100
    if (!person || seen.has(c.person_id)) {
      continue
    }
    seen.add(c.person_id)
    const name = `${person.first_name} ${person.last_name}`.trim()
    const reason = amount > 0 ? bankProblem(person.bank) : 'kein Betrag'
    if (reason) {
      skipped.push({ person_id: c.person_id, name, reason })
    } else {
      items.push({ person_id: c.person_id, name, amount, bank: person.bank, first_name: person.first_name })
    }
  }
  return { items, skipped }
}

/**
 * The account a direct debit collects onto and its creditor data (#53): the chosen one, or the only account with creditor data.
 * Read as the user through public.sepa_creditors (fees.read), so it is the same list the dialog shows.
 */
export function pickCreditor (creditors, accountId) {
  if (creditors.length === 0) {
    throw new HttpError(422, 'Bitte zuerst bei einem Bankkonto die Gläubigerdaten eintragen (Kassenbuch → Konten).')
  }
  const chosen = accountId ? creditors.find(c => c.id === accountId) : (creditors.length === 1 ? creditors[0] : null)
  if (!chosen) {
    throw new HttpError(400, 'Bitte das Konto wählen, auf das eingezogen wird.')
  }
  return { account: chosen.id, creditor: { name: chosen.creditor_name, iban: chosen.creditor_iban, bic: chosen.creditor_bic, creditor_id: chosen.creditor_id } }
}

export default async function finance (app, { db, vault, sepa = runSepa, mfa = createMfa({ required: false }) }) {
  app.get('/api/finance/bank-status', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'fees.read')
    const rows = await db.asUser(req.claims, tx => tx`
      select person_id, data from public.person_details where organization_id = ${org} and section = 'bank'`)
    return { problems: Object.fromEntries(rows.map(r => [r.person_id, bankProblem(openObject(vault, r.data, { org, section: 'bank', row: personRow(r.person_id) }).values)])) }
  })

  // the registrations and bank details are read as the service: the treasurer need not see registrations, only what is debited
  async function loadEventDebit (org, eventId) {
    return db.asService(async tx => {
      const [event] = await tx`
        select id, title, starts_at, registration_fee, app.registration_open(id) as open
        from public.events where id = ${eventId} and organization_id = ${org}`
      if (!event) {
        throw new HttpError(404, 'Diesen Termin gibt es nicht.')
      }
      if (!(Number(event.registration_fee) > 0)) {
        throw new HttpError(422, 'Der Termin hat keinen Teilnahmebeitrag.')
      }
      const regs = await tx`
        select r.id, r.person_id, r.first_name, r.last_name, r.paid, d.data as bank
        from public.event_registrations r
        left join public.person_details d on d.person_id = r.person_id and d.section = 'bank'
        where r.event_id = ${eventId} and r.organization_id = ${org} and r.status = 'registered'
        order by r.last_name, r.first_name`
      for (const r of regs) {
        r.bank = r.bank ? openObject(vault, r.bank, { org, section: 'bank', row: personRow(r.person_id) }).values : null
      }
      return { event, ...eventDebitItems(regs, event.registration_fee) }
    })
  }

  app.get('/api/finance/event-debit/preview', async req => {
    const { org, event: eventId } = req.query
    await requirePermission(db, req.claims, org, 'fees.read')
    await requirePermission(db, req.claims, org, 'bank.read')
    const { event, items, skipped } = await loadEventDebit(org, eventId)
    return {
      title: event.title,
      items: items.map(i => ({ person_id: i.person_id, name: i.name, amount: i.amount })),
      skipped: skipped.map(i => ({ name: i.name, reason: i.reason })),
      total: items.reduce((sum, i) => sum + i.amount, 0),
      closed: !event.open,
    }
  })

  app.post('/api/finance/event-debit', async req => {
    const b = req.body ?? {}
    const org = b.org
    await requirePermission(db, req.claims, org, 'fees.write')
    await requirePermission(db, req.claims, org, 'bank.read')
    if (!DATE.test(b.collection_date ?? '')) {
      throw new HttpError(400, 'Einzugsdatum angeben.')
    }
    const { event, items } = await loadEventDebit(org, b.event)
    if (event.open) {
      throw new HttpError(409, 'Die Anmeldung ist noch offen. Erst schließen, dann einziehen.')
    }
    if (items.length === 0) {
      throw new HttpError(422, 'Es gibt niemanden, der eingezogen werden kann.')
    }
    const { account, creditor } = pickCreditor(await db.asUser(req.claims, tx => tx`select * from public.sepa_creditors(${org})`), b.account)
    const reference = String(b.reference ?? '').trim() || `${event.title} ${new Date(event.starts_at).getFullYear()}`
    const seqType = b.seq_type ?? 'OOFF'
    const result = await sepa({
      creditor,
      collection_date: b.collection_date,
      reference,
      seq_type: seqType,
      schema: b.schema ?? 'pain.008.001.08',
      payments: items.map(i => ({
        key: i.registration_id, holder: i.bank.account_holder, iban: i.bank.iban, bic: i.bank.bic, mandate_id: i.bank.mandate_ref,
        mandate_date: i.bank.mandate_date, firstname: i.first_name, amount_cents: Math.round(i.amount * 100),
      })),
    })
    if (result.error) {
      throw new HttpError(422, result.error)
    }
    const left = new Map(result.skipped.map(x => [x.key, x.reason]))
    const included = items.filter(i => !left.has(i.registration_id))
    const skipped = [
      ...items.filter(i => left.has(i.registration_id)).map(i => ({ person_id: i.person_id, name: i.name, reason: left.get(i.registration_id) })),
    ]
    const total = result.total_cents / 100
    const runId = randomUUID()
    const xml = vault.seal(result.xml, context(org, 'sepa', runId))
    await db.asService(async tx => {
      await tx`
        insert into public.sepa_runs (id, organization_id, account_id, event_id, collection_date, reference, seq_type, schema, count, total, xml, skipped, created_by)
        values (${runId}, ${org}, ${account}, ${event.id}, ${b.collection_date}, ${reference}, ${seqType}, ${b.schema ?? 'pain.008.001.08'},
                ${result.count}, ${total}, ${xml}, ${tx.json(skipped)}, ${req.claims.sub})`
      await tx`
        insert into public.event_debits (organization_id, event_id, sepa_run_id, collection_date, reference, person_ids, amounts, total, created_by)
        values (${org}, ${event.id}, ${runId}, ${b.collection_date}, ${reference}, ${included.map(i => i.person_id)}::uuid[],
                ${included.map(i => i.amount)}::numeric[], ${total}, ${req.claims.sub})`
      await tx`
        update public.event_registrations set paid = true, payment_method = 'sepa', paid_on = ${b.collection_date}
        where id = any (${included.map(i => i.registration_id)}::uuid[])`
    }, req.claims.sub)
    await db.logEvent(org, req.claims.sub, 'sepa.create', 'fees', `Lastschrifteinzug für ${event.title} erstellt: ${result.count} Einzüge, ${total.toFixed(2)} EUR`,
      { event: event.id, count: result.count, total, skipped: skipped.length, collection_date: b.collection_date })
    return { id: runId, count: result.count, total, skipped }
  })

  app.post('/api/finance/free-debit', async req => {
    const b = req.body ?? {}
    const org = b.org
    await requirePermission(db, req.claims, org, 'fees.write')
    await requirePermission(db, req.claims, org, 'bank.read')
    const reference = String(b.reference ?? '').trim()
    const chosen = Array.isArray(b.items) ? b.items.filter(i => typeof i?.person_id === 'string') : []
    if (!DATE.test(b.collection_date ?? '') || !reference) {
      throw new HttpError(400, 'Einzugsdatum und Verwendungszweck angeben.')
    }
    if (chosen.length === 0 || chosen.length > 500) {
      throw new HttpError(400, 'Bitte Personen mit Beträgen wählen.')
    }
    // as the user: only the persons and bank details the treasurer may read
    const { creditors, people } = await db.asUser(req.claims, async tx => ({
      creditors: await tx`select * from public.sepa_creditors(${org})`,
      people: await tx`
        select p.id, p.first_name, p.last_name, d.data as bank
        from public.persons p
        left join public.person_details d on d.person_id = p.id and d.section = 'bank'
        where p.organization_id = ${org} and p.id = any (${chosen.map(i => i.person_id)}::uuid[])`,
    }))
    const { account, creditor } = pickCreditor(creditors, b.account)
    for (const p of people) {
      p.bank = p.bank ? openObject(vault, p.bank, { org, section: 'bank', row: personRow(p.id) }).values : null
    }
    const { items, skipped: left } = freeDebitItems(chosen, new Map(people.map(p => [p.id, p])))
    if (items.length === 0) {
      throw new HttpError(422, 'Es gibt niemanden, der eingezogen werden kann.')
    }
    const seqType = b.seq_type ?? 'OOFF'
    const result = await sepa({
      creditor,
      collection_date: b.collection_date,
      reference,
      seq_type: seqType,
      schema: b.schema ?? 'pain.008.001.08',
      payments: items.map(i => ({
        key: i.person_id, holder: i.bank.account_holder, iban: i.bank.iban, bic: i.bank.bic, mandate_id: i.bank.mandate_ref,
        mandate_date: i.bank.mandate_date, firstname: i.first_name, amount_cents: Math.round(i.amount * 100),
      })),
    })
    if (result.error) {
      throw new HttpError(422, result.error)
    }
    const dropped = new Map(result.skipped.map(x => [x.key, x.reason]))
    const skipped = [
      ...left,
      ...items.filter(i => dropped.has(i.person_id)).map(i => ({ person_id: i.person_id, name: i.name, reason: dropped.get(i.person_id) })),
    ]
    const total = result.total_cents / 100
    const runId = randomUUID()
    const xml = vault.seal(result.xml, context(org, 'sepa', runId))
    await db.asService(async tx => {
      await tx`
        insert into public.sepa_runs (id, organization_id, account_id, collection_date, reference, seq_type, schema, count, total, xml, skipped, created_by)
        values (${runId}, ${org}, ${account}, ${b.collection_date}, ${reference}, ${seqType}, ${b.schema ?? 'pain.008.001.08'},
                ${result.count}, ${total}, ${xml}, ${tx.json(skipped)}, ${req.claims.sub})`
    }, req.claims.sub)
    await db.logEvent(org, req.claims.sub, 'sepa.create', 'fees', `Freie Lastschrift „${reference}“ erstellt: ${result.count} Einzüge, ${total.toFixed(2)} EUR`,
      { count: result.count, total, skipped: skipped.length, collection_date: b.collection_date })
    return { id: runId, count: result.count, total, skipped }
  })

  app.post('/api/finance/sepa', async req => {
    const b = req.body ?? {}
    const org = b.org
    await requirePermission(db, req.claims, org, 'fees.write')
    await requirePermission(db, req.claims, org, 'bank.read')
    const year = Number(b.year)
    if (!Number.isInteger(year) || !DATE.test(b.collection_date ?? '')) {
      throw new HttpError(400, 'Jahr und Einzugsdatum angeben.')
    }
    const reference = String(b.reference ?? '').trim()
    // as the user: only what they may read
    const { creditors, fee, entries } = await db.asUser(req.claims, async tx => ({
      creditors: await tx`select * from public.sepa_creditors(${org})`,
      fee: (await tx`select * from public.fee_years where organization_id = ${org} and year = ${year}`)[0],
      entries: await tx`
        select e.id, e.months, e.amount, p.id as person_id, p.first_name, p.last_name, d.data as bank
        from public.fee_entries e
        join public.persons p on p.id = e.person_id
        left join public.person_details d on d.person_id = e.person_id and d.section = 'bank'
        where e.organization_id = ${org} and e.year = ${year} and e.sepa_run_id is null and e.collected_at is null
          and (${b.entry_ids ?? null}::uuid[] is null or e.id = any (${b.entry_ids ?? null}::uuid[]))`,
    }))
    if (!fee) {
      throw new HttpError(404, `Für ${year} sind keine Beiträge angelegt.`)
    }
    const { account, creditor } = pickCreditor(creditors, b.account)
    for (const e of entries) {
      e.bank = e.bank ? openObject(vault, e.bank, { org, section: 'bank', row: personRow(e.person_id) }).values : null
    }
    const payable = entries.filter(e => amountCents(e, fee.amount) > 0)
    if (payable.length === 0) {
      throw new HttpError(422, 'Es gibt keine offenen Beiträge.')
    }
    const result = await sepa({
      creditor,
      collection_date: b.collection_date,
      reference: reference || fee.reference || `Mitgliedsbeitrag ${year}`,
      seq_type: b.seq_type ?? 'RCUR',
      schema: b.schema ?? 'pain.008.001.08',
      payments: payable.map(e => ({
        key: e.id, holder: e.bank?.account_holder, iban: e.bank?.iban, bic: e.bank?.bic, mandate_id: e.bank?.mandate_ref,
        mandate_date: e.bank?.mandate_date, firstname: e.first_name, amount_cents: amountCents(e, fee.amount),
      })),
    })
    if (result.error) {
      throw new HttpError(422, result.error)
    }
    const byId = new Map(payable.map(e => [e.id, e]))
    const skipped = result.skipped.map(s => {
      const e = byId.get(s.key)
      return { entry_id: s.key, person_id: e?.person_id, name: e ? `${e.first_name} ${e.last_name}` : '', reason: s.reason }
    })
    const included = payable.map(e => e.id).filter(id => !result.skipped.some(s => s.key === id))
    const total = result.total_cents / 100
    const runId = randomUUID()
    const xml = vault.seal(result.xml, context(org, 'sepa', runId))
    const run = await db.asService(async tx => {
      const [r] = await tx`
        insert into public.sepa_runs (id, organization_id, account_id, year, collection_date, reference, seq_type, schema, count, total, xml, skipped, created_by)
        values (${runId}, ${org}, ${account}, ${year}, ${b.collection_date}, ${reference || fee.reference || `Mitgliedsbeitrag ${year}`}, ${b.seq_type ?? 'RCUR'},
                ${b.schema ?? 'pain.008.001.08'}, ${result.count}, ${total}, ${xml}, ${tx.json(skipped)}, ${req.claims.sub})
        returning id`
      await tx`update public.fee_entries set sepa_run_id = ${r.id}, collected_at = now() where id = any (${included}::uuid[])`
      return r
    }, req.claims.sub)
    await db.logEvent(org, req.claims.sub, 'sepa.create', 'fees', `Lastschrift ${year}: ${result.count} Einzüge, ${total.toFixed(2)} EUR`,
      { count: result.count, total, skipped: skipped.length, collection_date: b.collection_date })
    return { id: run.id, count: result.count, total, skipped }
  })

  // the file holds the IBANs: only after a sign-in with a second factor (#117)
  app.get('/api/finance/sepa/:id/xml', async (req, reply) => {
    mfa.need(req.claims)
    const [run] = await db.asUser(req.claims, tx => tx`
      select organization_id, collection_date, year, event_id, xml from public.sepa_runs where id = ${req.params.id}`)
    if (!run) {
      throw new HttpError(404, 'Diese Lastschrift gibt es nicht.')
    }
    let xml
    try {
      xml = vault.open(run.xml, context(run.organization_id, 'sepa', req.params.id))
    } catch {
      throw new HttpError(500, 'Die Datei lässt sich nicht entschlüsseln (Schlüssel auf dem Server geändert?).')
    }
    await db.logEvent(run.organization_id, req.claims.sub, 'sepa.download', 'fees', `Lastschrift ${run.year ?? (run.event_id ? 'Termin' : 'frei')} heruntergeladen`, {})
    const day = new Date(run.collection_date).toISOString().slice(0, 10)
    return reply.header('content-type', 'application/xml; charset=utf-8')
      .header('content-disposition', `attachment; filename="${day}_sepa_${run.event_id ? 'termin' : (run.year ? `beitraege_${run.year}` : 'lastschrift')}.xml"`)
      .send(xml)
  })

  app.delete('/api/finance/sepa/:id', async req => {
    const org = req.query.org
    await requirePermission(db, req.claims, org, 'fees.write')
    if (!UUID.test(req.params.id ?? '')) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const note = String(req.query.note ?? '').slice(0, 500)
    // public.sepa_run_undo decides (#14): booked = refused, up to 7 days = deleted, older = marked as cancelled with a reason
    let run
    try {
      [{ run }] = await db.asUser(req.claims, tx => tx`select public.sepa_run_undo(${req.params.id}::uuid, ${note}) as run`)
    } catch (error) {
      if (error.code === '22023') {
        throw new HttpError(409, error.message)
      }
      if (error.code === '42501') {
        throw new HttpError(404, 'Diese Lastschrift gibt es nicht.')
      }
      throw error
    }
    const what = `Lastschrift ${run.year ?? 'Termin'}`
    await db.logEvent(org, req.claims.sub, run.how === 'deleted' ? 'sepa.delete' : 'sepa.cancel', 'fees',
      run.how === 'deleted' ? `${what} zurückgenommen` : `${what} storniert: ${note.trim()}`, { count: run.count, total: Number(run.total) })
    return { ok: true, how: run.how }
  })
}
