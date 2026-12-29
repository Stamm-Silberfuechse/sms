-- Member numbers are fixed (#132): the database gives the next number of the organization when a member is created, and only then.
-- Nobody changes or removes one afterwards, not even the administration; a person created without membership (status 'none')
-- never gets one, also not when they join later. Only a direct backend connection (no token: `sms-admin.py import`) brings
-- numbers along, so the old system's numbers carry over; the counter then continues above the highest one.

alter table public.persons add constraint persons_member_no_positive check (member_no > 0);
alter table public.organizations add constraint organizations_next_member_no_positive check (next_member_no > 0);

-- no number on joining later any more
drop trigger assign_member_no_on_join on public.persons;

create or replace function app.assign_member_no() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.member_no is not null then
    if coalesce(auth.role(), '') <> '' then
      raise exception 'Die Mitgliedsnummer vergibt das SMS selbst' using errcode = '42501';
    end if;
    update public.organizations set next_member_no = greatest(next_member_no, new.member_no + 1)
    where id = new.organization_id;
  elsif new.status <> 'none' then
    update public.organizations set next_member_no = next_member_no + 1
    where id = new.organization_id returning next_member_no - 1 into new.member_no;
  end if;
  return new;
end $$;

create function app.guard_member_no() returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> '' then
    raise exception 'Die Mitgliedsnummer lässt sich nicht ändern' using errcode = '42501';
  end if;
  if new.member_no is not null then
    update public.organizations set next_member_no = greatest(next_member_no, new.member_no + 1)
    where id = new.organization_id;
  end if;
  return new;
end $$;
create trigger guard_member_no before update of member_no on public.persons
  for each row when (new.member_no is distinct from old.member_no) execute function app.guard_member_no();
