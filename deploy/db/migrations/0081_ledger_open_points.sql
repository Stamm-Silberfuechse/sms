-- Kassenbuch, Dashboard "Offene Punkte" (issue #307): what still needs attention, as counts. Later steps add their own keys
-- (unreconciled statements, open reimbursements, open fees); the app shows a card for every key that is present.
create function public.ledger_open_points(org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- booked entries (not transfers, not reversals) without any receipt
    'no_receipt', (select count(*) from public.ledger_entries e
                   where e.organization_id = org and e.status = 'booked' and e.kind = 'entry' and e.reverses_id is null
                     and not exists (select 1 from public.ledger_receipts r where r.entry_id = e.id)),
    'pending_approval', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'pending'),
    'drafts', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'draft'));
end $$;
revoke execute on function public.ledger_open_points(uuid) from anon, public;
grant execute on function public.ledger_open_points(uuid) to authenticated;
