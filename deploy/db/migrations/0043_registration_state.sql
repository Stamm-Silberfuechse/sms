-- Registration can be opened and closed by hand (issue #76). 'auto' = open until the deadline (or the start), 'open' = open after the
-- deadline too (until the event starts), 'closed' = closed. The deadline is for communication and automatic closing.

alter table public.events
  add column registration_state text not null default 'auto' check (registration_state in ('auto', 'open', 'closed'));

create or replace function app.registration_open(event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events
                 where id = event and registration and starts_at > now()
                   and case registration_state
                         when 'closed' then false
                         when 'open' then true
                         else coalesce(registration_deadline, starts_at) > now()
                       end) $$;

-- those who organize the registrations of the event (not only events.write) may switch the state
create function public.set_registration_state(event uuid, state text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.events where id = event;
  if org is null or not app.manages_registrations(org, event) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if state not in ('auto', 'open', 'closed') then
    raise exception 'unknown state %', state using errcode = '22023';
  end if;
  update public.events set registration_state = state where id = event;
end $$;
revoke execute on function public.set_registration_state(uuid, text) from anon, public;
grant execute on function public.set_registration_state(uuid, text) to authenticated;
