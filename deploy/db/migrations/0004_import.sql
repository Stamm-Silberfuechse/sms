-- Importing an organization's data from the SMS import format (docs: deploy/IMPORT.md).
--
-- Every imported row keeps its "ref" from the file in external_ref (unique per organization), so
-- importing the same file again updates rows instead of duplicating them, and refs from the old
-- system (e.g. Firestore document ids) stay traceable. Rows created in the app have no ref.

alter table public.groups add column external_ref text;
alter table public.households add column external_ref text;
alter table public.persons add column external_ref text;
alter table public.events add column external_ref text;
alter table public.fundsachen add column external_ref text;
alter table public.mails add column external_ref text;
create unique index groups_ref on public.groups (organization_id, external_ref);
create unique index households_ref on public.households (organization_id, external_ref);
create unique index persons_ref on public.persons (organization_id, external_ref);
create unique index events_ref on public.events (organization_id, external_ref);
create unique index fundsachen_ref on public.fundsachen (organization_id, external_ref);
create unique index mails_ref on public.mails (organization_id, external_ref);

-- Imports one organization in one transaction. replace = true first deletes all of the
-- organization's data (persons, households, groups, events, mails, lost and found), keeping its
-- configuration. Returns counts per kind.
create function app.import_org(doc jsonb, replace boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  item jsonb;
  link jsonb;
  ref_id uuid;
  counts jsonb := '{}'::jsonb;
begin
  if doc ->> 'format' is distinct from 'sms-import/1' then
    raise exception 'unknown import format %, expected sms-import/1', doc ->> 'format';
  end if;
  select id into org from public.organizations where slug = doc ->> 'organization';
  if org is null then
    raise exception 'organization % does not exist (provision it first)', doc ->> 'organization';
  end if;

  if replace then
    delete from public.fundsachen where organization_id = org;
    delete from public.mails where organization_id = org;
    delete from public.events where organization_id = org;
    delete from public.households where organization_id = org;
    delete from public.persons where organization_id = org;
    -- children before parents (parent_id is "on delete restrict")
    loop
      delete from public.groups g where g.organization_id = org
        and not exists (select 1 from public.groups c where c.parent_id = g.id);
      exit when not found;
    end loop;
    update public.organizations set next_member_no = 1 where id = org;
  end if;

  -- groups: parents may come after their children in the file, so insert first, link after
  for item in select * from jsonb_array_elements(coalesce(doc -> 'groups', '[]')) loop
    insert into public.groups (organization_id, external_ref, kind, name, color, sort, calendar_id)
    values (org, item ->> 'ref', item ->> 'kind', item ->> 'name', item ->> 'color', coalesce((item ->> 'sort')::integer, 0),
            (select id from public.calendars where organization_id = org and key = item ->> 'calendar'))
    on conflict (organization_id, external_ref) do update set kind = excluded.kind, name = excluded.name,
      color = excluded.color, sort = excluded.sort, calendar_id = excluded.calendar_id;
  end loop;
  for item in select * from jsonb_array_elements(coalesce(doc -> 'groups', '[]')) loop
    update public.groups set parent_id = (select id from public.groups where organization_id = org and external_ref = item ->> 'parent')
    where organization_id = org and external_ref = item ->> 'ref';
    if item ->> 'parent' is not null and not exists (select 1 from public.groups where organization_id = org and external_ref = item ->> 'parent') then
      raise exception 'group %: unknown parent %', item ->> 'ref', item ->> 'parent';
    end if;
  end loop;
  counts := counts || jsonb_build_object('groups', jsonb_array_length(coalesce(doc -> 'groups', '[]')));

  for item in select * from jsonb_array_elements(coalesce(doc -> 'households', '[]')) loop
    insert into public.households (organization_id, external_ref, name, street, zip, city, country, phone, email)
    values (org, item ->> 'ref', item ->> 'name', coalesce(item ->> 'street', ''), coalesce(item ->> 'zip', ''),
            coalesce(item ->> 'city', ''), coalesce(item ->> 'country', 'DE'), coalesce(item ->> 'phone', ''), coalesce(item ->> 'email', ''))
    on conflict (organization_id, external_ref) do update set name = excluded.name, street = excluded.street, zip = excluded.zip,
      city = excluded.city, country = excluded.country, phone = excluded.phone, email = excluded.email;
  end loop;
  counts := counts || jsonb_build_object('households', jsonb_array_length(coalesce(doc -> 'households', '[]')));

  for item in select * from jsonb_array_elements(coalesce(doc -> 'persons', '[]')) loop
    -- update-or-insert by hand: "on conflict" would still fire the member-number trigger
    select id into ref_id from public.persons where organization_id = org and external_ref = item ->> 'ref';
    if ref_id is null then
      insert into public.persons (organization_id, external_ref, member_no, status, first_name, last_name)
      values (org, item ->> 'ref', (item ->> 'member_no')::integer, coalesce(item ->> 'status', 'active')::public.person_status,
              item ->> 'first_name', item ->> 'last_name')
      returning id into ref_id;
    end if;
    update public.persons set
      member_no = coalesce((item ->> 'member_no')::integer, member_no),
      status = coalesce(item ->> 'status', 'active')::public.person_status,
      first_name = item ->> 'first_name', last_name = item ->> 'last_name', nickname = item ->> 'nickname',
      birthday = (item ->> 'birthday')::date, birthplace = item ->> 'birthplace', nationality = item ->> 'nationality',
      email = item ->> 'email', phone = item ->> 'phone', mobile = item ->> 'mobile',
      member_since = (item ->> 'member_since')::date, member_until = (item ->> 'member_until')::date,
      custom = coalesce(item -> 'custom', '{}')
    where id = ref_id;

    insert into public.person_details (organization_id, person_id, section, data)
    select org, ref_id, s.section::public.field_section, item -> s.section
    from (values ('health'), ('bank')) s(section) where jsonb_typeof(item -> s.section) = 'object'
    on conflict (person_id, section) do update set data = excluded.data;

    delete from public.emergency_contacts where person_id = ref_id;
    insert into public.emergency_contacts (organization_id, person_id, name, relation, phone, email, sort)
    select org, ref_id, c ->> 'name', coalesce(c ->> 'relation', ''), coalesce(c ->> 'phone', ''), coalesce(c ->> 'email', ''), ord::integer
    from jsonb_array_elements(coalesce(item -> 'emergency_contacts', '[]')) with ordinality t(c, ord);

    delete from public.household_members where person_id = ref_id;
    for link in select * from jsonb_array_elements(coalesce(item -> 'households', '[]')) loop
      if not exists (select 1 from public.households where organization_id = org and external_ref = link ->> 'ref') then
        raise exception 'person %: unknown household %', item ->> 'ref', link ->> 'ref';
      end if;
      insert into public.household_members (organization_id, household_id, person_id, role)
      values (org, (select id from public.households where organization_id = org and external_ref = link ->> 'ref'),
              ref_id, (link ->> 'role')::public.household_role);
    end loop;

    delete from public.group_memberships where person_id = ref_id;
    for link in select * from jsonb_array_elements(coalesce(item -> 'groups', '[]')) loop
      if not exists (select 1 from public.groups where organization_id = org and external_ref = link ->> 'ref') then
        raise exception 'person %: unknown group %', item ->> 'ref', link ->> 'ref';
      end if;
      insert into public.group_memberships (organization_id, group_id, person_id, function, since)
      values (org, (select id from public.groups where organization_id = org and external_ref = link ->> 'ref'),
              ref_id, coalesce(link ->> 'function', 'member')::public.group_function, (link ->> 'since')::date);
    end loop;
  end loop;
  counts := counts || jsonb_build_object('persons', jsonb_array_length(coalesce(doc -> 'persons', '[]')));

  for item in select * from jsonb_array_elements(coalesce(doc -> 'events', '[]')) loop
    insert into public.events (organization_id, external_ref, calendar_id, title, description, location, starts_at, ends_at,
                               all_day, end_time_unspecified, show_in_calendar)
    values (org, item ->> 'ref', (select id from public.calendars where organization_id = org and key = item ->> 'calendar'),
            item ->> 'title', coalesce(item ->> 'description', ''), coalesce(item ->> 'location', ''),
            (item ->> 'starts_at')::timestamptz, (item ->> 'ends_at')::timestamptz, coalesce((item ->> 'all_day')::boolean, false),
            coalesce((item ->> 'end_time_unspecified')::boolean, false), coalesce((item ->> 'show_in_calendar')::boolean, true))
    on conflict (organization_id, external_ref) do update set calendar_id = excluded.calendar_id, title = excluded.title,
      description = excluded.description, location = excluded.location, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      all_day = excluded.all_day, end_time_unspecified = excluded.end_time_unspecified, show_in_calendar = excluded.show_in_calendar
    returning id into ref_id;
    delete from public.event_groups where event_id = ref_id;
    insert into public.event_groups (organization_id, event_id, group_id)
    select org, ref_id, g.id from jsonb_array_elements_text(coalesce(item -> 'groups', '[]')) r
    join public.groups g on g.organization_id = org and g.external_ref = r;
  end loop;
  counts := counts || jsonb_build_object('events', jsonb_array_length(coalesce(doc -> 'events', '[]')));

  for item in select * from jsonb_array_elements(coalesce(doc -> 'fundsachen', '[]')) loop
    insert into public.fundsachen (organization_id, external_ref, title, description, location, found_on, claimed, archived)
    values (org, item ->> 'ref', item ->> 'title', coalesce(item ->> 'description', ''), coalesce(item ->> 'location', ''),
            coalesce((item ->> 'found_on')::date, current_date), coalesce((item ->> 'claimed')::boolean, false),
            coalesce((item ->> 'archived')::boolean, false))
    on conflict (organization_id, external_ref) do update set title = excluded.title, description = excluded.description,
      location = excluded.location, found_on = excluded.found_on, claimed = excluded.claimed, archived = excluded.archived
    returning id into ref_id;
    delete from public.fundsache_events where fundsache_id = ref_id;
    insert into public.fundsache_events (organization_id, fundsache_id, event_id)
    select org, ref_id, e.id from jsonb_array_elements_text(coalesce(item -> 'events', '[]')) r
    join public.events e on e.organization_id = org and e.external_ref = r;
  end loop;
  counts := counts || jsonb_build_object('fundsachen', jsonb_array_length(coalesce(doc -> 'fundsachen', '[]')));

  for item in select * from jsonb_array_elements(coalesce(doc -> 'mails', '[]')) loop
    insert into public.mails (organization_id, external_ref, sender, subject, body_html, body_plain, status, include_guardians,
                              archived, sent_at)
    values (org, item ->> 'ref', item ->> 'sender', coalesce(item ->> 'subject', ''), coalesce(item ->> 'body_html', ''),
            coalesce(item ->> 'body_plain', ''), coalesce(item ->> 'status', 'draft')::public.mail_status,
            coalesce((item ->> 'include_guardians')::boolean, true), coalesce((item ->> 'archived')::boolean, false),
            (item ->> 'sent_at')::timestamptz)
    on conflict (organization_id, external_ref) do update set sender = excluded.sender, subject = excluded.subject,
      body_html = excluded.body_html, body_plain = excluded.body_plain, status = excluded.status,
      include_guardians = excluded.include_guardians, archived = excluded.archived, sent_at = excluded.sent_at
    returning id into ref_id;
    delete from public.mail_recipient_groups where mail_id = ref_id;
    insert into public.mail_recipient_groups (organization_id, mail_id, group_id)
    select org, ref_id, g.id from jsonb_array_elements_text(coalesce(item -> 'groups', '[]')) r
    join public.groups g on g.organization_id = org and g.external_ref = r;
  end loop;
  counts := counts || jsonb_build_object('mails', jsonb_array_length(coalesce(doc -> 'mails', '[]')));

  return counts;
end $$;

revoke execute on function app.import_org(jsonb, boolean) from anon, authenticated, public;
