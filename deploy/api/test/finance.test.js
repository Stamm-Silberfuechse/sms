import assert from 'node:assert/strict'
import { test } from 'node:test'
import { eventDebitItems, freeDebitItems, pickCreditor } from '../src/routes/finance.js'

const bank = { iban: 'DE89370400440532013000', mandate_ref: 'M-1', mandate_date: '2024-01-01', account_holder: 'Anna Beispiel' }
const reg = (id, extra = {}) => ({ id, person_id: `p-${id}`, first_name: 'Ida', last_name: id, paid: false, bank, ...extra })

test('event debit: registered members with a mandate are debited with the fee', () => {
  const { items, skipped } = eventDebitItems([reg('a'), reg('b')], '25.00')
  assert.deepEqual(items.map(i => [i.person_id, i.amount]), [['p-a', 25], ['p-b', 25]])
  assert.equal(skipped.length, 0)
})

test('event debit: leaves out non-members, paid ones and bank problems, with the reason', () => {
  const { items, skipped } = eventDebitItems([
    reg('a'),
    reg('b', { person_id: null }),
    reg('c', { paid: true }),
    reg('d', { bank: null }),
    reg('e', { bank: { ...bank, mandate_ref: '' } }),
    reg('f', { bank: { ...bank, iban: 'DE00' } }),
  ], 10)
  assert.deepEqual(items.map(i => i.registration_id), ['a'])
  assert.deepEqual(skipped.map(s => s.reason), ['kein Mitglied', 'bereits bezahlt', 'keine IBAN', 'keine Mandatsreferenz', 'IBAN ungültig'])
})

test('event debit: a person registered twice counts once', () => {
  const { items } = eventDebitItems([reg('a'), { ...reg('b'), person_id: 'p-a' }], 10)
  assert.equal(items.length, 1)
})

const person = (id, bank) => [id, { first_name: id, last_name: 'X', bank }]

test('free debit: chosen persons with a usable mandate and an amount are debited', () => {
  const ok = { iban: 'DE89370400440532013000', mandate_ref: 'M1', mandate_date: '2026-01-01', account_holder: 'A' }
  const people = new Map([person('a', ok), person('b', null), person('c', ok)])
  const { items, skipped } = freeDebitItems([
    { person_id: 'a', amount: '12.5' }, { person_id: 'b', amount: 5 }, { person_id: 'c', amount: 0 }, { person_id: 'a', amount: 3 }, { person_id: 'zz', amount: 1 },
  ], people)
  assert.deepEqual(items.map(i => [i.person_id, i.amount]), [['a', 12.5]])
  assert.deepEqual(skipped.map(s => [s.person_id, s.reason]), [['b', 'keine IBAN'], ['c', 'kein Betrag']])
})

test('a direct debit collects onto the chosen account, or the only one with creditor data (#53)', () => {
  const a = { id: 'a', creditor_name: 'Stamm A', creditor_iban: 'DE89370400440532013000', creditor_bic: 'COBADEFFXXX', creditor_id: 'DE98ZZZ09999999999' }
  const b = { ...a, id: 'b', creditor_name: 'Stamm B' }
  assert.deepEqual(pickCreditor([a], undefined), { account: 'a', creditor: { name: 'Stamm A', iban: a.creditor_iban, bic: a.creditor_bic, creditor_id: a.creditor_id } })
  assert.equal(pickCreditor([a, b], 'b').creditor.name, 'Stamm B')
  assert.throws(() => pickCreditor([a, b], undefined), /Konto wählen/)
  assert.throws(() => pickCreditor([a, b], 'c'), /Konto wählen/)
  assert.throws(() => pickCreditor([], 'a'), /Kassenbuch → Konten/)
})
