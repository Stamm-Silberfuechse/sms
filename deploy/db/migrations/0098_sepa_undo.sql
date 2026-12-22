-- Lastschrift zurücknehmen nur in engen Grenzen (#14, § 147 AO: Buchungsbelege bleiben aufbewahrt).
--   * Schon im Kassenbuch verbucht: gar nicht (erst die Buchung stornieren).
--   * Höchstens 7 Tage alt und noch nicht verbucht: wie bisher löschen (die Bank hat die Datei nicht angenommen).
--   * Älter: nicht mehr löschen, sondern als storniert vermerken (wer, wann, warum). Die Beiträge sind wieder offen, die Datei bleibt.
-- Die Entscheidung trifft public.sepa_run_undo(); sms-api ruft sie als der Nutzer auf.

alter table public.sepa_runs
  add column cancelled_at timestamptz,
  add column cancelled_by uuid,
  add column cancel_note text not null default '' check (length(cancel_note) <= 500),
  -- a cancelled run cannot be booked any more (app.ledger_book_sepa_run would fail on this)
  add constraint sepa_runs_cancelled_not_booked check (cancelled_at is null or ledger_entry_id is null);

create function public.sepa_run_undo(run uuid, note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.sepa_runs;
  how text;
begin
  select * into r from public.sepa_runs where id = run for update;
  if not found or not app.can(r.organization_id, 'fees.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if r.cancelled_at is not null then
    raise exception 'Diese Lastschrift ist schon storniert.' using errcode = '22023';
  end if;
  if r.ledger_entry_id is not null then
    raise exception 'Diese Lastschrift ist im Kassenbuch verbucht. Storniere zuerst die Buchung.' using errcode = '22023';
  end if;
  how := case when r.created_at > now() - interval '7 days' then 'deleted' else 'cancelled' end;
  if how = 'cancelled' and length(trim(coalesce(note, ''))) = 0 then
    raise exception 'Die Lastschrift ist älter als 7 Tage und wird nur noch storniert: Gib einen Grund an.' using errcode = '22023';
  end if;

  -- the fees and registrations are open again either way
  update public.fee_entries set sepa_run_id = null, collected_at = null where sepa_run_id = run;
  update public.event_registrations set paid = false
    where organization_id = r.organization_id and status = 'registered'
      and event_id = (select d.event_id from public.event_debits d where d.sepa_run_id = run)
      and person_id = any (coalesce((select d.person_ids from public.event_debits d where d.sepa_run_id = run), '{}'));

  if how = 'deleted' then
    delete from public.sepa_runs where id = run;
  else
    delete from public.event_debits where sepa_run_id = run;
    update public.sepa_runs set cancelled_at = now(), cancelled_by = auth.uid(), cancel_note = left(trim(note), 500) where id = run;
  end if;
  return jsonb_build_object('how', how, 'year', r.year, 'count', r.count, 'total', r.total);
end $$;
revoke execute on function public.sepa_run_undo(uuid, text) from anon, public;
grant execute on function public.sepa_run_undo(uuid, text) to authenticated;
