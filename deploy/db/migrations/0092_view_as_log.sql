-- Rollentausch (#230): der Start eines Rollentauschs steht im Protokoll (Verwaltung → Protokoll), wer wann als welche Rolle geschaut hat.
-- Der Aufruf kommt aus der App beim Wechsel; nur wer wirklich Administrator ist, darf ihn eintragen.
create function public.log_view_as(org uuid, as_role text) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app.real_org_admin(org) then
    raise exception 'Dafür fehlt dir die Berechtigung.' using errcode = '42501';
  end if;
  perform app.log_event(org, auth.uid(), 'view_as', 'account', left(coalesce(as_role, ''), 100));
end $$;
revoke execute on function public.log_view_as(uuid, text) from anon, public;
grant execute on function public.log_view_as(uuid, text) to authenticated;
