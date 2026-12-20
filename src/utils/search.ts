// Free-text search over people: every word of the query has to appear somewhere in the searched texts, regardless of
// case and umlauts, so "Marica Beer", "Beer, Marica" and "eule" (Fahrtenname) all find the same person.

/** lower case, without diacritics (ä → a), commas removed */
export function fold (text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').toLowerCase().replace(/,/g, ' ')
}

export function matchesQuery (query: string | null | undefined, texts: Array<string | number | null | undefined>): boolean {
  const words = fold(query ?? '').split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return true
  }
  const haystack = fold(texts.filter(t => t !== null && t !== undefined).join(' '))
  return words.every(w => haystack.includes(w))
}

/** How well a title matches: 0 = not at all (a word is missing), higher is better; the first text is the title, the rest only extends the search */
export function matchScore (query: string, texts: Array<string | null | undefined>): number {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return 1
  }
  if (!matchesQuery(query, texts)) {
    return 0
  }
  const title = fold(texts[0] ?? '')
  let score = 1
  if (title.startsWith(words.join(' '))) {
    score += 3
  }
  if (words.every(w => title.split(/[\s-]+/).some(t => t.startsWith(w)))) {
    score += 2
  }
  if (words.every(w => title.includes(w))) {
    score += 1
  }
  return score
}
