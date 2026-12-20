-- Invitations: a member (or parent) gets a login through an Authentik invitation (flow
-- sms-invitation, created by sms-api). When the invited person signs in for the first time,
-- sync_my_account() links the new login to the member record by the invited email.

create table public.login_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  person_id uuid not null,
  email text not null,
  authentik_invitation uuid not null,
  link text not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  account_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (organization_id, person_id) references public.persons (organization_id, id) on delete cascade
);
create index login_invitations_email on public.login_invitations (lower(email)) where accepted_at is null;
create index login_invitations_person on public.login_invitations (person_id);

alter table public.login_invitations enable row level security;
create policy read on public.login_invitations for select to authenticated
  using (app.can(organization_id, 'persons.write'));
-- written only by sms-api (service_role)

-- keeps the login mirror current; links open invitations for this email (first sign-in)
create or replace function public.sync_my_account() returns public.accounts
language plpgsql volatile security definer set search_path = '' as $$
declare
  acc public.accounts;
  inv record;
begin
  insert into public.accounts (id, email, name, last_seen_at)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), coalesce(auth.jwt() ->> 'name', ''), now())
  on conflict (id) do update set email = excluded.email, name = excluded.name, last_seen_at = now()
  returning * into acc;

  for inv in
    select i.* from public.login_invitations i
    where i.accepted_at is null and i.expires_at > now() and lower(i.email) = lower(acc.email) and acc.email <> ''
    order by i.created_at
  loop
    -- a login is one person per organization; an already linked person keeps its login
    if not exists (select 1 from public.persons where organization_id = inv.organization_id and account_id = acc.id)
       and exists (select 1 from public.persons where id = inv.person_id and account_id is null) then
      update public.persons set account_id = acc.id where id = inv.person_id;
    end if;
    update public.login_invitations set accepted_at = now(), account_id = acc.id where id = inv.id;
  end loop;
  return acc;
end $$;

revoke execute on function public.sync_my_account() from anon, public;
grant execute on function public.sync_my_account() to authenticated;

-- the column guard also trusts statements inside the database's own (security definer, superuser
-- owned) functions, such as the invitation linking above; users can only reach those through them
create or replace function app.guard_person_admin_columns() returns trigger language plpgsql as $$
begin
  -- no token at all = a direct backend connection (provisioning, imports)
  if coalesce(auth.role(), '') in ('', 'service_role')
     or (select rolsuper from pg_roles where rolname = current_user)
     or app.can(old.organization_id, 'persons.write') then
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
