-- Newsletters are locked after approval (#252, audit finding SMS-SEC-025). guard_mail_status only looked at status changes, so
-- anyone with mails.write could change the text, attachments or recipients of an approved mail before it went out, and rewrite
-- a sent mail in the archive. Now:
--  * sent_html, sent_at and error are written by the backend only (not by logged-in users);
--  * approved_by / approved_at only change together with an approval;
--  * a sent or just-sending mail can only be archived;
--  * changing the content of an approved or failed mail sets it back to "pending" (it needs an approval again);
--  * the recipient groups of an approved, sending or sent mail can't be changed.
create or replace function app.guard_mail_status() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return new;
  end if;
  if new.sent_html is distinct from old.sent_html or new.sent_at is distinct from old.sent_at or new.error is distinct from old.error then
    raise exception 'Versanddaten schreibt nur der Versand' using errcode = '42501';
  end if;
  if new.status = old.status then
    if new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
      raise exception 'Die Freigabe lässt sich nur durch Freigeben ändern' using errcode = '42501';
    end if;
    if old.status in ('approved', 'sending', 'sent', 'failed')
       and (new.sender, new.subject, new.body_html, new.body_plain, new.body_mjml, new.include_guardians, new.extra_recipients,
            new.attachments, new.template_id, new.external_ref)
           is distinct from
           (old.sender, old.subject, old.body_html, old.body_plain, old.body_mjml, old.include_guardians, old.extra_recipients,
            old.attachments, old.template_id, old.external_ref) then
      if old.status in ('sending', 'sent') then
        raise exception 'Versendete Mails lassen sich nicht mehr ändern' using errcode = '42501';
      end if;
      new.status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
      new.error := null;
    end if;
    return new;
  end if;
  if new.status in ('approved', 'rejected') then
    if not app.can(new.organization_id, 'mails.approve') then
      raise exception 'Nur wer Mails freigeben darf, kann sie freigeben oder ablehnen' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.status in ('sending', 'sent', 'failed') or old.status in ('approved', 'sending', 'sent') then
    raise exception 'Versendete oder freigegebene Mails ändert nur der Versand' using errcode = '42501';
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end $$;

create function app.guard_mail_recipients() returns trigger language plpgsql as $$
declare
  st public.mail_status;
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then
    return coalesce(new, old);
  end if;
  select status into st from public.mails where id = coalesce(new.mail_id, old.mail_id);
  if st in ('approved', 'sending', 'sent') then
    raise exception 'Die Empfänger einer freigegebenen oder versendeten Mail lassen sich nicht ändern' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard_recipients before insert or update or delete on public.mail_recipient_groups
  for each row execute function app.guard_mail_recipients();
