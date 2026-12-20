-- Migration 0062: attachment paths stay inside the own organization, push addresses are https (#250). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

select app.apply_config('{"slug": "test-ap", "name": "Stamm A"}');
select app.apply_config('{"slug": "test-ap2", "name": "Stamm B"}');
create temp table ids (name text primary key, id uuid not null);
insert into ids select 'org', id from organizations where slug = 'test-ap';
insert into ids select 'other', id from organizations where slug = 'test-ap2';
create function pg_temp.id(n text) returns uuid language sql stable as $$ select id from ids where name = n $$;
with m as (insert into mails (organization_id, sender, subject) values (pg_temp.id('org'), 'sms', 'Test') returning id)
insert into ids select 'mail', id from m;
with e as (insert into events (organization_id, title, starts_at) values (pg_temp.id('org'), 'Lager', now()) returning id)
insert into ids select 'event', id from e;
insert into accounts (id) values ('00000000-0000-4000-8000-0000000000f1');

select lives_ok(format($$update mails set attachments = '[{"name": "a.pdf", "path": "%s/%s/ab-a.pdf"}]' where id = %L$$, pg_temp.id('org'), pg_temp.id('mail'), pg_temp.id('mail')),
  'a path inside the own organization is accepted');
select throws_ok(format($$update mails set attachments = '[{"name": "a", "path": "%s/%s/x.pdf"}]' where id = %L$$, pg_temp.id('other'), pg_temp.id('mail'), pg_temp.id('mail')),
  '23514', null, 'a path of another organization is refused');
select throws_ok(format($$update mails set attachments = '[{"name": "a", "path": "%s/../avatars/x.png"}]' where id = %L$$, pg_temp.id('org'), pg_temp.id('mail')),
  '23514', null, 'a path with .. is refused');
select throws_ok(format($$update mails set attachments = '[{"name": "a", "path": "%s/%s/./x.png"}]' where id = %L$$, pg_temp.id('org'), pg_temp.id('mail'), pg_temp.id('mail')),
  '23514', null, 'a path with . is refused');
select throws_ok(format($$update mails set attachments = '[{"name": "a"}]' where id = %L$$, pg_temp.id('mail')),
  '23514', null, 'an entry without path is refused');
select throws_ok(format($$update mails set attachments = '{"path": "x"}' where id = %L$$, pg_temp.id('mail')),
  '23514', null, 'attachments that are not a list are refused');
select lives_ok(format($$update mails set attachments = '[]' where id = %L$$, pg_temp.id('mail')), 'an empty list is fine');

select lives_ok(format($$update events set attachments = '[{"name": "a.pdf", "path": "%s/%s/ab-a.pdf"}]' where id = %L$$, pg_temp.id('org'), pg_temp.id('event'), pg_temp.id('event')),
  'events: a path inside the own organization is accepted');
select throws_ok(format($$update events set attachments = '[{"name": "a", "path": "%s/%s/x.pdf"}]' where id = %L$$, pg_temp.id('other'), pg_temp.id('event'), pg_temp.id('event')),
  '23514', null, 'events: a path of another organization is refused');
select throws_ok(format($$update events set attachments = '[{"name": "a", "path": "%s/../x"}]' where id = %L$$, pg_temp.id('org'), pg_temp.id('event')),
  '23514', null, 'events: a path with .. is refused');

select lives_ok($$insert into push_subscriptions (account_id, endpoint, p256dh, auth) values ('00000000-0000-4000-8000-0000000000f1', 'https://fcm.googleapis.com/fcm/send/abc', 'k', 'a')$$,
  'a push address of a named host is accepted');
select throws_ok($$insert into push_subscriptions (account_id, endpoint, p256dh, auth) values ('00000000-0000-4000-8000-0000000000f1', 'http://fcm.googleapis.com/x', 'k', 'a')$$,
  '23514', null, 'http is refused');
select throws_ok($$insert into push_subscriptions (account_id, endpoint, p256dh, auth) values ('00000000-0000-4000-8000-0000000000f1', 'https://169.254.169.254/latest', 'k', 'a')$$,
  '23514', null, 'an IP address is refused');
select throws_ok($$insert into push_subscriptions (account_id, endpoint, p256dh, auth) values ('00000000-0000-4000-8000-0000000000f1', 'https://rest.internal:3000/x', 'k', 'a')$$,
  '23514', null, 'an internal name is refused');

select * from finish();
rollback;
