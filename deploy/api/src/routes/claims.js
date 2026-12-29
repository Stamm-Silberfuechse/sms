// Claims for reimbursement of the cash book (#311). The database holds the workflow (public.ledger_claims and its functions); this route only
// does what needs the server: it encrypts the bank details (holder, IBAN) and shows them to the treasury.
//   POST /api/ledger/claims               {org, title, amount_cents, expense_date, category_id?, action_id?, note?, holder, iban}  -> {id}
//   GET  /api/ledger/claims/:id/bank      {holder, iban}  (ledger.write; every read is logged)
import { randomUUID } from 'node:crypto'
import { HttpError, requirePermission } from '../errors.js'
import { createMfa } from '../mfa.js'
import { context } from '../vault.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** IBAN checksum (ISO 13616, mod 97) */
export function ibanValid (value) {
  const iban = String(value ?? '').replaceAll(/\s+/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    return false
  }
  const moved = iban.slice(4) + iban.slice(0, 4)
  let rest = 0
  for (const ch of moved) {
    const digits = /\d/.test(ch) ? ch : String(ch.codePointAt(0) - 55)
    for (const d of digits) {
      rest = (rest * 10 + Number(d)) % 97
    }
  }
  return rest === 1
}

export default async function claims (app, { db, vault, mfa = createMfa({ required: false }) }) {
  app.post('/api/ledger/claims', async (req, reply) => {
    if (!vault.configured) {
      throw new HttpError(503, 'Der Schlüssel für vertrauliche Daten fehlt auf dem Server (DATA_KEY).')
    }
    const b = req.body ?? {}
    const holder = String(b.holder ?? '').trim()
    const iban = String(b.iban ?? '').replaceAll(/\s+/g, '').toUpperCase()
    const cents = Number(b.amount_cents)
    if (!UUID.test(b.org ?? '') || !String(b.title ?? '').trim() || !Number.isSafeInteger(cents) || cents <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(b.expense_date ?? '')) {
      throw new HttpError(400, 'Bitte Titel, Betrag und Datum der Auslage angeben.')
    }
    if (!holder || holder.length > 120) {
      throw new HttpError(400, 'Bitte die Kontoinhaber*in angeben.')
    }
    if (!ibanValid(iban)) {
      throw new HttpError(400, 'Die IBAN ist ungültig.')
    }
    for (const key of ['category_id', 'action_id']) {
      if (b[key] && !UUID.test(b[key])) {
        throw new HttpError(400, 'Ungültige Anfrage.')
      }
    }
    const id = randomUUID()
    const sealed = vault.seal({ holder, iban }, context(b.org, 'ledger-claim', id))
    // as the user: row-level security decides who may hand in claims
    await db.asUser(req.claims, tx => tx`
      insert into public.ledger_claims (id, organization_id, title, amount_cents, expense_date, category_id, action_id, note, bank_enc)
      values (${id}, ${b.org}, ${String(b.title).trim().slice(0, 160)}, ${cents}, ${b.expense_date}, ${b.category_id || null}, ${b.action_id || null},
        ${String(b.note ?? '').trim().slice(0, 1000)}, ${sealed})`)
    return reply.code(201).send({ id })
  })

  app.get('/api/ledger/claims/:id/bank', async req => {
    const { id } = req.params
    if (!UUID.test(id)) {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
    const [c] = await db.asUser(req.claims, tx => tx`select organization_id, title, bank_enc from public.ledger_claims where id = ${id}`)
    if (!c) {
      throw new HttpError(404, 'Diese Auslage gibt es nicht, oder du darfst sie nicht sehen.')
    }
    await requirePermission(db, req.claims, c.organization_id, 'ledger.write')
    mfa.need(req.claims)
    let bank
    try {
      bank = vault.open(c.bank_enc, context(c.organization_id, 'ledger-claim', id))
    } catch {
      throw new HttpError(500, 'Die Bankverbindung lässt sich nicht entschlüsseln.')
    }
    await db.logEvent(c.organization_id, req.claims.sub, 'ledger.claim.bank', 'ledger', c.title, {}, { claim_id: id })
    return { holder: bank.holder, iban: bank.iban }
  })
}
