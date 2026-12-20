#!/usr/bin/env python3
"""Checks that this installation's PostgREST accepts only tokens made for it (SMS #239). Needs .env; prints no secrets.

python3 check-tokens.py [REST_URL]     default http://127.0.0.1:$REST_PORT (8130)
"""

import base64
import hashlib
import hmac
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

env = {}
for line in (Path(__file__).with_name('.env')).read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k] = v.strip("'")
url = (sys.argv[1] if len(sys.argv) > 1 else f'http://127.0.0.1:{env.get("REST_PORT", "8130")}') + '/persons?select=id&limit=1'
client = env.get('OIDC_CLIENT_ID', 'sms-dev')


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def token(claims: dict, secret: str) -> str:
    head = b64(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())
    body = b64(json.dumps(claims).encode())
    return f'{head}.{body}.{b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())}'


def status(t: str) -> int:
    try:
        return urllib.request.urlopen(urllib.request.Request(url, headers={'Authorization': f'Bearer {t}'}), timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code


now = int(time.time())
base = {'role': 'service_role', 'iss': 'sms', 'iat': now, 'exp': now + 300}
cases = [
    ('own service key', env['SERVICE_ROLE_KEY'], True),
    ('right key, audience of another installation', token({**base, 'aud': 'sms-other'}, env['JWT_SECRET']), False),
    ('right audience, key of another installation', token({**base, 'aud': client}, 'not-this-installations-secret'), False),
]
bad = 0
for name, t, want in cases:
    code = status(t)
    ok = (code == 200) == want
    bad += not ok
    print(f'{"ok  " if ok else "FAIL"} {name}: {code}')
sys.exit(1 if bad else 0)
