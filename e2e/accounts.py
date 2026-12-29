#!/usr/bin/env python3
"""Throwaway Authentik accounts for the browser tests, and cleanup of everything the tests create.

    AUTHENTIK_ADMIN_TOKEN=... python3 e2e/accounts.py create OUT.json   accounts + env.json for the specs
    AUTHENTIK_ADMIN_TOKEN=... python3 e2e/accounts.py cleanup           delete accounts, test data and files

Accounts are recognizable by their email (sms-e2e-*@example.invalid). Accounts with a role get a second factor (static one-time
codes, created with `ak shell` in the Authentik container, since the admin API only adds devices to the caller), so they may read
health and bank data of others (#117); so does `parent`, who leads a group (Fahrtenmappe); `other`, `nobody` and `nomfa` have
none (`other` checks that the own household stays readable without one). While the platform is
restricted (development), they join "SMS Dev Testzugang" (app access without admin rights). Needs the placeholder
data (the parent is linked to the person with import ref person-h1-g1).
"""

import json
import os
import secrets
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import yaml

DEPLOY = Path(__file__).resolve().parent.parent / 'deploy'
ORG = 'silberfuechse'
ACCOUNTS = {
    'stafue': ('Stefan Stafü', ['SMS Silberfüchse: Stammesführung']),
    'admin': ('Anton Administration', ['SMS Silberfüchse: Administrator']),
    'fr': ('Frieda Führungsrunde', ['SMS Silberfüchse: Führungsrunde']),
    'kasse': ('Karl Kassenwart', ['SMS Silberfüchse: Kassenwart']),
    'pruefer': ('Paula Prüfer', ['SMS Silberfüchse: Kassenprüfer']),
    'helper': ('Hanna Helfer', ['SMS Silberfüchse: Helfer']),
    # the Administration's rights, but no second factor: health and bank data of others stay closed (#117)
    'nomfa': ('Norbert Ohnefaktor', ['SMS Silberfüchse: Administrator']),
    'parent': ('Erika Elternteil', []),
    'other': ('Olga Anderer', []),
    # signed in, but belongs to no member and has no role
    'nobody': ('Nina Niemand', []),
}


def env_file():
    out = {}
    for line in (DEPLOY / '.env').read_text().splitlines():
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            out[k] = v.strip().strip("'")
    return out


ENV = env_file()
# accounts without a second factor; each other one gets MFA_TOKENS static codes (a sign-in uses one up)
NO_MFA = {'other', 'nobody', 'nomfa'}
MFA_TOKENS = 400
AUTHENTIK_CONTAINER = os.environ.get('AUTHENTIK_CONTAINER', 'authentik-server-1')
AUTH = ENV['AUTHENTIK_URL']


def require_development():
    """The tests create and delete data: never against an installation with real users (beta, production)."""
    cfg = yaml.safe_load((DEPLOY / 'sms.config.yaml').read_text()) or {}
    stage = ((cfg.get('platform') or {}).get('deployment') or {}).get('stage', 'production')
    if stage != 'development':
        sys.exit(f'refusing to run the browser tests against a "{stage}" installation (only "development")')


require_development()


def ak(method, path, body=None):
    req = urllib.request.Request(
        f'{AUTH}/api/v3{path}',
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': f'Bearer {os.environ["AUTHENTIK_ADMIN_TOKEN"]}', 'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(req) as res:
        return json.load(res) if res.status != 204 else None


def psql(sql):
    res = subprocess.run(
        [
            'docker',
            'compose',
            '--project-directory',
            str(DEPLOY),
            'exec',
            '-T',
            'db',
            'psql',
            '-X',
            '-q',
            '-At',
            '-U',
            'supabase_admin',
            '-d',
            'postgres',
            '-v',
            'ON_ERROR_STOP=1',
        ],
        input=sql,
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout.strip()


def storage_delete(bucket, names):
    key = ENV['SERVICE_ROLE_KEY']
    for i in range(0, len(names), 100):
        req = urllib.request.Request(
            f'http://127.0.0.1:8132/object/{bucket}',
            method='DELETE',
            data=json.dumps({'prefixes': names[i : i + 100]}).encode(),
            headers={'Authorization': f'Bearer {key}', 'apikey': key, 'Content-Type': 'application/json'},
        )
        urllib.request.urlopen(req)


def add_static_codes(emails):
    """static one-time codes for each login; returns {email: [codes]}"""
    script = f"""
import json, secrets
from authentik.core.models import User
from authentik.stages.authenticator_static.models import StaticDevice, StaticToken
out = {{}}
for email in {json.dumps(sorted(emails))}:
    device = StaticDevice.objects.create(user=User.objects.get(username=email), name="e2e", confirmed=True)
    codes = [secrets.token_hex(6) for _ in range({MFA_TOKENS})]
    StaticToken.objects.bulk_create([StaticToken(device=device, token=c) for c in codes])
    out[email] = codes
print("CODES" + json.dumps(out))
"""
    res = subprocess.run(
        ['docker', 'exec', '-i', AUTHENTIK_CONTAINER, 'ak', 'shell'], input=script, capture_output=True, text=True, check=True
    )
    line = next(x for x in res.stdout.splitlines() if x.startswith('CODES'))
    return json.loads(line[len('CODES') :])


def create(out):
    cleanup()
    groups = {g['name']: g['pk'] for g in ak('GET', '/core/groups/?page_size=200&include_users=false')['results']}
    accounts = {}
    for key, (name, role_groups) in ACCOUNTS.items():
        email = f'sms-e2e-{key}@example.invalid'
        user = ak(
            'POST',
            '/core/users/',
            {
                'username': email,
                'name': name,
                'email': email,
                'type': 'internal',
                'is_active': True,
                'groups': [groups['SMS Dev Testzugang']] + [groups[g] for g in role_groups],
            },
        )
        password = secrets.token_urlsafe(18)
        ak('POST', f'/core/users/{user["pk"]}/set_password/', {'password': password})
        accounts[key] = {'email': email, 'password': password, 'name': name}
    codes = add_static_codes([a['email'] for k, a in accounts.items() if k not in NO_MFA])
    for a in accounts.values():
        if a['email'] in codes:
            a['mfa'] = codes[a['email']]
    subprocess.run(
        [sys.executable, str(DEPLOY / 'sms-admin.py'), 'link', ORG, 'person-h1-g1', accounts['parent']['email']],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    # a guardian of a child in another group: belongs to the organization but not to the test event's audience
    subprocess.run(
        [sys.executable, str(DEPLOY / 'sms-admin.py'), 'link', ORG, 'person-h11-g1', accounts['other']['email']],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    accounts['invited'] = {'email': 'sms-e2e-invited@example.invalid', 'password': secrets.token_urlsafe(18)}
    Path(out).write_text(json.dumps({'app': ENV['PUBLIC_URL'], 'auth': AUTH, 'accounts': accounts}, indent=1))
    os.chmod(out, 0o600)
    print(f'created {", ".join(ACCOUNTS)}')


def cleanup():
    # users
    for u in ak('GET', '/core/users/?' + urllib.parse.urlencode({'search': 'sms-e2e-', 'page_size': 100}))['results']:
        if u['email'].startswith('sms-e2e-') and u['email'].endswith('@example.invalid'):
            ak('DELETE', f'/core/users/{u["pk"]}/')
    # failed sign-ins of the test logins (Authentik locks a login for 15 minutes after five, blueprint login-reputation-gate.yaml)
    scores = ak('GET', '/policies/reputation/scores/?' + urllib.parse.urlencode({'search': 'sms-e2e-', 'page_size': 200}))
    for r in scores['results']:
        if r['identifier'].startswith('sms-e2e-') and r['identifier'].endswith('@example.invalid'):
            ak('DELETE', f'/policies/reputation/scores/{r["pk"]}/')
    for i in ak('GET', '/stages/invitation/invitations/?page_size=200')['results']:
        if (i.get('fixed_data') or {}).get('email', '').startswith('sms-e2e-'):
            ak('DELETE', f'/stages/invitation/invitations/{i["pk"]}/')
    # data the tests created, and their files
    e2e = "select id from public.accounts where email like 'sms-e2e-%@example.invalid'"
    files = psql(f"""
      select 'gallery|' || path from public.gallery_photos where created_by in ({e2e})
      union all select 'gallery|' || thumbnail_path from public.gallery_photos where created_by in ({e2e})
      union all select 'gallery|' || regexp_replace(path, '\\.jpg$', '-md.jpg')
        from public.gallery_photos where created_by in ({e2e})
      union all select 'avatars|' || x from public.persons p,
        lateral (values (p.photo_path), (regexp_replace(p.photo_path, '\\.jpg$', '-sm.jpg'))) v(x)
        where p.photo_path is not null and p.updated_by in ({e2e})
      union all select 'events|' || (a ->> 'path') from public.events e, jsonb_array_elements(e.attachments) a
        where e.title like 'E2E%'
      union all select 'mail-attachments|' || (a ->> 'path') from public.mails m, jsonb_array_elements(m.attachments) a
        where m.subject like 'E2E%'
      union all select 'ledger|' || r.storage_path from public.ledger_receipts r join public.ledger_entries e on e.id = r.entry_id
        where e.account_id in (select id from public.ledger_accounts where name like 'E2E%')
      union all select 'ledger|' || st.storage_path from public.ledger_statements st
        where st.account_id in (select id from public.ledger_accounts where name like 'E2E%')
      union all select 'ledger|' || r.storage_path from public.ledger_receipts r join public.ledger_claims c on c.id = r.claim_id
        where c.title like 'E2E%'
      union all select 'fundsachen|' || x from public.fundsachen f, jsonb_array_elements(f.media) m,
        lateral (values (m ->> 'path'), (m ->> 'thumbnail_path')) v(x) where f.title like 'E2E%'""")
    by_bucket = {}
    for line in filter(None, files.splitlines()):
        bucket, name = line.split('|', 1)
        by_bucket.setdefault(bucket, []).append(name)
    for bucket, names in by_bucket.items():
        storage_delete(bucket, names)
    psql(f"""
      -- the cleanup itself stays out of the activity log
      set app.skip_activity = 'on';
      delete from public.gallery_photos where created_by in ({e2e});
      delete from public.galleries g
        where created_by in ({e2e}) and not exists (select 1 from public.gallery_photos p where p.gallery_id = g.id);
      update public.persons set photo_path = null where photo_path is not null and updated_by in ({e2e});
      delete from public.events where title like 'E2E%';
      delete from public.groups g where g.name like 'E2E%'
        and not exists (select 1 from public.groups c where c.parent_id = g.id);
      delete from public.google_calendar_settings where client_email like 'sms-e2e-%';
      delete from public.calendars where name like 'E2E%';
      delete from public.event_series s where not exists (select 1 from public.events e where e.series_id = s.id);
      delete from public.mails where subject like 'E2E%';
      delete from public.fundsachen where title like 'E2E%';
      delete from public.login_invitations where email like 'sms-e2e-%';
      -- members out first, so the history still names the household (and is cleared below)
      delete from public.household_members m using public.households h
        where h.id = m.household_id and (h.name like 'E2E%' or h.name like 'Familie E2E%' or h.name like '% E2E%');
      delete from public.households where name like 'E2E%' or name like 'Familie E2E%' or name like '% E2E%';
      delete from public.mail_templates where name like 'E2E%';
      delete from public.person_awards where created_by in ({e2e});
      delete from public.event_attendance where created_by in ({e2e});
      delete from public.persons where last_name like 'E2E%' or first_name = 'E2E';
      update public.persons set nickname = null where nickname like 'E2E%';
      delete from public.field_definitions where label like 'E2E%';
      delete from public.group_kinds where name like 'E2E%';
      delete from public.chronik_mottos where motto like 'E2E%';
      delete from public.organization_colors where name like 'E2E%';
      delete from public.mail_settings where host like 'e2e-%';
      delete from public.sepa_runs where created_by in ({e2e});
      delete from public.fee_years where created_by in ({e2e});
      delete from public.fee_settings where creditor_name like 'E2E%';
      delete from public.member_lists where created_by in ({e2e}) or name like 'E2E%';
      update public.organizations set settings = settings - 'privacy'
        where settings -> 'privacy' ->> 'policy_url' like '%e2e.invalid%';
      delete from public.ledger_bank_imports where account_id in (select id from public.ledger_accounts where name like 'E2E%');
      alter table public.ledger_statements disable trigger guard;
      delete from public.ledger_statements where account_id in (select id from public.ledger_accounts where name like 'E2E%');
      alter table public.ledger_statements enable trigger guard;
      delete from public.ledger_claims where title like 'E2E%';
      -- claims on members that point at the test bookings
      update public.fee_entries set paid_entry_id = null where paid_entry_id in (select e.id from public.ledger_entries e
        where e.account_id in (select id from public.ledger_accounts where name like 'E2E%'));
      update public.event_registrations set paid_entry_id = null where paid_entry_id in (select e.id from public.ledger_entries e
        where e.account_id in (select id from public.ledger_accounts where name like 'E2E%'));
      -- booked entries can not be deleted (that is the point); the cleanup switches the guard off for its own transaction
      alter table public.ledger_entries disable trigger guard;
      alter table public.ledger_splits disable trigger guard;
      update public.ledger_entries set reverses_id = null
        where account_id in (select id from public.ledger_accounts where name like 'E2E%');
      delete from public.ledger_entries where account_id in (select id from public.ledger_accounts where name like 'E2E%');
      update app.ledger_counters c set last_no = coalesce((select max(receipt_no) from public.ledger_entries e
        where e.organization_id = c.organization_id and e.year = c.year), 0);
      alter table public.ledger_entries enable trigger guard;
      alter table public.ledger_splits enable trigger guard;
      alter table public.ledger_cash_counts disable trigger guard;
      delete from public.ledger_cash_counts where account_id in (select id from public.ledger_accounts where name like 'E2E%');
      alter table public.ledger_cash_counts enable trigger guard;
      delete from public.ledger_years where closed_by in ({e2e});
      delete from public.ledger_templates where name like 'E2E%';
      alter table public.ledger_budgets disable trigger guard;
      delete from public.ledger_budgets where category_id in (select id from public.ledger_categories where name like 'E2E%');
      alter table public.ledger_budgets enable trigger guard;
      delete from public.ledger_actions where name like 'E2E%';
      delete from public.ledger_categories where name like 'E2E%';
      delete from public.ledger_accounts where name like 'E2E%';
      update public.organizations set settings = settings - 'ledger'
        where settings -> 'ledger' ->> 'approval_limit_cents' = '123456';
      delete from public.activity_log where by in ({e2e}) or label like '%E2E%' or label like '%sms-e2e-%'
        or changes::text like '%E2E%' or changes::text like '%sms-e2e-%';
      update public.persons set account_id = null where account_id in ({e2e});
      delete from public.person_history where by in ({e2e});
      delete from public.audit_log where by in ({e2e});
      delete from public.login_log where account_id in ({e2e});
      delete from public.onboarding where account_id in ({e2e});
      delete from public.person_files where created_by in ({e2e});
      delete from public.file_tags where name like 'E2E%';
      delete from public.api_tokens where created_by in ({e2e}) or name like 'e2e %';
      delete from public.person_website where updated_by in ({e2e});
      delete from public.group_website where updated_by in ({e2e});
      -- entries about the test logins (e.g. a member linked to one), named by their id
      delete from public.activity_log l using public.accounts a
        where a.email like 'sms-e2e-%@example.invalid'
          and (l.changes::text like '%' || a.id || '%' or l.refs::text like '%' || a.id || '%');
      delete from public.accounts where email like 'sms-e2e-%@example.invalid';
      -- last: what this cleanup itself wrote into the history of placeholder members
      delete from public.person_history where details ->> 'email' like 'sms-e2e-%'
        or details ->> 'household' like '%E2E%' or details ->> 'group' like 'E2E%';
      delete from public.audit_log where by is null and changes::text like '%E2E%';""")
    print(f'cleaned up ({sum(len(v) for v in by_bucket.values())} file(s))')


if __name__ == '__main__':
    if sys.argv[1:2] == ['create'] and len(sys.argv) == 3:
        create(sys.argv[2])
    elif sys.argv[1:2] == ['cleanup']:
        cleanup()
    else:
        sys.exit(__doc__)
