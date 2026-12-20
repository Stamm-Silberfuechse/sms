// Names on the website (#275/#276): the forms a person can choose and how each one looks (the same rule as app.website_name() in the database).
export type NameFormat = 'first' | 'full' | 'nickname' | 'first_nickname'

export interface NameParts { first_name: string, last_name: string, nickname?: string | null }

export function websiteName (p: NameParts, format: NameFormat): string {
  const nick = (p.nickname ?? '').trim()
  switch (format) {
    case 'full': {
      return `${p.first_name} ${p.last_name}`
    }
    case 'nickname': {
      return nick || p.first_name
    }
    case 'first_nickname': {
      return nick ? `${p.first_name} (${nick})` : p.first_name
    }
    default: {
      return p.first_name
    }
  }
}

/** the choices for a person; without a Fahrtenname those forms are left out */
export function nameFormats (p: NameParts): Array<{ value: NameFormat, title: string, subtitle: string }> {
  const all: Array<{ value: NameFormat, subtitle: string }> = [
    { value: 'first', subtitle: 'Vorname' },
    { value: 'full', subtitle: 'Vor- und Nachname' },
    { value: 'nickname', subtitle: 'Fahrtenname' },
    { value: 'first_nickname', subtitle: 'Vorname und Fahrtenname' },
  ]
  const nick = (p.nickname ?? '').trim()
  return all.filter(f => nick || (f.value !== 'nickname' && f.value !== 'first_nickname')).map(f => ({ ...f, title: websiteName(p, f.value) }))
}
