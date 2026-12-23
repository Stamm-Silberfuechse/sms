import tempfile
import unittest
from pathlib import Path

import changelog_release as cr

SAMPLE = """# Änderungen

## Unveröffentlicht

### Neu
- Etwas Neues.

## 2026.10.23+4 – 23.10.2026

### Neu
- Älteres.
"""


class ChangelogTest(unittest.TestCase):
    def test_find_and_items(self):
        heading, body = cr.find(SAMPLE, 'unreleased')
        self.assertEqual(heading, cr.UNRELEASED)
        self.assertTrue(cr.has_item(body))
        self.assertIsNotNone(cr.find(SAMPLE, '2026.10.23+4'))
        self.assertIsNone(cr.find(SAMPLE, '2026.10.24+1'))

    def test_empty_unreleased(self):
        text = SAMPLE.replace('- Etwas Neues.', '')
        self.assertFalse(cr.has_item(cr.find(text, 'unreleased')[1]))
        with self.assertRaises(SystemExit):
            cr.release(text, '2026.10.24+1', '24.10.2026')

    def test_release(self):
        out = cr.release(SAMPLE, '2026.10.24+1', '24.10.2026')
        self.assertIn('## Unveröffentlicht\n\n## 2026.10.24+1 – 24.10.2026\n\n### Neu\n- Etwas Neues.', out)
        self.assertFalse(cr.has_item(cr.find(out, 'unreleased')[1]))
        with self.assertRaises(SystemExit):
            cr.release(out.replace('## Unveröffentlicht', '## Unveröffentlicht\n- x', 1), '2026.10.24+1', '24.10.2026')

    def test_titles(self):
        text = SAMPLE.replace('## Unveröffentlicht', '## Unveröffentlicht · Neue Sachen').replace(
            '23.10.2026', '23.10.2026 · Erste Version'
        )
        self.assertEqual(cr.find(text, 'unreleased')[0], '## Unveröffentlicht · Neue Sachen')
        self.assertIsNotNone(cr.find(text, '2026.10.23+4'))
        out = cr.release(text, '2026.10.24+1', '24.10.2026')
        self.assertIn('## Unveröffentlicht\n\n## 2026.10.24+1 – 24.10.2026 · Neue Sachen\n\n### Neu', out)
        self.assertIn('## 2026.10.23+4 – 23.10.2026 · Erste Version', out)

    def test_period_sections_are_not_versions(self):
        text = SAMPLE + '\n## 21.10.2026 · Erste Beta\n\n- Ganz früh.\n'
        self.assertIsNone(cr.find(text, '21.10.2026'))
        self.assertEqual(cr.find(text, '2026.10.23+4')[1].strip(), '### Neu\n- Älteres.')

    def test_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'CHANGELOG.md'
            path.write_text(SAMPLE, encoding='utf-8')
            cr.PATH = path
            self.assertEqual(cr.main(['--check']), 0)
            self.assertEqual(cr.main(['--has', '2026.10.23+4']), 0)
            self.assertEqual(cr.main(['--has', '2026.10.99+1']), 1)
            self.assertEqual(cr.main(['--release', '2026.10.24+1', '24.10.2026']), 0)
            self.assertEqual(cr.main(['--check']), 1)
            self.assertEqual(cr.main(['--notes', '2026.10.24+1']), 0)


if __name__ == '__main__':
    unittest.main()
