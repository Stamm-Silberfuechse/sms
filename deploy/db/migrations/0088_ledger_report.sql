-- Kassenbuch, Kassenbericht (issue #315): everything the annual report shows, as one JSON document per year (ledger.read). The app draws it (preview, Excel/CSV),
-- sms-api builds the PDF and the archive from the same document. All sums are whole cents; reversed originals and their reversals cancel out.
--   income / expense: bookings of kind "entry" (transfers between accounts do not change the total and are left out)

-- the balance of an account at the end of a day (0 before it was opened)
create function app.ledger_balance_at(account uuid, d date) returns bigint language sql stable security definer set search_path = '' as $$
  select case when a.opening_date > d then 0 else a.opening_cents + coalesce((
    select sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end) from public.ledger_entries e
    where e.account_id = a.id and e.status in ('booked', 'reversed') and e.entry_date >= a.opening_date and e.entry_date <= d), 0)::bigint end
  from public.ledger_accounts a where a.id = account $$;
revoke execute on function app.ledger_balance_at(uuid, date) from anon, authenticated, public;

create function public.ledger_report(org uuid, y integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_day date := make_date(y, 1, 1);
  last_day date := make_date(y, 12, 31);
  prev_last date := make_date(y - 1, 12, 31);
  res jsonb;
begin
  if not app.can(org, 'ledger.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  res := jsonb_build_object('year', y, 'organization', (select name from public.organizations where id = org), 'generated_at', now(),
    'closed', app.ledger_year_closed(org, y));

  -- a) b) totals and accounts
  res := res || jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'kind', a.kind,
        'start_cents', app.ledger_balance_at(a.id, prev_last),
        'opened_cents', case when a.opening_date between first_day and last_day then a.opening_cents else 0 end,
        'income_cents', coalesce((select sum(e.amount_cents) from public.ledger_entries e where e.account_id = a.id and e.status in ('booked', 'reversed') and e.kind = 'entry'
                                  and e.direction = 'in' and e.entry_date between first_day and last_day and e.entry_date >= a.opening_date), 0),
        'expense_cents', coalesce((select sum(e.amount_cents) from public.ledger_entries e where e.account_id = a.id and e.status in ('booked', 'reversed') and e.kind = 'entry'
                                   and e.direction = 'out' and e.entry_date between first_day and last_day and e.entry_date >= a.opening_date), 0),
        'transfer_cents', coalesce((select sum(case e.direction when 'in' then e.amount_cents else -e.amount_cents end) from public.ledger_entries e
                                    where e.account_id = a.id and e.status in ('booked', 'reversed') and e.kind = 'transfer' and e.entry_date between first_day and last_day and e.entry_date >= a.opening_date), 0),
        'end_cents', app.ledger_balance_at(a.id, last_day)) order by a.name)
      from public.ledger_accounts a where a.organization_id = org and (a.active or a.opening_date <= last_day)), '[]'));
  res := res || jsonb_build_object('summary', jsonb_build_object(
    'start_cents', (select coalesce(sum((x ->> 'start_cents')::bigint), 0) from jsonb_array_elements(res -> 'accounts') x),
    'opened_cents', (select coalesce(sum((x ->> 'opened_cents')::bigint), 0) from jsonb_array_elements(res -> 'accounts') x),
    'income_cents', (select coalesce(sum((x ->> 'income_cents')::bigint), 0) from jsonb_array_elements(res -> 'accounts') x),
    'expense_cents', (select coalesce(sum((x ->> 'expense_cents')::bigint), 0) from jsonb_array_elements(res -> 'accounts') x),
    'end_cents', (select coalesce(sum((x ->> 'end_cents')::bigint), 0) from jsonb_array_elements(res -> 'accounts') x),
    -- h) the previous year
    'prev_income_cents', coalesce((select sum(e.amount_cents) from public.ledger_entries e where e.organization_id = org and e.status in ('booked', 'reversed') and e.kind = 'entry' and e.direction = 'in'
                                   and extract(year from e.entry_date) = y - 1), 0),
    'prev_expense_cents', coalesce((select sum(e.amount_cents) from public.ledger_entries e where e.organization_id = org and e.status in ('booked', 'reversed') and e.kind = 'entry' and e.direction = 'out'
                                    and extract(year from e.entry_date) = y - 1), 0),
    'prev_end_cents', (select coalesce(sum(app.ledger_balance_at(a.id, prev_last)), 0) from public.ledger_accounts a where a.organization_id = org)));

  -- c) the development over the year: total balance at the end of every month
  res := res || jsonb_build_object('months', (select jsonb_agg(jsonb_build_object('month', m, 'balance_cents',
      (select coalesce(sum(app.ledger_balance_at(a.id, (make_date(y, m, 1) + interval '1 month - 1 day')::date)), 0) from public.ledger_accounts a where a.organization_id = org)) order by m)
    from generate_series(1, 12) m));

  -- d) actions and trips (everything booked for them in the year, or running in it)
  res := res || jsonb_build_object('actions', coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.starts_on nulls last, t.name) from (
    select a.id, a.name, a.starts_on, a.ends_on, a.budget_cents, a.participants, a.km, a.km_rate_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in'), 0)::bigint as income_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out'), 0)::bigint as expense_cents
    from public.ledger_actions a
      left join public.ledger_splits s on s.action_id = a.id
      left join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed') and e.entry_date between first_day and last_day
    where a.organization_id = org
    group by a.id
    having count(e.id) > 0 or (a.starts_on is not null and a.starts_on <= last_day and coalesce(a.ends_on, a.starts_on) >= first_day)) t), '[]'));

  -- e) categories
  res := res || jsonb_build_object('categories', coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.name) from (
    select c.id, c.name,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in' and extract(year from e.entry_date) = y), 0)::bigint as income_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out' and extract(year from e.entry_date) = y), 0)::bigint as expense_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in' and extract(year from e.entry_date) = y - 1), 0)::bigint as prev_income_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out' and extract(year from e.entry_date) = y - 1), 0)::bigint as prev_expense_cents
    from public.ledger_categories c
      left join public.ledger_splits s on s.category_id = c.id
      left join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed') and e.kind = 'entry' and extract(year from e.entry_date) in (y, y - 1)
    where c.organization_id = org group by c.id
    having count(e.id) > 0) t), '[]'));

  -- f) groups / Stufen (null: not assigned to one)
  res := res || jsonb_build_object('groups', coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.name nulls last) from (
    select g.id, g.name,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in' and extract(year from e.entry_date) = y), 0)::bigint as income_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out' and extract(year from e.entry_date) = y), 0)::bigint as expense_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'in' and extract(year from e.entry_date) = y - 1), 0)::bigint as prev_income_cents,
      coalesce(sum(s.amount_cents) filter (where e.direction = 'out' and extract(year from e.entry_date) = y - 1), 0)::bigint as prev_expense_cents
    from public.ledger_splits s
      join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed') and e.kind = 'entry' and extract(year from e.entry_date) in (y, y - 1)
      left join public.groups g on g.id = s.group_id
    where s.organization_id = org
    group by g.id, g.name) t), '[]'));

  -- g) budget against actuals
  res := res || jsonb_build_object('budget', coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.category, t.direction, t.grp nulls first) from (
    select b.id, c.name as category, b.direction, g.name as grp, b.planned_cents,
      coalesce((select sum(s.amount_cents) from public.ledger_splits s join public.ledger_entries e on e.id = s.entry_id and e.status in ('booked', 'reversed') and e.kind = 'entry'
                where s.category_id = b.category_id and e.direction = b.direction and extract(year from e.entry_date) = y and (b.group_id is null or s.group_id = b.group_id)), 0)::bigint as actual_cents
    from public.ledger_budgets b join public.ledger_categories c on c.id = b.category_id left join public.groups g on g.id = b.group_id
    where b.organization_id = org and b.year = y) t), '[]'));

  -- i) cash counts and open points
  res := res || jsonb_build_object(
    'cash_counts', coalesce((select jsonb_agg(jsonb_build_object('date', k.counted_on, 'account', a.name, 'target_cents', k.target_cents, 'actual_cents', k.actual_cents,
        'difference_cents', k.difference_cents, 'signed_by', k.signed_by_name, 'note', k.note) order by k.counted_on)
      from public.ledger_cash_counts k join public.ledger_accounts a on a.id = k.account_id where k.organization_id = org and extract(year from k.counted_on) = y), '[]'),
    'open', jsonb_build_object(
      'drafts', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'draft' and extract(year from e.entry_date) = y),
      'pending', (select count(*) from public.ledger_entries e where e.organization_id = org and e.status = 'pending' and extract(year from e.entry_date) = y),
      'no_receipt', (select count(*) from public.ledger_entries e where e.organization_id = org and e.year = y and e.status = 'booked' and e.kind = 'entry' and e.reverses_id is null
                     and not exists (select 1 from public.ledger_receipts r where r.entry_id = e.id)),
      'statements_unreviewed', (select count(*) from public.ledger_statements s where s.organization_id = org and s.reviewed_at is null and extract(year from s.period_to) = y)));

  -- j) the list of all bookings of the year with their receipts
  res := res || jsonb_build_object('entries', coalesce((select jsonb_agg(row_to_json(t)::jsonb order by t.receipt_no nulls last, t.entry_date) from (
    select e.id, e.year, e.receipt_no, e.entry_date, e.status, e.kind, e.direction, e.amount_cents, e.text, a.name as account,
      (select string_agg(distinct nullif(concat_ws(' · ', c.name, ac.name, g.name), ''), '; ') from public.ledger_splits s
         left join public.ledger_categories c on c.id = s.category_id left join public.ledger_actions ac on ac.id = s.action_id left join public.groups g on g.id = s.group_id
         where s.entry_id = e.id) as assignment,
      coalesce((select jsonb_agg(r.name order by r.created_at) from public.ledger_receipts r where r.entry_id = e.id), '[]') as receipts
    from public.ledger_entries e join public.ledger_accounts a on a.id = e.account_id
    where e.organization_id = org and extract(year from e.entry_date) = y and e.status in ('booked', 'reversed')) t), '[]'));
  return res;
end $$;
revoke execute on function public.ledger_report(uuid, integer) from anon, public;
grant execute on function public.ledger_report(uuid, integer) to authenticated;
