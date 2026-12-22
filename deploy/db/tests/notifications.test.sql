-- Benachrichtigungszentrale (#273): sms-api schreibt, ein Login sieht, markiert und löscht nur die eigenen. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

insert into accounts (id, name, email) values ('00000000-0000-4000-8000-0000000000d1', 'Fuchs', 'f@example.org'),
  ('00000000-0000-4000-8000-0000000000d2', 'Dachs', 'd@example.org');
insert into notifications (account_id, topic, title, body, url) values
  ('00000000-0000-4000-8000-0000000000d1', 'ticket', 'Dein Feedback', 'Erledigt', '/konto'),
  ('00000000-0000-4000-8000-0000000000d2', 'feed', 'Neu: Lager', 'Fotos', '/termine/x/feed');
select throws_ok($$insert into notifications (account_id, title, url) values ('00000000-0000-4000-8000-0000000000d1', 'x', 'https://evil.example')$$,
  '23514', null, 'only addresses of this app');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated"}', true);
select is((select count(*)::int from notifications), 1, 'a login sees only its own');
select throws_ok($$insert into notifications (account_id, title) values ('00000000-0000-4000-8000-0000000000d1', 'Selbst gemacht')$$,
  '42501', null, 'a login can not write notifications');
select throws_ok($$update notifications set title = 'Anders'$$, '42501', null, 'nor change their text');
update notifications set read_at = now();
select isnt((select read_at from notifications), null, 'but marks them as read');
update notifications set read_at = now() where account_id = '00000000-0000-4000-8000-0000000000d2';
delete from notifications where account_id = '00000000-0000-4000-8000-0000000000d2';
delete from notifications;
select is((select count(*)::int from notifications), 0, 'and deletes its own');

reset role;
select is((select count(*)::int from notifications where account_id = '00000000-0000-4000-8000-0000000000d2'), 1, 'the other login''s one is untouched');
select is((select read_at from notifications where account_id = '00000000-0000-4000-8000-0000000000d2'), null, 'and still unread');
delete from accounts where id = '00000000-0000-4000-8000-0000000000d2';
select is((select count(*)::int from notifications where account_id = '00000000-0000-4000-8000-0000000000d2'), 0, 'they go with the login');

select * from finish();
rollback;
