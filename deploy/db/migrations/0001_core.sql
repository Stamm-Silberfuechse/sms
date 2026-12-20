-- SMS core data model: organizations, logins, persons, households, groups, roles.
--
-- Multi-organization: every row belongs to exactly one organization (organization_id). Relations
-- between rows use composite foreign keys (organization_id, id), so a row can never point into
-- another organization.
--
-- Identity: Authentik is the only login. auth.uid() is the Authentik user UUID. Roles are Authentik
-- groups carrying the attribute {"sms": {"org": "<slug>", "role": "<key>"}}; the "supabase" scope
-- mapping turns them into the token claim
--     "sms": {"admin": <bool>, "roles": {"<org slug>": ["<role key>", ...]}}
-- so the database reads roles straight from the token. What a role may do (its permissions) is
-- defined here, in public.roles, from the platform config (see sms.config.example.yaml).
--
-- Logins vs. persons: a login (account) is a human who signs in; a person is a member record.
-- A login is linked to its own person per organization (persons.account_id) and acts for the
-- children of every household where that person is a guardian.

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------------
-- 'none': a person who is no member, e.g. a parent who is only there as guardian (no member number)
create type public.person_status as enum ('applicant', 'active', 'paused', 'former', 'none');
create type public.household_role as enum ('guardian', 'child', 'adult');
create type public.group_function as enum ('member', 'leader');
create type public.field_section as enum ('general', 'health', 'bank');
create type public.field_type as enum ('text', 'textarea', 'number', 'date', 'boolean', 'select', 'email', 'tel');

-- Permissions are fixed by the code; roles (configurable) bundle them.
create function app.permission_keys() returns text[] language sql immutable as $$
  select array[
    'all',              -- everything below, in this organization
    'org.admin',        -- organization settings, roles, calendars, custom fields
    'persons.read',     -- see all member records (general section)
    'persons.write',    -- create/edit member records, households, member numbers, status
    'persons.health',   -- see/edit health data and emergency contacts of all members
    'finance',          -- bank data, fees
    'groups.write',     -- create/edit groups and all group memberships
    'events.write',     -- create/edit events
    'mails.write',      -- write newsletters
    'mails.approve',    -- approve newsletters for sending
    'fundsachen.write'  -- manage lost and found
  ]::text[] $$;

-- ---------------------------------------------------------------------------------------------
-- Audit helper: created_by/updated_by are Authentik user UUIDs
-- ---------------------------------------------------------------------------------------------
create function app.touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Organizations and their configuration
-- ---------------------------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  name text not null,
  short_name text not null,
  -- branding, mail senders, locale, ...: free-form, validated by the config loader
  settings jsonb not null default '{}'::jsonb,
  next_member_no integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by uuid
);

create table public.roles (
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null,
  color text not null default 'grey',
  permissions text[] not null default '{}' check (permissions <@ app.permission_keys()),
  sort integer not null default 0,
  -- the Authentik group that grants this role (pk), maintained by the provisioning tool
  authentik_group uuid,
  primary key (organization_id, key)
);

create table public.group_kinds (
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null,
  color text not null default 'grey',
  sort integer not null default 0,
  primary key (organization_id, key)
);

create table public.field_definitions (
  organization_id uuid not null references public.organizations on delete cascade,
  section public.field_section not null,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  label text not null,
  type public.field_type not null default 'text',
  options jsonb not null default '[]'::jsonb,  -- for type 'select': ["a", "b"]
  required boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0,
  primary key (organization_id, section, key)
);

create table public.calendars (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null,
  description text not null default '',
  google_calendar_id text,
  sort integer not null default 0,
  unique (organization_id, key),
  unique (organization_id, id)
);

-- ---------------------------------------------------------------------------------------------
-- Logins (mirror of Authentik users, upserted by public.sync_my_account() on every sign-in)
-- ---------------------------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key,  -- Authentik user UUID = auth.uid()
  email text not null default '',
  name text not null default '',
  last_seen_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- Persons, households
-- ---------------------------------------------------------------------------------------------
create table public.persons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  member_no integer,
  status public.person_status not null default 'active',
  first_name text not null,
  last_name text not null,
  nickname text,                      -- Fahrtenname
  birthday date,
  birthplace text,
  nationality text,
  email text,
  phone text,
  mobile text,
  photo_path text,                    -- storage object in bucket "avatars"
  member_since date,
  member_until date,
  account_id uuid references public.accounts on delete set null,  -- the person's own login
  custom jsonb not null default '{}'::jsonb,  -- configurable fields of section 'general'
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  unique (organization_id, member_no),
  unique (organization_id, account_id)
);
create index persons_account on public.persons (account_id);

-- sensitive configurable fields ('health', 'bank'), separate so each section gets its own policy
create table public.person_details (
  organization_id uuid not null,
  person_id uuid not null,
  section public.field_section not null check (section <> 'general'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  updated_by uuid,
  primary key (person_id, section),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);

create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  person_id uuid not null,
  name text not null,
  relation text not null default '',
  phone text not null default '',
  email text not null default '',
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index emergency_contacts_person on public.emergency_contacts (person_id);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null,                 -- e.g. "Familie Müller"
  street text not null default '',
  zip text not null default '',
  city text not null default '',
  country text not null default 'DE',
  phone text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id)
);

-- A person can be in several households (e.g. separated parents); a household can have any
-- number of guardians. Guardians act for the household's children.
create table public.household_members (
  organization_id uuid not null,
  household_id uuid not null,
  person_id uuid not null,
  role public.household_role not null,
  primary key (household_id, person_id),
  foreign key (organization_id, household_id) references public.households (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index household_members_person on public.household_members (person_id);

-- ---------------------------------------------------------------------------------------------
-- Groups (tree: Stamm > Meute/Sippe/...), memberships with function member/leader
-- ---------------------------------------------------------------------------------------------
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  parent_id uuid,
  kind text,
  name text not null,
  color text,
  sort integer not null default 0,
  calendar_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz,
  updated_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.groups (organization_id, id) on delete restrict,
  foreign key (organization_id, kind) references public.group_kinds (organization_id, key) on update cascade,
  foreign key (organization_id, calendar_id) references public.calendars (organization_id, id) on delete set null (calendar_id)
);
create index groups_parent on public.groups (parent_id);

create table public.group_memberships (
  organization_id uuid not null,
  group_id uuid not null,
  person_id uuid not null,
  function public.group_function not null default 'member',
  since date,
  primary key (group_id, person_id),
  foreign key (organization_id, group_id) references public.groups (organization_id, id) on delete cascade,
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index group_memberships_person on public.group_memberships (person_id);

-- ---------------------------------------------------------------------------------------------
-- Authorization helpers (security definer: they read tables that have RLS themselves)
-- ---------------------------------------------------------------------------------------------
create function app.is_platform_admin() returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'sms' ->> 'admin')::boolean, false) $$;

-- role keys of the current login in an organization, straight from the token
create function app.my_roles(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array(
    select jsonb_array_elements_text(auth.jwt() -> 'sms' -> 'roles' -> o.slug)
    from public.organizations o where o.id = org), '{}') $$;

create function app.can(org uuid, permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin() or exists (
    select 1 from public.roles r
    where r.organization_id = org and r.key = any (app.my_roles(org))
      and (permission = any (r.permissions) or 'all' = any (r.permissions))) $$;

-- persons the current login is, in any organization
create function app.my_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.persons where account_id = auth.uid() $$;

-- persons the current login may act for: itself plus the children of households it guards
create function app.actable_person_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select app.my_person_ids()
  union
  select c.person_id from public.household_members g
  join public.household_members c on c.household_id = g.household_id and c.role = 'child'
  where g.role = 'guardian' and g.person_id in (select app.my_person_ids()) $$;

create function app.can_act_for(person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select person in (select app.actable_person_ids()) $$;

-- groups led by the current login, including their subgroups
create function app.led_group_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive led as (
    select group_id as id from public.group_memberships
    where function = 'leader' and person_id in (select app.my_person_ids())
    union
    select g.id from public.groups g join led on g.parent_id = led.id)
  select id from led $$;

create function app.leads_person(person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_memberships
                 where person_id = person and group_id in (select app.led_group_ids())) $$;

-- households the current login belongs to (as guardian, child or adult)
create function app.my_household_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members where person_id in (select app.my_person_ids()) $$;

-- households the current login guards
create function app.guarded_household_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members
  where role = 'guardian' and person_id in (select app.my_person_ids()) $$;

-- households with a member the current login may act for or leads
create function app.visible_household_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select household_id from public.household_members
  where person_id in (select app.actable_person_ids()) or app.leads_person(person_id) $$;

-- belongs to the organization in any way: a role, an own person or a child there
create function app.is_member(org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin()
      or cardinality(app.my_roles(org)) > 0
      or exists (select 1 from public.persons
                 where organization_id = org and id in (select app.actable_person_ids())) $$;

create function app.can_read_person(org uuid, person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can(org, 'persons.read') or app.can_act_for(person) or app.leads_person(person) $$;

create function app.can_section(org uuid, person uuid, sec public.field_section) returns boolean
language sql stable security definer set search_path = '' as $$
  select case sec
    when 'general' then app.can_read_person(org, person)
    when 'health' then app.can(org, 'persons.health') or app.can_act_for(person) or app.leads_person(person)
    when 'bank' then app.can(org, 'finance') or app.can_act_for(person)
  end $$;

grant execute on all functions in schema app to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
create trigger touch before update on public.organizations for each row execute function app.touch();
create trigger touch before update on public.persons for each row execute function app.touch();
create trigger touch before update on public.person_details for each row execute function app.touch();
create trigger touch before update on public.emergency_contacts for each row execute function app.touch();
create trigger touch before update on public.households for each row execute function app.touch();
create trigger touch before update on public.groups for each row execute function app.touch();

-- member numbers count up per organization; persons who are no members get none
create function app.assign_member_no() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'none' then
    return new;
  elsif new.member_no is null then
    update public.organizations set next_member_no = next_member_no + 1
    where id = new.organization_id returning next_member_no - 1 into new.member_no;
  else
    update public.organizations set next_member_no = greatest(next_member_no, new.member_no + 1)
    where id = new.organization_id;
  end if;
  return new;
end $$;
create trigger assign_member_no before insert on public.persons for each row execute function app.assign_member_no();
-- a non-member (e.g. a parent) who joins gets a number then
create trigger assign_member_no_on_join before update of status on public.persons
  for each row when (new.member_no is null and new.status <> 'none') execute function app.assign_member_no();

-- guardians and members may edit their own data, but not the administrative columns
create function app.guard_person_admin_columns() returns trigger language plpgsql as $$
begin
  -- no token at all = a direct backend connection (provisioning, imports)
  if coalesce(auth.role(), '') in ('', 'service_role') or app.can(old.organization_id, 'persons.write') then
    return new;
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.member_no is distinct from old.member_no
     or new.status is distinct from old.status
     or new.member_since is distinct from old.member_since
     or new.member_until is distinct from old.member_until
     or new.account_id is distinct from old.account_id then
    raise exception 'Nur die Mitgliederverwaltung darf Mitgliedsnummer, Status, Zeitraum und Login ändern'
      using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_admin_columns before update on public.persons for each row execute function app.guard_person_admin_columns();

-- group leaders may manage plain memberships of their groups, not appoint leaders
create function app.guard_leader_function() returns trigger language plpgsql as $$
begin
  -- no token at all = a direct backend connection (provisioning, imports)
  if coalesce(auth.role(), '') in ('', 'service_role') or app.can(coalesce(new.organization_id, old.organization_id), 'groups.write') then
    return coalesce(new, old);
  end if;
  if (tg_op <> 'INSERT' and old.function = 'leader') or (tg_op <> 'DELETE' and new.function = 'leader') then
    raise exception 'Gruppenleitungen ernennt nur, wer Gruppen verwalten darf' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard_leader before insert or update or delete on public.group_memberships
  for each row execute function app.guard_leader_function();

-- ---------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.roles enable row level security;
alter table public.group_kinds enable row level security;
alter table public.field_definitions enable row level security;
alter table public.calendars enable row level security;
alter table public.accounts enable row level security;
alter table public.persons enable row level security;
alter table public.person_details enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.groups enable row level security;
alter table public.group_memberships enable row level security;

create policy read on public.organizations for select to authenticated using (app.is_member(id));
create policy write on public.organizations for update to authenticated using (app.can(id, 'org.admin'));

-- configuration tables: readable by members, written by organization admins
create policy read on public.roles for select to authenticated using (app.is_member(organization_id));
create policy write on public.roles for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create policy read on public.group_kinds for select to authenticated using (app.is_member(organization_id));
create policy write on public.group_kinds for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create policy read on public.field_definitions for select to authenticated using (app.is_member(organization_id));
create policy write on public.field_definitions for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));
create policy read on public.calendars for select to authenticated using (app.is_member(organization_id));
create policy write on public.calendars for all to authenticated
  using (app.can(organization_id, 'org.admin')) with check (app.can(organization_id, 'org.admin'));

-- logins: yourself, and the logins of persons you may see
create policy read on public.accounts for select to authenticated using (
  id = auth.uid() or app.is_platform_admin() or exists (
    select 1 from public.persons p where p.account_id = accounts.id
      and app.can_read_person(p.organization_id, p.id)));

create policy read on public.persons for select to authenticated using (app.can_read_person(organization_id, id));
create policy add on public.persons for insert to authenticated with check (app.can(organization_id, 'persons.write'));
create policy edit on public.persons for update to authenticated
  using (app.can(organization_id, 'persons.write') or app.can_act_for(id))
  with check (app.can(organization_id, 'persons.write') or app.can_act_for(id));
create policy remove on public.persons for delete to authenticated using (app.can(organization_id, 'persons.write'));

create policy read on public.person_details for select to authenticated
  using (app.can_section(organization_id, person_id, section));
create policy write on public.person_details for all to authenticated
  using (app.can_section(organization_id, person_id, section) and (app.can_act_for(person_id)
         or app.can(organization_id, case section when 'bank' then 'finance' else 'persons.health' end)))
  with check (app.can_section(organization_id, person_id, section) and (app.can_act_for(person_id)
         or app.can(organization_id, case section when 'bank' then 'finance' else 'persons.health' end)));

-- emergency contacts follow the health section (leaders on a trip must see them)
create policy read on public.emergency_contacts for select to authenticated
  using (app.can_section(organization_id, person_id, 'health'));
create policy write on public.emergency_contacts for all to authenticated
  using (app.can_act_for(person_id) or app.can(organization_id, 'persons.health') or app.can(organization_id, 'persons.write'))
  with check (app.can_act_for(person_id) or app.can(organization_id, 'persons.health') or app.can(organization_id, 'persons.write'));

create policy read on public.households for select to authenticated using (
  app.can(organization_id, 'persons.read') or id in (select app.visible_household_ids()));
create policy edit on public.households for update to authenticated
  using (app.can(organization_id, 'persons.write') or id in (select app.guarded_household_ids()));
create policy manage on public.households for all to authenticated
  using (app.can(organization_id, 'persons.write')) with check (app.can(organization_id, 'persons.write'));

create policy read on public.household_members for select to authenticated using (
  app.can(organization_id, 'persons.read') or app.can_act_for(person_id) or app.leads_person(person_id)
  or household_id in (select app.my_household_ids()));
create policy manage on public.household_members for all to authenticated
  using (app.can(organization_id, 'persons.write')) with check (app.can(organization_id, 'persons.write'));

create policy read on public.groups for select to authenticated using (app.is_member(organization_id));
create policy write on public.groups for all to authenticated
  using (app.can(organization_id, 'groups.write')) with check (app.can(organization_id, 'groups.write'));

create policy read on public.group_memberships for select to authenticated using (
  app.can(organization_id, 'persons.read') or app.can_act_for(person_id) or group_id in (select app.led_group_ids()));
create policy write on public.group_memberships for all to authenticated
  using (app.can(organization_id, 'groups.write') or group_id in (select app.led_group_ids()))
  with check (app.can(organization_id, 'groups.write') or group_id in (select app.led_group_ids()));

-- ---------------------------------------------------------------------------------------------
-- RPCs for the app
-- ---------------------------------------------------------------------------------------------

-- called by the SPA after every sign-in: keeps the login mirror current
create function public.sync_my_account() returns public.accounts language sql volatile security definer set search_path = '' as $$
  insert into public.accounts (id, email, name, last_seen_at)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), coalesce(auth.jwt() ->> 'name', ''), now())
  on conflict (id) do update set email = excluded.email, name = excluded.name, last_seen_at = now()
  returning * $$;

-- everything the SPA needs after sign-in: organizations with my roles and permissions, the
-- persons I am, and the persons I act for
create function public.me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account_id', auth.uid(),
    'platform_admin', app.is_platform_admin(),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'slug', o.slug, 'name', o.name, 'short_name', o.short_name, 'settings', o.settings,
        'roles', to_jsonb(app.my_roles(o.id)),
        'permissions', to_jsonb(array(
          select distinct unnest(case when 'all' = any (r.permissions) then app.permission_keys() else r.permissions end)
          from public.roles r where r.organization_id = o.id
            and (r.key = any (app.my_roles(o.id)) or app.is_platform_admin()) order by 1)))
        order by o.name)
      from public.organizations o where app.is_member(o.id)), '[]'::jsonb),
    'persons', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'organization_id', p.organization_id, 'first_name', p.first_name, 'last_name', p.last_name,
        'nickname', p.nickname, 'photo_path', p.photo_path, 'self', coalesce(p.account_id = auth.uid(), false))
        order by coalesce(p.account_id = auth.uid(), false) desc, p.birthday)
      from public.persons p where p.id in (select app.actable_person_ids())), '[]'::jsonb)) $$;

revoke execute on function public.sync_my_account() from anon, public;
revoke execute on function public.me() from anon, public;
grant execute on function public.sync_my_account(), public.me() to authenticated;
