#!/usr/bin/env python3
"""Works on CHANGELOG.md (newest version first, section `## Unveröffentlicht` for what is coming).

    changelog_release.py --check                  fail unless `Unveröffentlicht` has at least one list item
    changelog_release.py --has VERSION|unreleased  fail unless that section exists (and, for unreleased, has an item)
    changelog_release.py --release VERSION DATE    `Unveröffentlicht` becomes `## VERSION – DATE`, a new empty one is added above
    changelog_release.py --notes VERSION           prints the body of that section (release notes)

A section heading may end in a short title: `## 2026.12.23+7 – 23.12.2026 · Google Kalender`. A title written on the coming
section (`## Unveröffentlicht · Google Kalender`) is carried over into the version's heading by --release.

Stdlib only. The file is CHANGELOG.md at the repository root (or the path in the environment variable CHANGELOG).
"""

import os
import re
import sys
from pathlib import Path

UNRELEASED = '## Unveröffentlicht'
TITLE = ' · '
PATH = Path(os.environ.get('CHANGELOG') or Path(__file__).resolve().parent.parent / 'CHANGELOG.md')


def sections(text):
    """[(heading line, body text)] for every `## ` section; the part before the first one is dropped."""
    parts = re.split(r'(?m)^(## .*)$', text)
    return [(parts[i], parts[i + 1]) for i in range(1, len(parts) - 1, 2)]


def has_item(body):
    return re.search(r'(?m)^\s*[-*] \S', body) is not None


def is_unreleased(heading):
    return heading.strip().split(TITLE, 1)[0] == UNRELEASED


def find(text, version):
    for heading, body in sections(text):
        if is_unreleased(heading) if version == 'unreleased' else heading.startswith(f'## {version} – '):
            return heading, body
    return None


def release(text, version, date):
    found = find(text, 'unreleased')
    if not found or not has_item(found[1]):
        raise SystemExit('CHANGELOG.md: unter „Unveröffentlicht“ fehlt ein Eintrag')
    if find(text, version):
        raise SystemExit(f'CHANGELOG.md: Version {version} gibt es schon')
    head = found[0].strip()
    title = head[head.index(TITLE) :] if TITLE in head else ''
    return text.replace(found[0], f'{UNRELEASED}\n\n## {version} – {date}{title}', 1)


def main(argv):
    text = PATH.read_text(encoding='utf-8')
    mode = argv[0] if argv else ''
    if '![' in text:
        print('CHANGELOG.md: keine Bilder im Changelog', file=sys.stderr)
        return 1
    if mode == '--check':
        found = find(text, 'unreleased')
        if not found or not has_item(found[1]):
            print('Kein Changelog-Eintrag unter „Unveröffentlicht“ in CHANGELOG.md', file=sys.stderr)
            return 1
    elif mode == '--has' and len(argv) == 2:
        found = find(text, argv[1])
        if not found or (argv[1] == 'unreleased' and not has_item(found[1])):
            print(f'Kein Changelog-Eintrag für {argv[1]} in CHANGELOG.md', file=sys.stderr)
            return 1
    elif mode == '--release' and len(argv) == 3:
        PATH.write_text(release(text, argv[1], argv[2]), encoding='utf-8')
    elif mode == '--notes' and len(argv) == 2:
        found = find(text, argv[1])
        if not found:
            print(f'Kein Changelog-Eintrag für {argv[1]} in CHANGELOG.md', file=sys.stderr)
            return 1
        print(found[1].strip())
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
