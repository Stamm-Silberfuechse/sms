#!/usr/bin/env python3
"""Operator tool for an SMS installation. Needs Python 3.9+ and PyYAML; run it next to compose.yaml.

    python3 sms-admin.py migrate              apply new database migrations (db/migrations/*.sql)
    python3 sms-admin.py provision            apply sms.config.yaml: organizations, roles, fields, ...
                                              and the matching Authentik groups
    python3 sms-admin.py provision --check    only validate the config and show what Authentik would get
    python3 sms-admin.py status               applied migrations, organizations, roles and their groups
    python3 sms-admin.py test                 run the database tests (db/tests/*.test.sql, rolled back)
    python3 sms-admin.py import FILE          import data in the SMS import format (IMPORT.md);
                                              --replace first deletes the organization's data
    python3 sms-admin.py link ORG REF EMAIL   link the Authentik login with that email to the person
                                              with import ref REF (e.g. to try the app as a parent)
    python3 sms-admin.py frontend-config      print the app's config.json (from sms.config.yaml and .env)
    python3 sms-admin.py roles                set the database roles' passwords from .env (after generate-env.py --renew roles)
    python3 sms-admin.py seal                 encrypt health/bank data still stored in clear text, and everything
                                              under an older key after DATA_KEY changed or in the old format v1 (docs/privacy.md)

provision talks to Authentik with an admin API token from the environment variable
AUTHENTIK_ADMIN_TOKEN (it isn't stored anywhere by this tool). The database is reached with
`docker compose exec db psql`; set SMS_PSQL to use another psql command instead.
"""

import argparse
import json
import os
import re
import secrets
import shlex
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
MIGRATIONS = HERE / 'db' / 'migrations'
TESTS = HERE / 'db' / 'tests'
GRANTS = HERE / 'db' / 'grants.sql'
# person columns for the photo consent by use (website, social media, print), read from the import file like a custom field
CONSENT_KEYS = ('photo_consent', 'photo_consent_social', 'photo_consent_print')

FIELD_TYPES = {'text', 'textarea', 'number', 'date', 'boolean', 'select', 'email', 'tel'}
SECTIONS = ('general', 'health', 'bank')
KEY = re.compile(r'^[a-z0-9_]{1,40}$')
SLUG = re.compile(r'^[a-z0-9][a-z0-9-]{1,40}$')
COLOR_KEY = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


class ConfigError(Exception):
    pass


# --------------------------------------------------------------------------------------------
# database
# --------------------------------------------------------------------------------------------
def psql(sql: str) -> str:
    cmd = shlex.split(os.environ.get('SMS_PSQL', '')) or [
        'docker',
        'compose',
        '--project-directory',
        str(HERE),
        'exec',
        '-T',
        'db',
        'psql',
        '-U',
        'supabase_admin',
        '-d',
        'postgres',
    ]
    res = subprocess.run(
        [*cmd, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'], input=sql, capture_output=True, text=True, check=False
    )
    if res.returncode != 0:
        raise SystemExit(f'psql failed:\n{res.stderr.strip()}')
    return res.stdout.strip()


def literal(value) -> str:
    """A SQL literal for any JSON-able value, dollar-quoted so no escaping can go wrong."""
    text = json.dumps(value, ensure_ascii=False)
    tag = f'j{secrets.token_hex(6)}'
    return f'${tag}${text}${tag}$::jsonb'


def migrate(_args):
    psql(
        'create schema if not exists app;'
        'create table if not exists app.schema_migrations (name text primary key, applied_at timestamptz not null default now());'
    )
    done = set(psql('select name from app.schema_migrations').splitlines())
    pending = [f for f in sorted(MIGRATIONS.glob('*.sql')) if f.name not in done]
    for f in pending:
        print(f'applying {f.name}')
        psql(f'begin;\n{f.read_text()}\n;insert into app.schema_migrations (name) values ({sql_text(f.name)});\ncommit;')
    psql(GRANTS.read_text())
    if psql("select count(*) from pg_constraint where conname = 'sealed' and not convalidated") not in ('', '0'):
        print('health/bank data may still be stored in clear text: run `python3 sms-admin.py seal` (after sms-api is up)')
    # PostgREST caches the schema; tell it to reload
    psql("notify pgrst, 'reload schema';")
    print(f'{len(pending)} migration(s) applied' if pending else 'database is up to date')


ROLE_PASSWORDS = {
    'authenticator': 'DB_PASSWORD_AUTHENTICATOR',
    'supabase_storage_admin': 'DB_PASSWORD_STORAGE',
    'supabase_auth_admin': 'DB_PASSWORD_AUTH',
    'pgbouncer': 'DB_PASSWORD_PGBOUNCER',
}


def roles(_args):
    """sets the database roles' passwords to the DB_PASSWORD_* of .env (after generate-env.py --renew roles; then
    restart the services: docker compose up -d)"""
    env = read_env()
    todo = {role: env[key] for role, key in ROLE_PASSWORDS.items() if env.get(key)}
    if not todo:
        raise SystemExit('.env has no DB_PASSWORD_* yet: run generate-env.py first')
    # the passwords go through stdin, never onto a command line
    psql(''.join(f'alter role {role} with password {sql_text(pw)};\n' for role, pw in todo.items()))
    print(f'passwords set for {", ".join(todo)}; restart the services (docker compose up -d --force-recreate rest storage api)')


def sql_text(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


# --------------------------------------------------------------------------------------------
# config
# --------------------------------------------------------------------------------------------
def load_config(path: Path) -> dict:
    if not path.exists():
        raise ConfigError(f'{path} not found (start from sms.config.example.yaml)')
    cfg = yaml.safe_load(path.read_text()) or {}
    permissions = set(json.loads(psql('select to_json(app.permission_keys())')))

    ak = (cfg.get('platform') or {}).get('authentik') or {}
    for k in ('url', 'role_group_name'):
        if not ak.get(k):
            raise ConfigError(f'platform.authentik.{k} is missing')
    orgs = cfg.get('organizations') or []
    if not orgs:
        raise ConfigError('no organizations configured')

    slugs = set()
    for org in orgs:
        where = f'organization {org.get("slug")!r}'
        if not SLUG.match(str(org.get('slug', ''))):
            raise ConfigError(f'{where}: slug must be lowercase letters, digits and dashes')
        if org['slug'] in slugs:
            raise ConfigError(f'{where}: slug used twice')
        slugs.add(org['slug'])
        if not org.get('name'):
            raise ConfigError(f'{where}: name is missing')
        org.setdefault('short_name', org['name'])
        for kind in ('roles', 'group_kinds', 'calendars', 'awards'):
            keys = [item.get('key') for item in org.get(kind) or []]
            bad = [k for k in keys if not KEY.match(str(k))]
            if bad or len(keys) != len(set(keys)):
                raise ConfigError(f'{where}: {kind} need unique keys of a-z, 0-9, _ (got {keys})')
            for item in org.get(kind) or []:
                if not item.get('name'):
                    raise ConfigError(f'{where}: {kind} {item["key"]!r} has no name')
        for role in org.get('roles') or []:
            unknown = set(role.get('permissions') or []) - permissions
            if unknown:
                raise ConfigError(f'{where}: role {role["key"]!r} has unknown permissions {sorted(unknown)}')
        fields = org.get('fields') or {}
        for section in fields:
            if section not in SECTIONS:
                raise ConfigError(f'{where}: unknown field section {section!r} (use {", ".join(SECTIONS)})')
            keys = [f.get('key') for f in fields[section] or []]
            if any(not KEY.match(str(k)) for k in keys) or len(keys) != len(set(keys)):
                raise ConfigError(f'{where}: fields.{section} need unique keys of a-z, 0-9, _')
            for f in fields[section] or []:
                f.setdefault('label', f['key'])
                if f.setdefault('type', 'text') not in FIELD_TYPES:
                    raise ConfigError(f'{where}: field {f["key"]!r} has unknown type {f["type"]!r}')
                if f['type'] == 'select' and not f.get('options'):
                    raise ConfigError(f'{where}: select field {f["key"]!r} needs options')
        # award stages: unique keys across all tracks, each with a name
        stages = [st.get('key') for track in org.get('awards') or [] for st in track.get('stages') or []]
        if any(not KEY.match(str(k)) for k in stages) or len(stages) != len(set(stages)):
            raise ConfigError(f'{where}: award stages need unique keys of a-z, 0-9, _ (got {stages})')
        for track in org.get('awards') or []:
            for st in track.get('stages') or []:
                if not st.get('name'):
                    raise ConfigError(f'{where}: award stage {st["key"]!r} has no name')
        # color palette: keys of a-z, 0-9 and dashes, hex values (#rrggbb)
        color_keys = [c.get('key') for c in org.get('colors') or []]
        if any(not COLOR_KEY.match(str(k)) for k in color_keys) or len(color_keys) != len(set(color_keys)):
            raise ConfigError(f'{where}: colors need unique keys of a-z, 0-9 and dashes (got {color_keys})')
        for c in org.get('colors') or []:
            c.setdefault('name', c['key'])
            if not HEX.match(str(c.get('light', ''))) or (c.get('dark') and not HEX.match(str(c['dark']))):
                raise ConfigError(f'{where}: color {c["key"]!r} needs light (and optionally dark) as #rrggbb')
        kinds = {k['key'] for k in org.get('group_kinds') or []}
        calendars = {c['key'] for c in org.get('calendars') or []}

        check_groups(org.get('groups'), where, kinds, calendars)
    return cfg


def check_groups(items, where: str, kinds: set, calendars: set):
    for g in items or []:
        if not g.get('name'):
            raise ConfigError(f'{where}: a group has no name')
        if g.get('kind') and g['kind'] not in kinds:
            raise ConfigError(f'{where}: group {g["name"]!r} has unknown kind {g["kind"]!r}')
        if g.get('calendar') and g['calendar'] not in calendars:
            raise ConfigError(f'{where}: group {g["name"]!r} has unknown calendar {g["calendar"]!r}')
        check_groups(g.get('children'), where, kinds, calendars)


# --------------------------------------------------------------------------------------------
# Authentik
# --------------------------------------------------------------------------------------------
class Authentik:
    def __init__(self, url: str, token: str):
        self.base = url.rstrip('/') + '/api/v3'
        self.token = token

    def call(self, method: str, path: str, body=None):
        req = urllib.request.Request(
            self.base + path,
            method=method,
            data=json.dumps(body).encode() if body is not None else None,
            headers={'Authorization': f'Bearer {self.token}', 'Content-Type': 'application/json'},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r) if r.status != 204 else None
        except urllib.error.HTTPError as e:
            raise SystemExit(f'Authentik {method} {path}: {e.code} {e.read().decode()[:300]}') from e

    def groups(self) -> list:
        out, page = [], 1
        while page:
            res = self.call('GET', f'/core/groups/?include_users=false&page_size=200&page={page}')
            out += res['results']
            page = res['pagination'].get('next') or 0
        return out


def sms_attr(group: dict) -> dict:
    return (group.get('attributes') or {}).get('sms') or {}


def ensure_group(ak: Authentik, existing: list, match, name: str, attributes: dict, *, check: bool) -> str:
    """Finds the group by its sms attributes (or else by name); creates or updates it. Returns its pk."""
    group = next((g for g in existing if match(sms_attr(g))), None) or next((g for g in existing if g['name'] == name), None)
    if group is None:
        print(f'  + Authentik group {name!r}')
        if check:
            return ''
        group = ak.call('POST', '/core/groups/', {'name': name, 'is_superuser': False, 'attributes': attributes})
        existing.append(group)
        return group['pk']
    merged = {**(group.get('attributes') or {}), **attributes}
    if group['name'] != name or group.get('attributes') != merged:
        print(f'  ~ Authentik group {group["name"]!r} -> {name!r}')
        if not check:
            ak.call('PATCH', f'/core/groups/{group["pk"]}/', {'name': name, 'attributes': merged})
    return group['pk']


PLATFORM_USER = 'sms-platform'
PENDING_GROUP = 'Pending Approval'
LOGIN_ADMIN_PERMISSIONS = [
    'authentik_core.view_authenticatedsession',
    'authentik_core.delete_authenticatedsession',
    *(
        f'authentik_stages_authenticator_{kind}.{verb}_{kind}device'
        for kind in ('totp', 'webauthn', 'static')
        for verb in ('view', 'delete')
    ),
]
PLATFORM_ROLE = 'SMS Plattform'
INVITATION_STAGE = 'sms-invitation'
INVITATION_FLOW = 'sms-invitation'
REGISTRATION_FLOW = 'enrollment-approval'


def set_env(key: str, value: str):
    """writes KEY='value' into .env (replacing an existing line), without printing it"""
    path = HERE / '.env'
    lines = [line for line in path.read_text().splitlines() if not line.startswith(f'{key}=')]
    lines.append(f"{key}='{value}'")
    path.write_text('\n'.join(lines) + '\n')
    path.chmod(0o600)


def ensure_platform_account(ak: 'Authentik', role_group_pks: list, check: bool, ak_cfg: dict):
    """The service account sms-api uses, with only what it needs: view users (to link existing
    logins), create invitations (new logins are created by Authentik's own sms-invitation flow,
    never by the service), and change the members of the SMS role groups. It can't create or edit
    users, so it can't put anyone into other groups. The role is rebuilt on every run, so its
    permissions are exactly these. Each installation has its own (platform.authentik.service_account, default sms-platform), so
    provisioning one never changes what another may do; the same goes for its invitation flow and the access group."""
    user_name = ak_cfg.get('service_account', PLATFORM_USER)
    role_name = PLATFORM_ROLE if user_name == PLATFORM_USER else f'{PLATFORM_ROLE} ({user_name})'
    invitation_flow = ak_cfg.get('invitation_flow', INVITATION_FLOW)
    access_group = ak_cfg.get('access_group')
    pending_group = ak_cfg.get('pending_group', PENDING_GROUP)
    registration_flow = ak_cfg.get('registration_flow', REGISTRATION_FLOW)
    print(f'Authentik service account {user_name!r}')
    if check:
        return
    for r in ak.call('GET', '/rbac/roles/?' + urllib.parse.urlencode({'search': role_name}))['results']:
        if r['name'] == role_name:
            ak.call('DELETE', f'/rbac/roles/{r["pk"]}/')
    role = ak.call('POST', '/rbac/roles/', {'name': role_name})
    assign = f'/rbac/permissions/assigned_by_roles/{role["pk"]}/assign/'
    ak.call('POST', assign, {'permissions': ['authentik_core.view_user', 'authentik_stages_invitation.add_invitation']})
    # Logins are managed from the app, but only with what can't take over an Authentik account: see and end sessions,
    # see and remove second factors (lost phone). NOT change_user / reset_user_password / set_password: those are global in
    # Authentik, so a leaked token could change a superuser's e-mail or password. Approving, roles and blocking need no
    # Authentik permission beyond the group membership below (blocking lives in the app's database). sms-api also refuses
    # superusers, service accounts and the caller itself.
    ak.call('POST', assign, {'permissions': LOGIN_ADMIN_PERMISSIONS})
    for pk in role_group_pks:
        ak.call(
            'POST',
            assign,
            {
                'permissions': [
                    'authentik_core.view_group',
                    'authentik_core.add_user_to_group',
                    'authentik_core.remove_user_from_group',
                ],
                'model': 'authentik_core.group',
                'object_pk': pk,
            },
        )
    flows = ak.call('GET', '/flows/instances/?' + urllib.parse.urlencode({'slug': invitation_flow}))['results']
    if not flows:
        raise ConfigError(f'Authentik flow {invitation_flow!r} is missing (see the sms-*-invitation-flow blueprints)')
    for flow in flows:
        ak.call(
            'POST',
            assign,
            {'permissions': ['authentik_flows.view_flow'], 'model': 'authentik_flows.flow', 'object_pk': flow['pk']},
        )
    # the group that lets a login open the app: look it up and add people (approving, roles, linking), nothing more
    if access_group:
        found = [g for g in ak.groups() if g['name'] == access_group]
        if not found:
            raise ConfigError(f'Authentik group {access_group!r} (platform.authentik.access_group) does not exist')
        ak.call(
            'POST',
            assign,
            {
                'permissions': ['authentik_core.view_group', 'authentik_core.add_user_to_group'],
                'model': 'authentik_core.group',
                'object_pk': found[0]['pk'],
            },
        )
    # invitations it created: it may see and withdraw them
    perm_ids = []
    for codename in ('view_invitation', 'delete_invitation'):
        found = ak.call('GET', '/rbac/permissions/?' + urllib.parse.urlencode({'codename': codename}))['results']
        perm_ids += [p['id'] for p in found if p['codename'] == codename and p.get('app_label') == 'authentik_stages_invitation']
    name = f'{role_name}: eigene Einladungen'
    for i in ak.call('GET', '/rbac/initial_permissions/?page_size=100')['results']:
        if i['name'].startswith(f'{role_name}:'):
            ak.call('DELETE', f'/rbac/initial_permissions/{i["pk"]}/')
    ak.call('POST', '/rbac/initial_permissions/', {'name': name, 'role': role['pk'], 'permissions': perm_ids})

    users = ak.call('GET', '/core/users/?' + urllib.parse.urlencode({'username': user_name}))['results']
    if users:
        user_pk = users[0]['pk']
    else:
        user_pk = ak.call('POST', '/core/users/service_account/', {'name': user_name, 'create_group': False, 'expiring': False})[
            'user_pk'
        ]
        print('  + service account created')
    # service accounts come with an app password (basic auth); sms-api needs an API (bearer) token
    for t in ak.call('GET', '/core/tokens/?' + urllib.parse.urlencode({'user__username': user_name}))['results']:
        if t['intent'] == 'app_password' and t['user'] == user_pk:
            ak.call('DELETE', f'/core/tokens/{t["identifier"]}/')
    identifier = f'{user_name}-api'
    if not ak.call('GET', '/core/tokens/?' + urllib.parse.urlencode({'identifier': identifier}))['results']:
        ak.call(
            'POST',
            '/core/tokens/',
            {
                'identifier': identifier,
                'intent': 'api',
                'user': user_pk,
                'expiring': False,
                'description': 'sms-api (deploy/.env AUTHENTIK_API_TOKEN)',
            },
        )
    key = ak.call('GET', f'/core/tokens/{identifier}/view_key/')['key']
    if read_env().get('AUTHENTIK_API_TOKEN') != key:
        set_env('AUTHENTIK_API_TOKEN', key)
        print('  + API token stored in .env')
    ak.call('POST', f'/rbac/roles/{role["pk"]}/add_user/', {'pk': user_pk})
    # what sms-api needs to know about this installation's Authentik setup
    for key, value in (
        ('AUTHENTIK_INVITATION_FLOW', invitation_flow),
        ('AUTHENTIK_ACCESS_GROUP', access_group or ''),
        ('AUTHENTIK_PENDING_GROUP', pending_group),
        ('AUTHENTIK_REGISTRATION_FLOW', registration_flow),
        ('REQUIRE_MFA', 'false' if ak_cfg.get('require_mfa') is False else 'true'),
    ):
        if read_env().get(key, '') != value:
            set_env(key, value)
            print(f'  + {key} stored in .env')
    if not read_env().get('AUTHENTIK_URL'):
        set_env('AUTHENTIK_URL', ak.base.removesuffix('/api/v3'))


def provision(args):
    cfg = load_config(Path(args.config))
    ak_cfg = cfg['platform']['authentik']
    token = os.environ.get('AUTHENTIK_ADMIN_TOKEN')
    if not token:
        raise ConfigError('set AUTHENTIK_ADMIN_TOKEN (an Authentik admin API token) for provisioning')
    ak = Authentik(ak_cfg['url'], token)
    existing = ak.groups()
    print('config is valid' if args.check else 'provisioning')

    # platform admins are Authentik superusers now; the former "admin" group is retired
    for g in existing:
        if sms_attr(g).get('admin') is True:
            print(f'  - Authentik group {g["name"]!r} (platform admins are Authentik superusers now)')
            if not args.check:
                ak.call('DELETE', f'/core/groups/{g["pk"]}/')
    all_role_groups = []

    for org in cfg['organizations']:
        print(f'organization {org["slug"]}')
        if not args.check:
            org_id = psql(f'select app.apply_config({literal(org)})')
            if org.get('colors'):
                psql(f'select app.apply_colors({sql_text(org_id)}::uuid, {literal(org["colors"])})')
            print(f'  database: organization {org_id} up to date')
        role_keys = set()
        group_pks = []
        for role in org.get('roles') or []:
            role_keys.add(role['key'])
            name = ak_cfg['role_group_name'].format(org=org['short_name'], role=role['name'])
            pk = ensure_group(
                ak,
                existing,
                lambda a, r=role, o=org: a.get('org') == o['slug'] and a.get('role') == r['key'],
                name,
                {'sms': {'org': org['slug'], 'role': role['key']}},
                check=args.check,
            )
            group_pks.append(pk)
            if not args.check:
                psql(
                    f'update public.roles set authentik_group = {sql_text(pk)}::uuid from public.organizations o '
                    f'where o.id = roles.organization_id and o.slug = {sql_text(org["slug"])} '
                    f'and roles.key = {sql_text(role["key"])}'
                )
        for g in existing:
            a = sms_attr(g)
            if a.get('org') == org['slug'] and a.get('role') not in role_keys:
                print(
                    f'  ! Authentik group {g["name"]!r} grants role {a.get("role")!r}, which is no longer configured '
                    f'(kept; delete it in Authentik if nobody needs it)'
                )
        all_role_groups.extend(group_pks)
    # groups the app may fill: the registrations waiting for approval, and the groups listed in the configuration
    # (access to other applications, e.g. "Fermate Admins"); marked sms.managed so the app lists them
    managed = [ak_cfg.get('pending_group', PENDING_GROUP), *(ak_cfg.get('managed_groups') or [])]
    managed_pks = []
    for name in managed:
        group = next((g for g in existing if g['name'] == name), None)
        if not group:
            print(f'  ! Authentik group {name!r} does not exist (skipped)')
            continue
        managed_pks.append(group['pk'])
        if not sms_attr(group).get('managed') and not args.check:
            attributes = {**(group.get('attributes') or {}), 'sms': {**sms_attr(group), 'managed': True}}
            ak.call('PATCH', f'/core/groups/{group["pk"]}/', {'attributes': attributes})
            print(f'  ~ Authentik group {name!r} marked as managed by the app')
    ensure_platform_account(ak, [pk for pk in [*all_role_groups, *managed_pks] if pk], args.check, ak_cfg)
    print('done' if not args.check else 'check finished, nothing changed')


def status(_args):
    print('migrations:', psql("select coalesce(string_agg(name, ', ' order by name), 'none') from app.schema_migrations"))
    print(
        psql("""
      select format('%s (%s): next member no %s, %s persons, %s groups', o.slug, o.name, o.next_member_no,
                    (select count(*) from public.persons p where p.organization_id = o.id),
                    (select count(*) from public.groups g where g.organization_id = o.id))
             || coalesce(E'\n' || (select string_agg(format('  role %s (%s): %s, Authentik group %s', r.key, r.name,
                    array_to_string(r.permissions, ' '), coalesce(r.authentik_group::text, 'none')), E'\n' order by r.sort)
                    from public.roles r where r.organization_id = o.id), '')
      from public.organizations o order by o.slug""")
        or 'no organizations yet'
    )


def stage_of(config: Path) -> str:
    """development | beta | staging | production, from platform.deployment.stage (default: production)."""
    cfg = yaml.safe_load(config.read_text()) or {}
    return ((cfg.get('platform') or {}).get('deployment') or {}).get('stage', 'production')


def import_data(args):
    if args.replace and stage_of(HERE / 'sms.config.yaml') != 'development':
        raise ConfigError("--replace deletes the organization's data: only allowed on a development installation")
    doc = json.loads(Path(args.file).read_text())
    if doc.get('format') != 'sms-import/1':
        raise ConfigError(f"{args.file}: format must be 'sms-import/1', not {doc.get('format')!r}")
    slug = doc.get('organization', '')
    if not SLUG.match(slug):
        raise ConfigError(f'{args.file}: invalid organization {slug!r}')
    # values for fields the organization doesn't define would be stored but never shown: warn
    known = {}
    for line in psql(
        f"select fd.section || ' ' || fd.key from public.field_definitions fd join public.organizations o "
        f'on o.id = fd.organization_id where o.slug = {sql_text(slug)} and fd.active'
    ).splitlines():
        section, key = line.split(' ', 1)
        known.setdefault(section, set()).add(key)
    unknown = set()
    for person in doc.get('persons') or []:
        for section, attr in (('general', 'custom'), ('health', 'health'), ('bank', 'bank')):
            unknown |= {
                f'{section}.{k}' for k in (person.get(attr) or {}) if k not in known.get(section, set()) and k not in CONSENT_KEYS
            }
    if unknown:
        print(f'warning: fields not configured for {slug} (stored, but not shown): {", ".join(sorted(unknown))}')
    # photo_consent is a person column; the database import reads it through the custom fields
    for person in doc.get('persons') or []:
        for key in CONSENT_KEYS:
            if key in person:
                person.setdefault('custom', {})[key] = bool(person.pop(key))
    if args.replace:
        print(f'replacing all data of {slug}')
    # health and bank values are stored encrypted only
    org_id = psql(f'select id from public.organizations where slug = {sql_text(slug)}')
    if not org_id:
        raise ConfigError(f'organization {slug!r} is not provisioned')
    doc = json.loads(vault('import', org_id, data=doc))
    counts = json.loads(psql(f'select app.import_org({literal(doc)}, {"true" if args.replace else "false"})'))
    # photo consent is a column now; older files carry it as custom field
    # (website = photo_consent; a file with only that older key means: all uses)
    psql(f"""update public.persons p set photo_consent = coalesce((p.custom ->> 'photo_consent')::boolean, false),
               photo_consent_social = coalesce(
                 (p.custom ->> 'photo_consent_social')::boolean, (p.custom ->> 'photo_consent')::boolean, false),
               photo_consent_print = coalesce(
                 (p.custom ->> 'photo_consent_print')::boolean, (p.custom ->> 'photo_consent')::boolean, false),
               custom = p.custom - 'photo_consent' - 'photo_consent_social' - 'photo_consent_print'
             from public.organizations o where o.id = p.organization_id and o.slug = {sql_text(slug)}
               and (p.custom ? 'photo_consent' or p.custom ? 'photo_consent_social' or p.custom ? 'photo_consent_print')""")
    print('imported: ' + ', '.join(f'{v} {k}' for k, v in counts.items()))


# --------------------------------------------------------------------------------------------
# encrypted data (docs/privacy.md): sms-api holds the key, so the values go through its container
# --------------------------------------------------------------------------------------------
def vault(*args: str, data=None) -> str:
    cmd = shlex.split(os.environ.get('SMS_VAULT', '')) or [
        'docker',
        'compose',
        '--project-directory',
        str(HERE),
        'exec',
        '-T',
        'api',
        'node',
        'src/tools/seal.js',
    ]
    res = subprocess.run(
        [*cmd, *args], input=None if data is None else json.dumps(data), capture_output=True, text=True, check=False
    )
    if res.returncode != 0:
        raise SystemExit(f'sms-api could not encrypt (is it running, is DATA_KEY set?): {res.stderr.strip()[:300]}')
    return res.stdout


def seal(_args):
    kid = vault('key-id').strip()
    if not re.fullmatch(r'[0-9a-f]{8}', kid):
        raise SystemExit('unexpected key id from sms-api')
    # current = format v2 (bound to the row, #12) with the current key; v1 values and older keys are re-encrypted
    current = sql_text(f'enc:v2:{kid}:%')
    # every value that isn't encrypted with the current key
    rows = json.loads(
        psql(f"""select json_build_object(
          'person_details', coalesce((select json_agg(json_build_object('person_id', d.person_id, 'section', d.section,
              'organization_id', d.organization_id, 'data', d.data)) from public.person_details d
            where exists (select 1 from jsonb_each(d.data) e
                          where jsonb_typeof(e.value) <> 'string' or (e.value #>> '{{}}') not like {current})), '[]'),
          'event_registrations', coalesce((select json_agg(json_build_object('id', r.id, 'organization_id', r.organization_id,
              'diet', r.diet, 'allergies', r.allergies, 'answers', r.answers)) from public.event_registrations r
            where (r.diet <> '' and r.diet not like {current}) or (r.allergies <> '' and r.allergies not like {current})
               or exists (select 1 from jsonb_each(r.answers) e
                          where jsonb_typeof(e.value) <> 'string' or (e.value #>> '{{}}') not like {current})), '[]'),
          'sepa_runs', coalesce((select json_agg(json_build_object('id', s.id, 'organization_id', s.organization_id,
              'xml', s.xml)) from public.sepa_runs s where s.xml not like {current}), '[]'),
          'registration_signatures', coalesce((select json_agg(json_build_object('submission_id', g.submission_id,
              'organization_id', g.organization_id, 'image', g.image))
            from public.registration_signatures g where g.image not like {current}), '[]'))""")
    )
    counts = {k: len(v) for k, v in rows.items()}
    if sum(counts.values()):
        sealed = json.loads(vault('rows', data=rows))
        # replica: no triggers, so encrypting changes neither the history nor the activity log nor updated_at
        psql(f"""begin;
          set local session_replication_role = replica;
          update public.person_details d set data = x.data
            from jsonb_to_recordset({literal(sealed['person_details'])})
              x(person_id uuid, section public.field_section, data jsonb)
            where d.person_id = x.person_id and d.section = x.section;
          update public.event_registrations r set diet = x.diet, allergies = x.allergies, answers = x.answers
            from jsonb_to_recordset({literal(sealed['event_registrations'])}) x(id uuid, diet text, allergies text, answers jsonb)
            where r.id = x.id;
          update public.sepa_runs s set xml = x.xml
            from jsonb_to_recordset({literal(sealed['sepa_runs'])}) x(id uuid, xml text) where s.id = x.id;
          update public.registration_signatures g set image = x.image
            from jsonb_to_recordset({literal(sealed['registration_signatures'])}) x(submission_id uuid, image text)
            where g.submission_id = x.submission_id;
          commit;""")
    psql("""alter table public.person_details validate constraint sealed;
      alter table public.event_registrations validate constraint sealed;
      alter table public.sepa_runs validate constraint sealed;""")
    # the stored documents (files in the private bucket) are not in the database: sms-api re-encrypts them in place
    files = json.loads(
        psql(
            """select coalesce(json_agg(json_build_object('id', id, 'organization_id', organization_id,
              'storage_path', storage_path)), '[]') from public.person_files"""
        )
    )
    done = json.loads(vault('files', data=files) or '{}') if files else {'checked': 0, 'reencrypted': 0}
    counts['documents'] = done['reencrypted']
    # rewrite the tables so no old clear-text row versions stay on disk
    # (only when something was re-encrypted: update.sh runs this on every update)
    if sum(counts.values()):
        tables = ('person_details', 'event_registrations', 'sepa_runs', 'registration_signatures', 'audit_log', 'activity_log')
        for table in tables:
            psql(f'vacuum full public.{table};')
        psql('checkpoint;')
    print('encrypted: ' + ', '.join(f'{v} {k}' for k, v in counts.items()) + f' (key {kid}); constraints validated')


def link(args):
    token = os.environ.get('AUTHENTIK_ADMIN_TOKEN')
    if not token:
        raise ConfigError('set AUTHENTIK_ADMIN_TOKEN (an Authentik admin API token)')
    cfg = load_config(Path(args.config))
    ak = Authentik(cfg['platform']['authentik']['url'], token)
    users = ak.call('GET', '/core/users/?' + urllib.parse.urlencode({'email': args.email}))['results']
    if len(users) != 1:
        raise ConfigError(f'{len(users)} Authentik users have the email {args.email}')
    user = users[0]
    if not psql(
        f'select 1 from public.persons p join public.organizations o on o.id = p.organization_id '
        f'where o.slug = {sql_text(args.org)} and p.external_ref = {sql_text(args.ref)}'
    ):
        raise ConfigError(f'no person with ref {args.ref!r} in {args.org!r}')
    res = psql(f"""
      begin;
      insert into public.accounts (id, email, name)
        values ({sql_text(user['uuid'])}::uuid, {sql_text(user['email'])}, {sql_text(user['name'])})
        on conflict (id) do update set email = excluded.email, name = excluded.name;
      update public.persons p set account_id = null from public.organizations o
        where o.id = p.organization_id and o.slug = {sql_text(args.org)} and p.account_id = {sql_text(user['uuid'])}::uuid;
      update public.persons p set account_id = {sql_text(user['uuid'])}::uuid from public.organizations o
        where o.id = p.organization_id and o.slug = {sql_text(args.org)} and p.external_ref = {sql_text(args.ref)}
        returning p.first_name || ' ' || p.last_name;
      commit;""")
    print(f'{user["email"]} is now {res} in {args.org}')


def read_env() -> dict:
    env = {}
    for line in (HERE / '.env').read_text().splitlines():
        if '=' in line and not line.startswith('#'):
            key, value = line.split('=', 1)
            env[key] = value.strip().strip("'")
    return env


def frontend_config(args):
    """The SPA's runtime config: public values only (the anon key is meant for browsers)."""
    cfg = yaml.safe_load(Path(args.config).read_text()) or {}
    platform = cfg.get('platform') or {}
    env = read_env()
    first = ((cfg.get('organizations') or [{}])[0].get('settings') or {}).get('branding') or {}
    out = {
        'title': platform.get('title', 'SMS'),
        'oidc': {'issuer': env['OIDC_ISSUER'], 'clientId': (platform.get('authentik') or {}).get('client_id', 'sms')},
        'supabase': {'url': env['PUBLIC_URL'], 'anonKey': env['ANON_KEY']},
        'branding': {'primary': first.get('primary'), 'primaryDark': first.get('primary_dark'), 'logo': first.get('logo')},
        'deployment': platform.get('deployment') or {},
    }
    authentik = platform.get('authentik') or {}
    if authentik.get('google_source'):  # sign-in with Google (#42), once authentik/enable-google.sh ran
        app = authentik.get('application') or authentik.get('client_id', 'sms')
        out['google'] = {'source': authentik['google_source'], 'application': app}
    print(json.dumps(out, indent=2, ensure_ascii=False))


def run_tests(_args):
    failed = 0
    for f in sorted(TESTS.glob('*.test.sql')):
        out = psql(f.read_text())
        lines = [line for line in out.splitlines() if re.match(r'^(not )?ok |^#|^1\.\.', line.strip())]
        print(f'{f.name}')
        for line in lines:
            print('  ' + line.strip())
        failed += sum(1 for line in lines if line.strip().startswith(('not ok', '# Looks like')))
    if failed:
        sys.exit(f'{failed} problem(s)')
    print('all tests passed')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='command', required=True)
    sub.add_parser('migrate').set_defaults(fn=migrate)
    prov = sub.add_parser('provision')
    prov.add_argument('--config', default=str(HERE / 'sms.config.yaml'))
    prov.add_argument('--check', action='store_true', help='validate only, change nothing')
    prov.set_defaults(fn=provision)
    sub.add_parser('status').set_defaults(fn=status)
    sub.add_parser('test').set_defaults(fn=run_tests)
    imp = sub.add_parser('import')
    imp.add_argument('file')
    imp.add_argument('--replace', action='store_true', help="delete the organization's data first")
    imp.set_defaults(fn=import_data)
    lk = sub.add_parser('link')
    lk.add_argument('org')
    lk.add_argument('ref')
    lk.add_argument('email')
    lk.add_argument('--config', default=str(HERE / 'sms.config.yaml'))
    lk.set_defaults(fn=link)
    fc = sub.add_parser('frontend-config')
    fc.add_argument('--config', default=str(HERE / 'sms.config.yaml'))
    fc.set_defaults(fn=frontend_config)
    sub.add_parser('seal').set_defaults(fn=seal)
    sub.add_parser('roles').set_defaults(fn=roles)
    args = p.parse_args()
    try:
        args.fn(args)
    except ConfigError as e:
        sys.exit(f'config error: {e}')


if __name__ == '__main__':
    main()
