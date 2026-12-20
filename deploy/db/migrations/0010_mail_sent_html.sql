-- body_html is the editor's content (rich text); sent_html the complete mail as it went out
alter table public.mails add column sent_html text;
update public.mails set sent_html = body_html where status = 'sent' and body_html like '<!doctype%';
