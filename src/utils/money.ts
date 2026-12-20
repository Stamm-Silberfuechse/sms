// Money of the cash book: always whole cents (integers), never floating point numbers.

/** 123456 → "1.234,56 €" */
export function formatCents (cents: number): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

/** what a person types ("1.234,56", "12,5", "12.50", "-3") → cents; null when it is no amount */
export function parseCents (input: string): number | null {
  let text = input.trim().replace(/\s|€/g, '')
  if (!text) {
    return null
  }
  // German: "." separates thousands and "," the decimals; with only "." and at most two digits after it, it is a decimal point
  text = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : (/^-?\d+\.\d{1,2}$/.test(text) ? text : text.replace(/\./g, ''))
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!m) {
    return null
  }
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0)
  return Number.isSafeInteger(cents) ? (m[1] ? -cents : cents) : null
}

/** 123456 → "1234,56" for an input field */
export function centsToInput (cents: number | null | undefined): string {
  if (cents === null || cents === undefined) {
    return ''
  }
  const abs = Math.abs(cents)
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}
