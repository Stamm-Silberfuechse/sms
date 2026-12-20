-- Kassenbuch, Aktionen und Fahrten (issue #308): sums per action/trip, the breakdown by category, and the inputs of the trip settlement
-- (number of participants, kilometres and the rate per kilometre). Sums count booked entries and their reversals (reversed originals cancel against
-- their reversals); drafts and bookings waiting for approval do not count yet. Each split counts for its own action.
alter table public.ledger_actions
  add column participants integer check (participants >= 0),
  add column km integer check (km >= 0),
  add column km_rate_cents integer not null default 30 check (km_rate_cents >= 0);

create function public.ledger_action_summary(org uuid)
returns table (action_id uuid, income_cents bigint, expense_cents bigint, bookings integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select a.id,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in'), 0)::bigint,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out'), 0)::bigint,
      count(distinct e.id)::integer
    from public.ledger_actions a
    left join public.ledger_splits s on s.action_id = a.id
    left join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed')
    where a.organization_id = org
    group by a.id;
end $$;

-- the same for one action, by category (null category: not assigned to one)
create function public.ledger_action_breakdown(org uuid, action uuid)
returns table (category_id uuid, income_cents bigint, expense_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.category_id,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in'), 0)::bigint,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out'), 0)::bigint
    from public.ledger_splits s join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed')
    where s.organization_id = org and s.action_id = action
    group by s.category_id;
end $$;

-- how many are registered for the action's event (a suggestion for the number of participants)
create function public.ledger_action_registrations(org uuid, action uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (select count(*)::integer from public.ledger_actions a join public.event_registrations r on r.event_id = a.event_id and r.status = 'registered'
          where a.id = action and a.organization_id = org);
end $$;

revoke execute on function public.ledger_action_summary(uuid), public.ledger_action_breakdown(uuid, uuid), public.ledger_action_registrations(uuid, uuid) from anon, public;
grant execute on function public.ledger_action_summary(uuid), public.ledger_action_breakdown(uuid, uuid), public.ledger_action_registrations(uuid, uuid) to authenticated;
