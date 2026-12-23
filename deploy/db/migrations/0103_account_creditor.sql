-- Migration 0103: SEPA creditor data per account of the Kassenbuch (#53).
-- Until now one set per organization (fee_settings, the tab "SEPA-Einstellungen"); now each bank account that money is collected onto
-- carries its own creditor name, IBAN, BIC and Gläubiger-ID (Kassenbuch → Konten). A direct debit file names the account it collects onto,
-- and booking it into the Kassenbuch uses that account.

alter table public.ledger_accounts
  add column creditor_name text not null default '' check (length(creditor_name) <= 70),
  add column creditor_iban text not null default '' check (creditor_iban ~ '^([A-Z]{2}[0-9]{2}[A-Z0-9]{11,30})?$'),
  add column creditor_bic text not null default '' check (creditor_bic ~ '^([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?)?$'),
  add column creditor_id text not null default '' check (creditor_id ~ '^([A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9+]{1,28})?$'),
  -- all four or none; only bank accounts collect
  add constraint ledger_accounts_creditor_complete check (
    (creditor_name = '' and creditor_iban = '' and creditor_bic = '' and creditor_id = '')
    or (kind = 'bank' and length(btrim(creditor_name)) > 0 and creditor_iban <> '' and creditor_bic <> '' and creditor_id <> ''));

alter table public.sepa_runs add column account_id uuid;
alter table public.sepa_runs
  add foreign key (organization_id, account_id) references public.ledger_accounts (organization_id, id) on delete set null (account_id);

-- the organization's creditor data move to its first active bank account (one is created when there is none yet)
do $$
declare
  s record;
  acc uuid;
begin
  for s in select * from public.fee_settings where creditor_id <> '' loop
    select id into acc from public.ledger_accounts
      where organization_id = s.organization_id and kind = 'bank' and active order by sort, created_at limit 1;
    if acc is null then
      insert into public.ledger_accounts (organization_id, name, kind) values (s.organization_id, 'Bankkonto', 'bank') returning id into acc;
    end if;
    update public.ledger_accounts
      set creditor_name = left(s.creditor_name, 70), creditor_iban = upper(s.creditor_iban), creditor_bic = upper(s.creditor_bic),
          creditor_id = upper(s.creditor_id)
      where id = acc;
  end loop;
end $$;
comment on table public.fee_settings is 'unused since migration 0103 (#53): the creditor data are on ledger_accounts; kept for one release';

-- the accounts that can collect, for everyone who creates direct debits (fees.read; the accounts themselves need ledger.read)
create function public.sepa_creditors(org uuid)
returns table (id uuid, name text, creditor_name text, creditor_iban text, creditor_bic text, creditor_id text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.name, a.creditor_name, a.creditor_iban, a.creditor_bic, a.creditor_id
  from public.ledger_accounts a
  where a.organization_id = org and a.active and a.creditor_id <> '' and app.can(org, 'fees.read')
  order by a.sort, a.name
$$;
revoke all on function public.sepa_creditors(uuid) from public, anon;
grant execute on function public.sepa_creditors(uuid) to authenticated;
