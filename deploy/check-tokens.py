#!/usr/bin/env python3
"""Checks that this installation accepts only tokens made for it (SMS #239, #11, #16). Needs .env; prints no secrets.

PostgREST: refuses tokens of another installation, forged ones (no signature, changed claims) and expired ones.
Realtime: refuses the public ANON_KEY (only logged-in users) and accepts a token signed with its own key.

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


def token(claims: dict, secret: str, alg: str = 'HS256') -> str:
    head = b64(json.dumps({'alg': alg, 'typ': 'JWT'}).encode())
    body = b64(json.dumps(claims).encode())
    return f'{head}.{body}.{b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())}'


def status(t: str) -> int:
    try:
        return urllib.request.urlopen(urllib.request.Request(url, headers={'Authorization': f'Bearer {t}'}), timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code


def realtime_status(t: str) -> int:
    """a broadcast through Realtime's HTTP API (tenant from the Host header, as Caddy sets it)"""
    body = json.dumps({'messages': [{'topic': 'check-tokens', 'event': 'check', 'payload': {}}]}).encode()
    headers = {'Host': 'realtime-dev.sms', 'apikey': t, 'Authorization': f'Bearer {t}', 'Content-Type': 'application/json'}
    rt = f'http://127.0.0.1:{env.get("REALTIME_PORT", "8131")}/api/broadcast'
    try:
        return urllib.request.urlopen(urllib.request.Request(rt, data=body, headers=headers, method='POST'), timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code


def tampered(t: str, **changes) -> str:
    """the token with changed claims but the old signature"""
    head, body, sig = t.split('.')
    claims = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
    return f'{head}.{b64(json.dumps({**claims, **changes}).encode())}.{sig}'


now = int(time.time())
base = {'role': 'service_role', 'iss': 'sms', 'iat': now, 'exp': now + 300}
anon = {'role': 'anon', 'iss': 'sms', 'aud': client, 'iat': now, 'exp': now + 300}
cases = [
    ('own service key', status, env['SERVICE_ROLE_KEY'], True),
    ('right key, audience of another installation', status, token({**base, 'aud': 'sms-other'}, env['JWT_SECRET']), False),
    ('right audience, key of another installation', status, token({**base, 'aud': client}, 'not-this-secret'), False),
    ('expired', status, token({**base, 'aud': client, 'iat': now - 600, 'exp': now - 300}, env['JWT_SECRET']), False),
    ('no signature (alg none)', status, token({**base, 'aud': client}, '', 'none').rsplit('.', 1)[0] + '.', False),
    ('public key with the role changed to service_role', status, tampered(env['ANON_KEY'], role='service_role'), False),
    ('Realtime: public key', realtime_status, env['ANON_KEY'], False),
]
if env.get('REALTIME_JWT_SECRET'):
    cases.append(('Realtime: token signed with its own key', realtime_status, token(anon, env['REALTIME_JWT_SECRET']), True))
bad = 0
for name, check, t, want in cases:
    code = check(t)
    ok = (200 <= code < 300) == want
    bad += not ok
    print(f'{"ok  " if ok else "FAIL"} {name}: {code}')
sys.exit(1 if bad else 0)
