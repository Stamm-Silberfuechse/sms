-- Migration 0102: genderneutrale Meldung (#40).
create or replace function app.guard_mail_recipients() returns trigger language plpgsql as $$
declare
  st public.mail_status;
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return coalesce(new, old);
  end if;
  select status into st from public.mails where id = coalesce(new.mail_id, old.mail_id);
  if st in ('approved', 'sending', 'sent') then
    raise exception 'Wer eine freigegebene oder versendete Mail bekommt, lässt sich nicht mehr ändern' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
