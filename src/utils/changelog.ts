// CHANGELOG.md (repository root) is part of the build. It has a fixed, small shape - `## <version> – <date>` sections with `### <category>`
// headings and `- ` items - so it is parsed here and rendered by the page itself: no images, links only as plain text links.

export interface ChangelogGroup { title: string, items: string[] }
export interface ChangelogSection { heading: string, version: string, date: string, unreleased: boolean, groups: ChangelogGroup[] }

const UNRELEASED = 'Unveröffentlicht'

export function parseChangelog (text: string): ChangelogSection[] {
  const sections: ChangelogSection[] = []
  let group: ChangelogGroup | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const section = /^## (.+)$/.exec(line)
    if (section) {
      const heading = section[1]!.trim()
      const [version = heading, date = ''] = heading.split(' – ')
      sections.push({ heading, version: version.trim(), date: date.trim(), unreleased: heading === UNRELEASED, groups: [] })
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

/** an item as text parts: `[text](https://…)` becomes a link, everything else stays text (never HTML, never images) */
export function itemParts (item: string): TextPart[] {
  const parts: TextPart[] = []
  let rest = item.replaceAll(/!\[[^\]]*\]\([^)]*\)/g, '')
  for (;;) {
    const m = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/.exec(rest)
    if (!m) {
      break
    }
    if (m.index > 0) {
      parts.push({ text: rest.slice(0, m.index) })
    }
    parts.push({ text: m[1]!, href: m[2]! })
    rest = rest.slice(m.index + m[0].length)
  }
  if (rest) {
    parts.push({ text: rest })
  }
  return parts
}

/** the section of the running version (`2026.10.23+4`), if the changelog has it */
export function currentSection (sections: ChangelogSection[], version: string): ChangelogSection | undefined {
  return sections.find(s => !s.unreleased && s.version === version)
}
