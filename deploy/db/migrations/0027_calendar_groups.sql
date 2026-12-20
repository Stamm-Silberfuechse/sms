-- Calendars are assigned to groups (many to many), instead of a group owning one calendar.
-- A calendar is visible to everybody ('all') or only to the members, families and leaders of its
-- groups ('groups'); editors (events.write) and administrators always see every calendar.

create table public.calendar_groups (
  organization_id uuid not null,
  calendar_id uuid not null,
  group_id uuid not null,
  primary key (calendar_id, group_id),
  foreign key (organization_id, calendar_id) references public.calendars (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade
);
create index calendar_groups_group on public.calendar_groups (group_id);

insert into public.calendar_groups (organization_id, calendar_id, group_id)
select organization_id, calendar_id, id from public.groups where calendar_id is not null;
alter table public.groups drop column calendar_id;

alter table public.calendars add column visibility text not null default 'all' check (visibility in ('all', 'groups'));

-- the groups of this calendar (and their subgroups) see it; so do the families of their members and their leaders
create function app.can_see_calendar(cal uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select cal is null or exists (
    select 1 from public.calendars c
    where c.id = cal and (
      c.visibility = 'all'
      or app.can(c.organization_id, 'events.write') or app.can(c.organization_id, 'org.admin')
      or exists (
        select 1 from public.calendar_groups cg
        where cg.calendar_id = c.id and (
          cg.group_id in (select app.led_group_ids())
          or exists (select 1 from public.group_memberships m
                     where m.group_id in (select app.group_subtree(cg.group_id)) and app.can_act_for(m.person_id)))))) $$;
grant execute on function app.can_see_calendar(uuid) to authenticated, service_role;

alter table public.calendar_groups enable row level security;
create policy read on public.calendar_groups for select to authenticated using (app.is_member(organization_id));
create policy write on public.calendar_groups for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));

-- events of a calendar the login can't see stay hidden, with everything that hangs on them
drop policy read on public.events;
create policy read on public.events for select to authenticated
  using (app.is_member(organization_id) and app.can_see_calendar(calendar_id));

drop policy read on public.galleries;
create policy read on public.galleries for select to authenticated
  using (app.is_member(organization_id)
         and (event_id is null or exists (select 1 from public.events e where e.id = event_id)));
drop policy read on public.gallery_photos;
create policy read on public.gallery_photos for select to authenticated
  using (app.is_member(organization_id) and exists (select 1 from public.galleries g where g.id = gallery_id));

-- configuration: calendars carry their visibility; "calendar" on a group of the initial tree assigns it
create or replace function app.create_groups(org uuid, parent uuid, items jsonb) returns void language plpgsql as $$
declare
  item jsonb;
  pos integer := 0;
  new_id uuid;
begin
  for item in select * from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    insert into public.groups (organization_id, parent_id, kind, name, color, sort)
    values (org, parent, item ->> 'kind', item ->> 'name', item ->> 'color', pos)
    returning id into new_id;
    insert into public.calendar_groups (organization_id, calendar_id, group_id)
    select org, c.id, new_id from public.calendars c where c.organization_id = org and c.key = item ->> 'calendar'
    on conflict do nothing;
    perform app.create_groups(org, new_id, item -> 'children');
    pos := pos + 1;
  end loop;
end $$;

-- (restated from 0016 with the calendars' visibility)
create or replace function app.apply_config(cfg jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  sec public.field_section;
begin
  insert into public.organizations (slug, name, short_name, settings, next_member_no)
  values (cfg ->> 'slug', cfg ->> 'name', coalesce(cfg ->> 'short_name', cfg ->> 'name'),
          coalesce(cfg -> 'settings', '{}'), coalesce((cfg ->> 'member_number_start')::integer, 1))
  on conflict (slug) do update set name = excluded.name, short_name = excluded.short_name, settings = excluded.settings,
    next_member_no = greatest(public.organizations.next_member_no, excluded.next_member_no)
  returning id into org;

  -- roles
  insert into public.roles (organization_id, key, name, color, permissions, sort)
  select org, r ->> 'key', r ->> 'name', coalesce(r ->> 'color', 'grey'),
         array(select jsonb_array_elements_text(coalesce(r -> 'permissions', '[]'))), ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'roles', '[]')) with ordinality as t(r, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color,
    permissions = excluded.permissions, sort = excluded.sort;
  delete from public.roles where organization_id = org
    and key not in (select r ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'roles', '[]')) r);

  -- group kinds
  insert into public.group_kinds (organization_id, key, name, color, sort)
  select org, k ->> 'key', k ->> 'name', coalesce(k ->> 'color', 'grey'), ord::integer
  from jsonb_array_elements(coalesce(cfg -> 'group_kinds', '[]')) with ordinality as t(k, ord)
  on conflict (organization_id, key) do update set name = excluded.name, color = excluded.color, sort = excluded.sort;
  delete from public.group_kinds where organization_id = org
    and key not in (select k ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'group_kinds', '[]')) k);

  -- configurable fields per section
  foreach sec in array enum_range(null::public.field_section) loop
    insert into public.field_definitions (organization_id, section, key, label, type, options, required, active, sort)
    select org, sec, f ->> 'key', f ->> 'label', coalesce(f ->> 'type', 'text')::public.field_type,
           coalesce(f -> 'options', '[]'), coalesce((f ->> 'required')::boolean, false), true, ord::integer
    from jsonb_array_elements(coalesce(cfg -> 'fields' -> sec::text, '[]')) with ordinality as t(f, ord)
    on conflict (organization_id, section, key) do update set label = excluded.label, type = excluded.type,
      options = excluded.options, required = excluded.required, active = true, sort = excluded.sort;
    update public.field_definitions set active = false where organization_id = org and section = sec
      and key not in (select f ->> 'key' from jsonb_array_elements(coalesce(cfg -> 'fields' -> sec::text, '[]')) f);
  end loop;

  -- calendars
  insert into public.calendars (organization_id, key, name, description, google_calendar_id, sort, visibility)
  select org, c ->> 'key', c ->> 'name', coalesce(c ->> 'description', ''), c ->> 'google_calendar_id', ord::integer,
         coalesce(c ->> 'visibility', 'all')
  from jsonb_array_elements(coalesce(cfg -> 'calendars', '[]')) with ordinality as t(c, ord)
  on conflict (organization_id, key) do update set name = excluded.name, description = excluded.description,
    google_calendar_id = excluded.google_calendar_id, sort = excluded.sort,
    visibility = excluded.visibility;

  -- awards (Halstücher), when the configuration has them
  if cfg ? 'awards' then
    perform app.apply_awards(org, cfg -> 'awards');
  end if;

  -- initial group tree
  if not exists (select 1 from public.groups where organization_id = org) then
    perform app.create_groups(org, null, cfg -> 'groups');
  end if;

  return org;
end $$;

-- import: groups no longer have a calendar column (see IMPORT.md)
create or replace function app.import_org(doc jsonb, replace boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    insert into public.groups (organization_id, external_ref, kind, name, color, sort)
    values (org, item ->> 'ref', item ->> 'kind', item ->> 'name', item ->> 'color', coalesce((item ->> 'sort')::integer, 0))
    on conflict (organization_id, external_ref) do update set kind = excluded.kind, name = excluded.name,
      color = excluded.color, sort = excluded.sort;
    -- "calendar" on a group is still accepted: the group is assigned to that calendar
    if item ->> 'calendar' is not null then
      insert into public.calendar_groups (organization_id, calendar_id, group_id)
      select org, c.id, g.id from public.calendars c, public.groups g
      where c.organization_id = org and c.key = item ->> 'calendar' and g.organization_id = org and g.external_ref = item ->> 'ref'
      on conflict do nothing;
    end if;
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
end $function$;
