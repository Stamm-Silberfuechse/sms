/** "Fahrten & Lager" -> "fahrten_lager", unique among `taken` (fahrten_lager_2, ...) */
export function toKey (label: string, taken: Set<string> = new Set()): string {
  const base = label.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{Mn}/gu, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'eintrag'
  let key = base
  for (let i = 2; taken.has(key); i++) {
    key = `${base}_${i}`
  }
  return key
}
