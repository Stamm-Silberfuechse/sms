"""Tests of deploy/csp.py: python3 -m unittest deploy/test_csp.py"""

import unittest

from csp import inject, policy

CONFIG = {
    'supabase': {'url': 'https://sms.example.org'},
    'oidc': {'issuer': 'https://auth.example.org/application/o/sms/'},
}


class PolicyTest(unittest.TestCase):
    def test_only_own_scripts_and_known_connections(self):
        csp = policy(CONFIG)
        self.assertIn("script-src 'self';", csp)
        self.assertIn("worker-src 'self' blob:;", csp)
        self.assertNotIn('unsafe-eval', csp)
        self.assertIn("connect-src 'self' https://sms.example.org wss://sms.example.org https://auth.example.org;", csp)
        self.assertIn("object-src 'none'", csp)

    def test_rejects_odd_addresses(self):
        with self.assertRaises(ValueError):
            policy({**CONFIG, 'oidc': {'issuer': 'javascript:alert(1)'}})

    def test_inject_once_at_the_top_of_head(self):
        html = '<html><head>\n<title>SMS</title></head></html>'
        once = inject(html, policy(CONFIG))
        twice = inject(once, policy(CONFIG))
        self.assertEqual(once, twice)
        self.assertEqual(once.count('Content-Security-Policy'), 1)
        self.assertLess(once.index('Content-Security-Policy'), once.index('<title>'))
        self.assertIn('&#x27;self&#x27;', once)


if __name__ == '__main__':
    unittest.main()
