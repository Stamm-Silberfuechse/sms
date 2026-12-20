-- Payments of event fees (issue #157): besides "paid" the organizers record how (direct debit, transfer, cash), when and a note.
-- A payment is always the full fee; deviations go into the note.

alter table public.event_registrations
  add column payment_method text check (payment_method in ('sepa', 'transfer', 'cash')),
  add column paid_on date,
  add column payment_note text not null default '';

-- what is already marked paid: debited by an event debit = direct debit on its collection date, the rest stays "unknown" (no method, no date)
select set_config('app.skip_activity', 'on', true);
update public.event_registrations r
   set payment_method = 'sepa', paid_on = d.collection_date
  from public.event_debits d
 where r.paid and r.event_id = d.event_id and r.person_id = any (d.person_ids);
select set_config('app.skip_activity', '', true);

-- method and date belong to a paid registration only (unpaying, also by taking a direct debit back, clears them)
create function app.clear_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.paid then
    new.payment_method := null;
    new.paid_on := null;
  end if;
  return new;
end $$;
create trigger payment_clear before insert or update on public.event_registrations
  for each row execute function app.clear_payment();
