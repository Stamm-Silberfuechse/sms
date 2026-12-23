// CHANGELOG.md (repository root) is part of the build. It has a fixed, small shape - `## <version> – <date>` sections with `### <category>`
// headings and `- ` items - so it is parsed here and rendered by the page itself: no images, links only as plain text links.
//
// A heading may end in a short title after ` · ` (`## 2026.12.23+7 – 23.12.2026 · Google Kalender`); the release workflow writes
// headings without one, so it is optional. The history from before version numbers has period headings without a version
// (`## 19.10.2026 · Neues SMS`, `## Dezember 2025 bis Juli 2026 · …`): everything before the title is then the date.
//
// Issue references: `#123` is an issue of this repository, `sms-archiv#123` one of the private archive with the development before
// the move on 2026-12-20 (its numbers overlap with the new ones, so they are always written with the prefix).

export interface ChangelogGroup { title: string, items: string[] }
export interface ChangelogSection {
  heading: string
  /** `2026.10.23+4`, `Unveröffentlicht`, or empty for a period heading from before version numbers */
  version: string
  date: string
  /** short headline of the section, empty when it has none */
  title: string
  unreleased: boolean
  groups: ChangelogGroup[]
}

const UNRELEASED = 'Unveröffentlicht'
const TITLE = ' · '
const VERSION = /^\d{4}\.\d{1,2}\.\d{1,2}\+\d+$/

export const REPOSITORY = 'https://github.com/Stamm-Silberfuechse/sms'
export const ARCHIVE = 'https://github.com/Stamm-Silberfuechse/sms-archiv'

function parseHeading (heading: string): Pick<ChangelogSection, 'version' | 'date' | 'title' | 'unreleased'> {
  const at = heading.indexOf(TITLE)
  const head = (at === -1 ? heading : heading.slice(0, at)).trim()
  const title = at === -1 ? '' : heading.slice(at + TITLE.length).trim()
  if (head === UNRELEASED) {
    return { version: UNRELEASED, date: '', title, unreleased: true }
  }
  const [first = '', ...rest] = head.split(' – ')
  if (VERSION.test(first.trim())) {
    return { version: first.trim(), date: rest.join(' – ').trim(), title, unreleased: false }
  }
  return { version: '', date: head, title, unreleased: false }
}

export function parseChangelog (text: string): ChangelogSection[] {
  const sections: ChangelogSection[] = []
  let group: ChangelogGroup | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const section = /^## (.+)$/.exec(line)
    if (section) {
      const heading = section[1]!.trim()
      sections.push({ heading, ...parseHeading(heading), groups: [] })
      group = null
      continue
    }
    const current = sections.at(-1)
    if (!current) {
      continue
    }
    const title = /^### (.+)$/.exec(line)
    if (title) {
      group = { title: title[1]!.trim(), items: [] }
      current.groups.push(group)
      continue
    }
    const item = /^\s*[-*] (.+)$/.exec(line)
    if (item) {
      if (!group) {
        group = { title: '', items: [] }
        current.groups.push(group)
      }
      group.items.push(item[1]!.trim())
    }
  }
  return sections
}

export interface TextPart { text: string, href?: string }

/** the page of an issue: `#12` in this repository, `sms-archiv#12` in the archive */
export function issueUrl (number: number, archive = false): string {
  return `${archive ? ARCHIVE : REPOSITORY}/issues/${number}`
}

// `#12`, `sms-archiv#12` or `Stamm-Silberfuechse/sms-archiv#12`, not inside a word or a path (`C#1`, `a/#1`, `##1`)
const ISSUE = /(?<![\w/#-])(?:(?:Stamm-Silberfuechse\/)?(sms-archiv))?#(\d+)\b/g

/** plain text with its issue references as links; an archive reference reads „Archiv #12“ */
function textParts (text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const m of text.matchAll(ISSUE)) {
    if (m.index > last) {
      parts.push({ text: text.slice(last, m.index) })
    }
    const archive = m[1] !== undefined
    parts.push({ text: archive ? `Archiv #${m[2]}` : `#${m[2]}`, href: issueUrl(Number(m[2]), archive) })
    last = m.index + m[0].length
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last) })
  }
  return parts
}

/**
 * an item as text parts: `[text](https://…)` and issue references (`#12`, `sms-archiv#12`) become links, everything else stays
 * text (never HTML, never images)
 */
export function itemParts (item: string): TextPart[] {
  const parts: TextPart[] = []
  let rest = item.replaceAll(/!\[[^\]]*\]\([^)]*\)/g, '')
  for (;;) {
    const m = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/.exec(rest)
    if (!m) {
      break
    }
    if (m.index > 0) {
      parts.push(...textParts(rest.slice(0, m.index)))
    }
    parts.push({ text: m[1]!, href: m[2]! })
    rest = rest.slice(m.index + m[0].length)
  }
  if (rest) {
    parts.push(...textParts(rest))
  }
  return parts
}

/** the section of the running version (`2026.10.23+4`), if the changelog has it */
export function currentSection (sections: ChangelogSection[], version: string): ChangelogSection | undefined {
  return sections.find(s => !s.unreleased && s.version !== '' && s.version === version)
}
