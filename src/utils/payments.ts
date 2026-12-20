// Payments of event fees: how (direct debit, transfer, cash), when, and what is still open.
import type { EventRegistration, PaymentMethod } from '@/types/db'
import { format, parseISO } from 'date-fns'

export const PAYMENT_LABELS: Record<PaymentMethod, string> = { sepa: 'Lastschrift', transfer: 'Überweisung', cash: 'Bar' }
export const PAYMENT_ICONS: Record<PaymentMethod, string> = { sepa: 'mdi-bank-transfer-in', transfer: 'mdi-bank-outline', cash: 'mdi-cash' }
export const PAYMENT_ITEMS = (Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map(value => ({ value, title: PAYMENT_LABELS[value] }))

type Payment = Pick<EventRegistration, 'status' | 'paid' | 'payment_method' | 'paid_on'>

/** "bezahlt · Bar · 12.10.2026", "offen" */
export function paymentLine (r: Payment): string {
  if (!r.paid) {
    return 'offen'
  }
  return ['bezahlt', r.payment_method ? PAYMENT_LABELS[r.payment_method] : '', r.paid_on ? format(parseISO(r.paid_on), 'dd.MM.yyyy') : ''].filter(Boolean).join(' · ')
}

/** expected, received and open amounts of the registered participants (the waiting list and cancellations don't owe anything) */
export function paymentSummary (rows: Payment[], fee: number) {
  const owing = rows.filter(r => r.status === 'registered')
  const paid = owing.filter(r => r.paid).length
  return {
    count: owing.length,
    paid,
    open: owing.length - paid,
    expected: owing.length * fee,
    received: paid * fee,
    missing: (owing.length - paid) * fee,
  }
}
