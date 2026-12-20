-- Change history: who changed which field of a member, household, event, gallery or photo, when, from what
-- to what. Recorded by triggers, so it covers the app, imports, provisioning and sms-api alike. Shown
-- through public.audit_entries(), which checks the viewer's access (including the health and bank sections).
-- Not the same as person_history (milestones like "joined group X"). Deleting a subject deletes its log.

create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations on delete cascade,
  subject_type text not null check (subject_type in ('person', 'household', 'event', 'photo', 'gallery')),
  subject_id uuid not null,
  source text not null,        -- table name; a person's change can come from several tables
  row_id text,
  section text not null default 'general',  -- general | health | bank: decides who may read the entry
  action text not null check (action in ('insert', 'update', 'delete')),
  -- {"<field>": {"old": ..., "new": ...}}; jsonb columns (custom, data) get one entry per inner key
  changes jsonb not null,
  at timestamptz not null default now(),
  by uuid default auth.uid()   -- null = system (import, provisioning)
);
create index audit_log_subject on public.audit_log (subject_type, subject_id, at desc);
create index audit_log_org_at on public.audit_log (organization_id, at desc);
alter table public.audit_log enable row level security;
-- no policies on purpose: read through audit_entries(), written by the trigger only

-- trigger arguments: subject type, column holding the subject id, section ('@section' = the row's own)
create function app.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  key text;
  inner_key text;
  -- bookkeeping and derived columns are not changes anyone made
  skip text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'faces_status', 'reviewed_at',
                       'reviewed_by', 'faces_checked_at', 'faces_checked_by', 'id', 'organization_id'];
begin
  for key in select jsonb_object_keys(coalesce(new_row, '{}'::jsonb) || coalesce(old_row, '{}'::jsonb)) loop
    continue when key = any (skip);
    if key in ('custom', 'data') and jsonb_typeof(coalesce(new_row -> key, old_row -> key)) = 'object' then
      for inner_key in select jsonb_object_keys(coalesce(new_row -> key, '{}'::jsonb) || coalesce(old_row -> key, '{}'::jsonb)) loop
        if (old_row -> key -> inner_key) is distinct from (new_row -> key -> inner_key) then
          diff := diff || jsonb_build_object(key || '.' || inner_key,
            jsonb_build_object('old', old_row -> key -> inner_key, 'new', new_row -> key -> inner_key));
        end if;
      end loop;
    elsif (old_row -> key) is distinct from (new_row -> key) then
      diff := diff || jsonb_build_object(key, jsonb_build_object('old', old_row -> key, 'new', new_row -> key));
    end if;
  end loop;
  if diff = '{}'::jsonb then
    return null;
  end if;
  -- a row removed because its subject was deleted (cascade) leaves nothing behind; the subject's own
  -- delete trigger already forgot its log, which ran before this one
  if tg_op = 'DELETE' and tg_argv[1] <> 'id' and not exists (
       select 1 from (
         select id from public.persons where tg_argv[0] = 'person'
         union all select id from public.events where tg_argv[0] = 'event'
         union all select id from public.gallery_photos where tg_argv[0] = 'photo'
         union all select id from public.galleries where tg_argv[0] = 'gallery'
         union all select id from public.households where tg_argv[0] = 'household'
       ) s where s.id = (r ->> tg_argv[1])::uuid) then
    return null;
  end if;
  insert into public.audit_log (organization_id, subject_type, subject_id, source, row_id, section, action, changes)
  values ((r ->> 'organization_id')::uuid, tg_argv[0], (r ->> tg_argv[1])::uuid, tg_table_name,
          coalesce(r ->> 'id', (r ->> 'person_id') || '/' || (r ->> 'section')),
          case when tg_argv[2] = '@section' then r ->> 'section' else tg_argv[2] end,
          lower(tg_op), diff);
  return null;
end $$;

-- deleting the subject deletes its log (nothing about a deleted person stays); fires after "audit"
-- (triggers of one kind run in name order)
create function app.audit_forget() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.audit_log where subject_type = tg_argv[0] and subject_id = old.id;
  return null;
end $$;

revoke execute on function app.audit(), app.audit_forget() from anon, authenticated, public;

do $$
declare
  t record;
begin
  for t in select * from (values
    ('persons', 'person', 'id', 'general'),
    ('person_details', 'person', 'person_id', '@section'),
    ('emergency_contacts', 'person', 'person_id', 'health'),
    ('household_members', 'person', 'person_id', 'general'),
    ('group_memberships', 'person', 'person_id', 'general'),
    ('households', 'household', 'id', 'general'),
    ('events', 'event', 'id', 'general'),
    ('event_groups', 'event', 'event_id', 'general'),
    ('galleries', 'gallery', 'id', 'general'),
    ('gallery_photos', 'photo', 'id', 'general'),
    ('photo_faces', 'photo', 'photo_id', 'general')
  ) as x (tbl, subject, col, sec) loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit(%L, %L, %L)',
                   t.tbl, t.subject, t.col, t.sec);
  end loop;
  for t in select * from (values
    ('persons', 'person'), ('households', 'household'), ('events', 'event'),
    ('galleries', 'gallery'), ('gallery_photos', 'photo')
  ) as x (tbl, subject) loop
    execute format('create trigger zz_audit_forget after delete on public.%I for each row execute function app.audit_forget(%L)',
                   t.tbl, t.subject);
  end loop;
end $$;

create function public.audit_entries(subject_type text, subject_id uuid, lim integer default 200)
returns table (id bigint, at timestamptz, by uuid, by_name text, source text, section text, action text, changes jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
  subjects uuid[] := array[subject_id];
  sections text[] := array['general'];
begin
  lim := least(greatest(coalesce(lim, 200), 1), 1000);
  case subject_type
    when 'person' then
      select p.organization_id into org from public.persons p where p.id = subject_id;
      if org is null or not app.can_read_person(org, subject_id) then
        return;
      end if;
      if app.can_section(org, subject_id, 'health') then sections := sections || 'health'::text; end if;
      if app.can_section(org, subject_id, 'bank') then sections := sections || 'bank'::text; end if;
      -- the person's households belong to their history too
      subjects := subjects || array(select m.household_id from public.household_members m where m.person_id = subject_id);
    when 'event' then
      select e.organization_id into org from public.events e where e.id = subject_id;
      if org is null or not (app.can(org, 'events.write') or app.manages_registrations(org, subject_id)) then
        return;
      end if;
    when 'photo' then
      select p.organization_id into org from public.gallery_photos p where p.id = subject_id;
      if org is null or not (app.can(org, 'galleries.write') or app.can(org, 'faces.read')) then
        return;
      end if;
    when 'gallery' then
      select g.organization_id into org from public.galleries g where g.id = subject_id;
      if org is null or not (app.can(org, 'galleries.write') or app.can(org, 'faces.read')) then
        return;
      end if;
    else
      return;
  end case;

  return query
    select l.id, l.at, l.by, coalesce(nullif(a.name, ''), nullif(a.email, ''), 'System'), l.source, l.section, l.action, l.changes
    from public.audit_log l
    left join public.accounts a on a.id = l.by
    where l.organization_id = org and l.subject_id = any (subjects)
      and (l.subject_type = audit_entries.subject_type or (audit_entries.subject_type = 'person' and l.subject_type = 'household'))
      and l.section = any (sections)
    order by l.at desc, l.id desc
    limit lim;
end $$;
revoke execute on function public.audit_entries(text, uuid, integer) from anon, public;
grant execute on function public.audit_entries(text, uuid, integer) to authenticated;
