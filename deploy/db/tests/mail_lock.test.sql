-- Migration 0063: newsletters are locked after approval (#252). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

select app.apply_config('{"slug": "test-ml", "name": "Stamm L",
  "roles": [{"key": "schreiber", "name": "Schreiber", "permissions": ["mails.write"]},
            {"key": "freigeber", "name": "Freigeber", "permissions": ["mails.write", "mails.approve"]}],
  "groups": [{"name": "Stamm L", "children": [{"name": "Sippe"}, {"name": "Rover"}]}]}');
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select 'org', id from organizations where slug = 'test-ml';
insert into ids select name, id from groups where organization_id = (select id from ids where name = 'org');
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
grant execute on function pg_temp.id(text) to authenticated;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2');

with m as (
  insert into mails (organization_id, sender, subject, body_html, status, approved_by, approved_at)
  values (pg_temp.id('org'), 'sms', 'Freigegeben', '<p>Alt</p>', 'approved', '00000000-0000-4000-8000-0000000000c2', now()) returning id)
insert into ids select 'approved', id from m;
with m as (
  insert into mails (organization_id, sender, subject, body_html, status, sent_html, sent_at)
  values (pg_temp.id('org'), 'sms', 'Versendet', '<p>Alt</p>', 'sent', '<p>so ging es raus</p>', now()) returning id)
insert into ids select 'sent', id from m;
with m as (
  insert into mails (organization_id, sender, subject, status) values (pg_temp.id('org'), 'sms', 'Ausstehend', 'pending') returning id)
insert into ids select 'pending', id from m;
with m as (
  insert into mails (organization_id, sender, subject, status, error) values (pg_temp.id('org'), 'sms', 'Fehlgeschlagen', 'failed', 'SMTP down') returning id)
insert into ids select 'failed', id from m;
insert into mail_recipient_groups (organization_id, mail_id, group_id) values
  (pg_temp.id('org'), pg_temp.id('approved'), pg_temp.id('Sippe')),
  (pg_temp.id('org'), pg_temp.id('pending'), pg_temp.id('Sippe'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c1", "role": "authenticated", "sms": {"roles": {"test-ml": ["schreiber"]}}}', true);
select set_config('request.headers', '{}', true);

select lives_ok(format($$update mails set body_html = '<p>Neu</p>' where id = %L$$, pg_temp.id('pending')), 'a pending mail can be edited');
select lives_ok(format($$update mails set body_html = '<p>Geändert</p>', subject = 'Anders' where id = %L$$, pg_temp.id('approved')), 'a writer edits an approved mail ...');
select is((select status::text from mails where id = pg_temp.id('approved')), 'pending', '... which sends it back to pending');
select ok((select approved_by is null and approved_at is null from mails where id = pg_temp.id('approved')), '... and drops the approval');
select lives_ok(format($$update mails set subject = 'Neuer Betreff' where id = %L$$, pg_temp.id('failed')), 'a failed mail can be edited ...');
select is((select status::text from mails where id = pg_temp.id('failed')), 'pending', '... and needs an approval again');
select throws_ok(format($$update mails set subject = 'Umgeschrieben' where id = %L$$, pg_temp.id('sent')), '42501', null, 'a sent mail can not be rewritten');
select throws_ok(format($$update mails set sent_html = '<p>gefälscht</p>' where id = %L$$, pg_temp.id('sent')), '42501', null, 'the sent copy is not writable');
select throws_ok(format($$update mails set sent_at = now() - interval '1 year' where id = %L$$, pg_temp.id('sent')), '42501', null, 'the send time is not writable');
select lives_ok(format($$update mails set archived = true where id = %L$$, pg_temp.id('sent')), 'a sent mail can still be archived');
select throws_ok(format($$update mails set approved_by = '00000000-0000-4000-8000-0000000000c1' where id = %L$$, pg_temp.id('pending')), '42501', null, 'approved_by is not writable on its own');
select throws_ok(format($$insert into mail_recipient_groups (organization_id, mail_id, group_id) values (%L, %L, %L)$$, pg_temp.id('org'), pg_temp.id('sent'), pg_temp.id('Rover')),
  '42501', null, 'recipients of a sent mail can not be added');
select lives_ok(format($$insert into mail_recipient_groups (organization_id, mail_id, group_id) values (%L, %L, %L)$$, pg_temp.id('org'), pg_temp.id('pending'), pg_temp.id('Rover')),
  'recipients of a pending mail can');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000c2", "role": "authenticated", "sms": {"roles": {"test-ml": ["freigeber"]}}}', true);
select lives_ok(format($$update mails set status = 'approved' where id = %L$$, pg_temp.id('pending')), 'an approver still approves');
select ok((select approved_by = '00000000-0000-4000-8000-0000000000c2' from mails where id = pg_temp.id('pending')), 'and is recorded as the approver');

select * from finish();
rollback;
