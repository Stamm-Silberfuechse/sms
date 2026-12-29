# SMS import format (`sms-import/1`)

One JSON file per organization. It's what the placeholder generator writes and what an import from
another system (e.g. the old Firestore data) should produce. Load it with

```
python3 sms-admin.py import FILE            # add or update
python3 sms-admin.py import FILE --replace  # delete the organization's data first, then import
```

The organization must exist (`provision`); its configuration (roles, fields, calendars, group kinds)
is not part of the file. The whole import runs in one transaction: if anything fails, nothing changes.

**Refs.** Every group, household, person, event, lost item and mail has a `ref`, unique within its
kind. It's stored as `external_ref`, so importing the same file again **updates** those rows instead
of duplicating them, and links between rows use refs. For data from another system, use its ids
(e.g. Firestore document ids) as refs, then rows stay traceable to their origin. Lists inside a
person (households, groups, emergency contacts) are replaced on every import.

```jsonc
{
  "format": "sms-import/1",
  "organization": "silberfuechse",          // slug from sms.config.yaml

  "groups": [
    { "ref": "root", "name": "Stamm Silberfüchse", "parent": null },
    { "ref": "meute-1", "name": "Meute Biber", "kind": "meute",   // kind: a group_kinds key
      "parent": "root", "color": null, "sort": 0, "calendar": null }   // calendar: a calendars key; assigns the group to it (a calendar can have many groups)
  ],

  "households": [
    { "ref": "h1", "name": "Familie Müller", "street": "Lindenweg 3", "zip": "64283",
      "city": "Darmstadt", "country": "DE", "phone": "", "email": "mueller@example.org" }
  ],

  "persons": [
    { "ref": "p1",
      "status": "active",          // applicant | active | paused | former | none (no member, e.g. a parent)
      "member_no": 17,             // optional; omitted = next free number (members only). Only the import sets numbers: in the app
                                   // they are given when a person becomes a member and fixed afterwards (#132, #134); counting goes on above the highest one
      "first_name": "Kim", "last_name": "Müller", "nickname": null,
      "birthday": "2014-05-01", "birthplace": "Darmstadt", "nationality": "deutsch",
      "email": null, "phone": null, "mobile": null,
      "member_since": "2022-09-01", "member_until": null,
      "photo_consent": true,       // photos may be shown on the website and in public galleries (default false)
      "photo_consent_social": true, // ... on social media (default: the same as photo_consent)
      "photo_consent_print": true,  // ... in print (default: the same as photo_consent)
      "custom": { },                                           // fields of section "general"
      "health": { "allergies": "Nüsse", "swimmer": true },      // fields of section "health"
      "bank":   { "iban": "DE…", "account_holder": "Eva Müller" },   // health and bank: encrypted on import (docs/privacy.md)
      "households": [ { "ref": "h1", "role": "child" } ],      // guardian | child | adult
      "groups": [ { "ref": "meute-1", "function": "member", "since": "2022-09-01" } ],  // member | leader
      "emergency_contacts": [ { "name": "Eva Müller", "relation": "Mutter", "phone": "…", "email": "…" } ]
    }
  ],

  "events": [
    { "ref": "e1", "title": "Pfingstlager", "description": "", "location": "Zeltplatz",
      "starts_at": "2027-05-14T00:00:00+02:00", "ends_at": "2027-05-17T00:00:00+02:00",
      "all_day": true, "end_time_unspecified": false, "show_in_calendar": true,
      "calendar": "fahrten", "groups": ["meute-1"] }
  ],

  "fundsachen": [
    { "ref": "f1", "title": "Halstuch", "description": "", "location": "Zeltplatz",
      "found_on": "2027-05-17", "claimed": false, "archived": false, "events": ["e1"] }
  ],

  "mails": [
    { "ref": "m1", "sender": "sms",            // a settings.mail_senders key
      "subject": "Elternbrief", "body_html": "<p>…</p>", "body_plain": "…",
      "status": "sent", "sent_at": "2027-04-01T18:00:00+02:00",   // draft | pending | approved | rejected | sent | failed
      "include_guardians": true, "archived": false, "groups": ["meute-1"] }
  ]
}
```

- Field values for keys the organization hasn't configured are stored, but not shown in the app;
  `import` warns about them.
- Guardians act for the `child` members of their households. A child in two households (separated
  parents) is listed in both; every guardian of either household acts for it.
- Logins are not part of the file. To connect an Authentik login to a person:
  `AUTHENTIK_ADMIN_TOKEN=… python3 sms-admin.py link ORG REF EMAIL`.

## Placeholder data

`admin/faker_factory/sms_seed.py` generates a plausible organization with Faker: families with one or
two guardians and one to three children, a few children of separated parents, group leaders, a group
tree from the configured group kinds, values for all configured fields, events (past and coming),
lost items and newsletters. It reads the organization's configuration, so it works for any
organization. Same seed, same people.

```
docker run --rm -v "$PWD/..:/repo" -w /repo python:3.12-slim sh -c \
  "pip install -q faker pyyaml && python -m admin.faker_factory.sms_seed --config deploy/sms.config.yaml -o deploy/seed.json"
python3 sms-admin.py import seed.json --replace
```

All names, addresses, phone numbers and IBANs are invented; email addresses use `example.org`.
