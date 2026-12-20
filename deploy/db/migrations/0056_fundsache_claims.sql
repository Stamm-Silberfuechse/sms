-- Fundsachen: Besitzer*innen melden sich (issue #164). Wer eine Meldung sieht: die meldende Person selbst und wer Fundsachen pflegt
-- (fundsachen.write: Stammesführung, Führungsrunde, Administration). Alle anderen sehen nur, dass sich jemand gemeldet hat
-- (fundsachen.owner_reported), nicht wer.

alter table public.fundsachen add column owner_reported boolean not null default false;

create table public.fundsache_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  fundsache_id uuid not null,
  account_id uuid not null default auth.uid(),
  name text not null default '',           -- name of the reporting person, filled by the database
  created_at timestamptz not null default now(),
  unique (fundsache_id, account_id),
  foreign key (organization_id, fundsache_id) references public.fundsachen (organization_id, id) on delete cascade
);
alter table public.fundsache_claims enable row level security;

create policy read on public.fundsache_claims for select to authenticated
  using (account_id = auth.uid() or app.can(organization_id, 'fundsachen.write'));
create policy report on public.fundsache_claims for insert to authenticated
  with check (account_id = auth.uid() and app.is_member(organization_id));
create policy withdraw on public.fundsache_claims for delete to authenticated
  using (account_id = auth.uid() or app.can(organization_id, 'fundsachen.write'));

-- the reporting person is always the signed-in one, with the name from the member data
create function app.claim_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.account_id := auth.uid();
  new.name := coalesce((select p.first_name || ' ' || p.last_name from public.persons p
                         where p.account_id = auth.uid() and p.organization_id = new.organization_id limit 1), '');
  return new;
end $$;
create trigger fill before insert on public.fundsache_claims for each row execute function app.claim_fill();

-- everybody sees whether somebody has reported; the flag is kept here because readers may not see the reports themselves
create function app.claim_flag() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item uuid := coalesce(new.fundsache_id, old.fundsache_id);
  skip text := current_setting('app.skip_activity', true);
begin
  perform set_config('app.skip_activity', 'on', true);
  update public.fundsachen set owner_reported = exists (select 1 from public.fundsache_claims where fundsache_id = item) where id = item;
  perform set_config('app.skip_activity', coalesce(skip, ''), true);
  return null;
end $$;
create trigger flag after insert or delete on public.fundsache_claims for each row execute function app.claim_flag();
create trigger zz_activity after insert or delete on public.fundsache_claims for each row execute function app.log_activity();
