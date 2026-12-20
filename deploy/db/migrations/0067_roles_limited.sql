-- Roles can only be edited within one's own rights (#251, audit finding SMS-SEC-024). The "write" rule of public.roles let every login with
-- org.admin change everything, so a Stammesführung (org.admin, no bank rights) could give its own role "all", read the bank data,
-- and point a role at any Authentik group. Now, for logged-in users (sms-admin.py provision and sms-api are not affected):
--  * key, organization and Authentik group of a role are fixed (provision sets them);
--  * permissions of a role may only be changed, added or removed with rights the login has itself, and only for a role
--    whose permissions the login has fully itself (the Stammesführung can not touch the Administrator or Kasse role);
--  * a new role may not name an Authentik group.
-- Also: TRUNCATE, REFERENCES and TRIGGER are taken away from the logged-in roles (see grants.sql).
create function app.my_permissions(org uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select case when app.is_platform_admin() then app.expand_permissions('{all}')
    else app.expand_permissions(coalesce((select array_agg(p) from public.roles r, unnest(r.permissions) p
                                          where r.organization_id = org and r.key = any (app.my_roles(org))), '{}'::text[])) end $$;

create function app.guard_roles() returns trigger language plpgsql as $$
declare
  org uuid := coalesce(new.organization_id, old.organization_id);
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    if new.authentik_group is not null then
      raise exception 'Die Authentik-Gruppe einer Rolle legt nur die Einrichtung fest' using errcode = '42501';
    end if;
    if not (app.expand_permissions(new.permissions) <@ app.my_permissions(org)) then
      raise exception 'Rechte vergeben darf nur, wer sie selbst hat' using errcode = '42501';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.key is distinct from old.key or new.organization_id is distinct from old.organization_id
       or new.authentik_group is distinct from old.authentik_group then
      raise exception 'Schlüssel, Organisation und Authentik-Gruppe einer Rolle legt nur die Einrichtung fest' using errcode = '42501';
    end if;
    if new.permissions is distinct from old.permissions
       and not (app.expand_permissions(old.permissions || new.permissions) <@ app.my_permissions(org)) then
      raise exception 'Rechte vergeben oder entziehen darf nur, wer sie selbst hat' using errcode = '42501';
    end if;
    return new;
  end if;
  if not (app.expand_permissions(old.permissions) <@ app.my_permissions(org)) then
    raise exception 'Eine Rolle mit mehr Rechten, als man selbst hat, lässt sich nicht löschen' using errcode = '42501';
  end if;
  return old;
end $$;
create trigger guard_roles before insert or update or delete on public.roles for each row execute function app.guard_roles();
