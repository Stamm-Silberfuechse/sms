#!/usr/bin/env python3
"""Content-Security-Policy of the app (#284), written into the built index.html by build-frontend.sh.

The app shows decrypted health data (Fahrtenmappe, Gesundheitsdaten); the policy makes sure no injected script can run or send
anything away: scripts only from the app's own origin (no inline scripts, no eval), connections only to the app's origin, its
Realtime websocket and the sign-in server (Authentik). Styles may be inline (Vuetify), images may come from anywhere over https
(mail previews show the images of a mail).

The sign-in server differs per installation, so the policy is built from the installation's config.json at deploy time and
sent as <meta http-equiv>, not as a server header: dev and beta get it with their own app version.

    python3 deploy/csp.py dist/config.json dist/index.html
"""

import json
import sys
from html import escape
from urllib.parse import urlsplit

MARKER = 'http-equiv="Content-Security-Policy"'


def origin(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme not in ('http', 'https') or not parts.netloc:
        raise ValueError(f'not an http(s) address: {url!r}')
    return f'{parts.scheme}://{parts.netloc}'


def policy(config: dict) -> str:
    """the policy for an installation's config.json"""
    api = origin(config['supabase']['url'])
    socket = ('wss://' if api.startswith('https://') else 'ws://') + urlsplit(api).netloc
    auth = origin(config['oidc']['issuer'])
    connect = ' '.join(dict.fromkeys(["'self'", api, socket, auth]))
    directives = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "media-src 'self' blob:",
        f'connect-src {connect}',
        "frame-src 'self' blob:",
        # the Excel export zips large sheets in a worker it starts from a blob: URL (write-excel-file 4, #293)
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        f"form-action 'self' {auth}",
    ]
    return '; '.join(directives)


def inject(html: str, csp: str) -> str:
    """index.html with the policy as the first element of <head> (replaces an earlier one)"""
    lines = [line for line in html.splitlines(keepends=True) if MARKER not in line]
    html = ''.join(lines)
    tag = f'<meta {MARKER} content="{escape(csp)}">'
    if '<head>' not in html:
        raise ValueError('index.html has no <head>')
    return html.replace('<head>', f'<head>\n    {tag}', 1)


def main(argv: list[str]) -> None:
    if len(argv) != 2:
        sys.exit(__doc__)
    config_path, index_path = argv
    with open(config_path, encoding='utf-8') as f:
        csp = policy(json.load(f))
    with open(index_path, encoding='utf-8') as f:
        html = f.read()
    with open(index_path, 'w', encoding='utf-8') as f:
        f.write(inject(html, csp))


if __name__ == '__main__':
    main(sys.argv[1:])
