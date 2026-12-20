-- Mail templates (the look of the mails) are managed by the administration only (org.admin); whoever writes or approves mails
-- still reads them to pick one.
drop policy write on public.mail_templates;
create policy write on public.mail_templates for all to authenticated
  using (app.can(organization_id, 'org.admin'))
  with check (app.can(organization_id, 'org.admin'));
