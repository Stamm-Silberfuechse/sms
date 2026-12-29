-- Member numbers also on joining later (#134, correcting #132): a person created without membership (status 'none') gets the next
-- number as soon as they become a member. A number is given once and then fixed, also when the person leaves the membership again.
-- One trigger for every update does both, so the number given here is never mistaken for a change by the guard.

drop trigger guard_member_no on public.persons;

create or replace function app.guard_member_no() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.member_no is distinct from old.member_no then
    -- only a direct backend connection (no token: `sms-admin.py import`) brings numbers along
    if coalesce(auth.role(), '') <> '' then
      raise exception 'Die Mitgliedsnummer lässt sich nicht ändern' using errcode = '42501';
    end if;
    if new.member_no is not null then
      update public.organizations set next_member_no = greatest(next_member_no, new.member_no + 1)
      where id = new.organization_id;
    end if;
  end if;
  -- becoming a member without a number: the next one of the organization
  if new.member_no is null and new.status <> 'none' then
    update public.organizations set next_member_no = next_member_no + 1
    where id = new.organization_id returning next_member_no - 1 into new.member_no;
  end if;
  return new;
end $$;
create trigger guard_member_no before update on public.persons
  for each row when (new.member_no is distinct from old.member_no or (new.member_no is null and new.status <> 'none'))
  execute function app.guard_member_no();
