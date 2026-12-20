// CSV for Excel (German locale): semicolons, quotes where needed, UTF-8 with BOM so umlauts survive.
// Text that starts with = + - @ (or a tab / carriage return) would run as a formula in Excel, and the values come from
// parents and public registrations. So such text gets a leading apostrophe; real numbers stay untouched.
const FORMULA_START = /^[=+\-@\t\r]/

export function toCsv (header: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? '' : String(v)
    if (typeof v === 'string' && FORMULA_START.test(s)) {
      s = `'${s}`
    }
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + [header, ...rows].map(r => r.map(v => cell(v)).join(';')).join('\r\n') + '\r\n'
}

export function download (filename: string, content: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
