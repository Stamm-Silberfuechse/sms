-- Einladungen (#228): die erste Anmeldung wird über die Einladung mit der Person verknüpft, nicht über die E-Mail-Adresse.
-- Die Einladung trägt die Id ihrer Zeile (login_invitations.id) als Attribut des neuen Authentik-Nutzers; der Token enthält sie
-- als Claim sms_inv. Wer nur dieselbe Adresse in sein Konto einträgt, hat diesen Claim nicht und übernimmt nichts.
create or replace function public.sync_my_account() returns public.accounts
language plpgsql volatile security definer set search_path = '' as $$
declare
  acc public.accounts;
  inv record;
  ref text := lower(coalesce(auth.jwt() ->> 'sms_inv', ''));
begin
  insert into public.accounts (id, email, name, last_seen_at)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), coalesce(auth.jwt() ->> 'name', ''), now())
  on conflict (id) do update set email = excluded.email, name = excluded.name, last_seen_at = now()
  returning * into acc;

  if ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    for inv in
      select i.* from public.login_invitations i
      where i.accepted_at is null and i.expires_at > now() and i.id = ref::uuid
    loop
      -- a login is one person per organization; an already linked person keeps its login
      if not exists (select 1 from public.persons where organization_id = inv.organization_id and account_id = acc.id)
         and exists (select 1 from public.persons where id = inv.person_id and account_id is null) then
        update public.persons set account_id = acc.id where id = inv.person_id;
        perform app.log_event(inv.organization_id, acc.id, 'login.link', 'logins',
          (select p.first_name || ' ' || p.last_name from public.persons p where p.id = inv.person_id),
          jsonb_build_object('via', 'invitation'), jsonb_build_object('person_id', inv.person_id, 'account_id', acc.id, 'invitation_id', inv.id));
      end if;
      update public.login_invitations set accepted_at = now(), account_id = acc.id where id = inv.id;
    end loop;
  end if;
  return acc;
end $$;

revoke execute on function public.sync_my_account() from anon, public;
grant execute on function public.sync_my_account() to authenticated;
