#!/usr/bin/env python3
"""Creates or refreshes deploy/.env for the SMS backend. Standard library only.

    python3 generate-env.py --issuer https://auth.example.org/application/o/sms/ --public-url https://sms.example.org

First run: generates every secret. Later runs keep the existing secrets and only refresh the
Authentik public keys (JWT_JWKS, REALTIME_JWT_JWKS), e.g. after rotating the signing certificate in Authentik;
then --issuer and --public-url may be left out (taken from .env). Nothing secret is printed.

JWT_JWKS combines two kinds of keys, and every service (PostgREST, Realtime, Storage) accepts both:
  - Authentik's public signing key(s): user access tokens, issued at login
  - our own symmetric key (JWT_SECRET): ANON_KEY and SERVICE_ROLE_KEY, used by the backend itself

Realtime gets keys of its own (#16): REALTIME_JWT_JWKS holds only Authentik's keys and REALTIME_JWT_SECRET is a random
key nothing signs with, so Realtime accepts only logged-in users (the public ANON_KEY is refused when connecting).
"""

import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.request
from pathlib import Path

ENV = Path(__file__).with_name('.env')


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def hs256_jwt(payload: dict, secret: str) -> str:
    header = b64url(json.dumps({'alg': 'HS256', 'typ': 'JWT'}, separators=(',', ':')).encode())
    body = b64url(json.dumps(payload, separators=(',', ':')).encode())
    sig = hmac.new(secret.encode(), f'{header}.{body}'.encode(), hashlib.sha256).digest()
    return f'{header}.{body}.{b64url(sig)}'


# database roles the services log in as (db/init/99-roles.sql, `sms-admin.py roles`)
ROLE_PASSWORDS = ('DB_PASSWORD_AUTHENTICATOR', 'DB_PASSWORD_STORAGE', 'DB_PASSWORD_AUTH', 'DB_PASSWORD_PGBOUNCER')


def valid_key(token, secret: str, audience: str) -> bool:
    """whether a service key is signed with this secret and carries this audience"""
    try:
        header, body, sig = token.split('.')
        good = hmac.new(secret.encode(), f'{header}.{body}'.encode(), hashlib.sha256).digest()
        claims = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
        return hmac.compare_digest(b64url(good), sig) and claims.get('aud') == audience
    except (AttributeError, ValueError):
        return False


def read_env() -> dict:
    if not ENV.exists():
        return {}
    out = {}
    for line in ENV.read_text().splitlines():
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            out[k] = v.strip("'")
    return out


def fetch_jwks(issuer: str) -> list:
    with urllib.request.urlopen(issuer.rstrip('/') + '/.well-known/openid-configuration', timeout=15) as r:
        jwks_uri = json.load(r)['jwks_uri']
    with urllib.request.urlopen(jwks_uri, timeout=15) as r:
        keys = json.load(r)['keys']
    # only what's needed to verify; Authentik also publishes the x5c certificate chain
    return [{k: v for k, v in key.items() if k in ('kty', 'kid', 'alg', 'use', 'n', 'e', 'crv', 'x', 'y')} for key in keys]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--issuer', help='provider issuer, e.g. https://auth.example.org/application/o/sms/ (default: from .env)')
    p.add_argument('--public-url', help='public URL of the platform, e.g. https://sms.example.org (default: from .env)')
    p.add_argument('--client-id', help='the client id of the provider (audience); default: OIDC_CLIENT_ID of .env, else sms-dev')
    p.add_argument(
        '--renew',
        choices=['jwt', 'roles'],
        action='append',
        default=[],
        help='jwt: new JWT_SECRET and service keys (restart all services); roles: new database role passwords '
        '(then run `sms-admin.py roles` and restart all services)',
    )
    args = p.parse_args()

    env = read_env()
    created = not env
    args.issuer = args.issuer or env.get('OIDC_ISSUER')
    args.public_url = args.public_url or env.get('PUBLIC_URL')
    if not args.issuer or not args.public_url:
        p.error('--issuer and --public-url are needed (no .env with OIDC_ISSUER and PUBLIC_URL yet)')
    env.setdefault('POSTGRES_PASSWORD', secrets.token_urlsafe(32))
    if 'jwt' in args.renew:
        env['JWT_SECRET'] = secrets.token_urlsafe(48)
    env.setdefault('JWT_SECRET', secrets.token_urlsafe(48))
    # every service logs in with a role of its own (the superuser supabase_admin keeps POSTGRES_PASSWORD)
    for name in ROLE_PASSWORDS:
        if 'roles' in args.renew:
            env[name] = secrets.token_urlsafe(32)
        env.setdefault(name, secrets.token_urlsafe(32))
    env['OIDC_CLIENT_ID'] = args.client_id or env.get('OIDC_CLIENT_ID') or 'sms-dev'
    env.setdefault('REALTIME_DB_ENC_KEY', secrets.token_hex(8))  # must be exactly 16 characters
    env.setdefault('REALTIME_SECRET_KEY_BASE', secrets.token_urlsafe(64))
    # nothing signs with it: only Authentik tokens reach Realtime
    env.setdefault('REALTIME_JWT_SECRET', secrets.token_urlsafe(48))
    # the storage gateway (service "gateway"); only used once storage is switched to it (storage-gateway.sh)
    env.setdefault('GATEWAY_S3_KEY', env.get('DRIVE_S3_KEY') or secrets.token_hex(10))
    env.setdefault('GATEWAY_S3_SECRET', env.get('DRIVE_S3_SECRET') or secrets.token_urlsafe(32))
    env.setdefault('GATEWAY_RC_USER', secrets.token_hex(6))
    env.setdefault('GATEWAY_RC_PASS', secrets.token_urlsafe(32))
    # sms-api encrypts secrets the app stores (the organization's SMTP password) with this key
    env.setdefault('SETTINGS_KEY', secrets.token_urlsafe(32))
    # health and bank data are encrypted with this one (docs/privacy.md); changing it: see docs/privacy.md, "Key rotation"
    env.setdefault('DATA_KEY', secrets.token_urlsafe(32))
    ten_years = int(time.time()) + 10 * 365 * 24 * 3600
    # the service keys carry the installation's client id as audience, which PostgREST demands (PGRST_JWT_AUD): a token
    # meant for another installation is refused even if it were signed with a key this one trusts
    for name, role in (('ANON_KEY', 'anon'), ('SERVICE_ROLE_KEY', 'service_role')):
        if not valid_key(env.get(name), env['JWT_SECRET'], env['OIDC_CLIENT_ID']):
            env[name] = hs256_jwt(
                {'role': role, 'iss': 'sms', 'aud': env['OIDC_CLIENT_ID'], 'iat': int(time.time()), 'exp': ten_years},
                env['JWT_SECRET'],
            )

    keys = fetch_jwks(args.issuer)
    env['REALTIME_JWT_JWKS'] = json.dumps({'keys': keys}, separators=(',', ':'))
    keys.append({'kty': 'oct', 'k': b64url(env['JWT_SECRET'].encode()), 'alg': 'HS256'})
    env['JWT_JWKS'] = json.dumps({'keys': keys}, separators=(',', ':'))
    env['OIDC_ISSUER'] = args.issuer
    env['PUBLIC_URL'] = args.public_url.rstrip('/')

    order = [
        'PUBLIC_URL',
        'OIDC_ISSUER',
        'POSTGRES_PASSWORD',
        'JWT_SECRET',
        'ANON_KEY',
        'SERVICE_ROLE_KEY',
        'REALTIME_DB_ENC_KEY',
        'REALTIME_SECRET_KEY_BASE',
        'JWT_JWKS',
        'REALTIME_JWT_SECRET',
        'REALTIME_JWT_JWKS',
    ]
    lines = ['# generated by generate-env.py - secrets, never commit (see .env.example)']
    lines += [f"{k}='{env[k]}'" for k in order] + [f"{k}='{v}'" for k, v in env.items() if k not in order]
    old_umask = os.umask(0o077)
    try:
        ENV.write_text('\n'.join(lines) + '\n')
    finally:
        os.umask(old_umask)
    ENV.chmod(0o600)
    print(f'{"created" if created else "updated"} {ENV} ({len(keys) - 1} Authentik key(s) in JWT_JWKS)')


if __name__ == '__main__':
    main()
