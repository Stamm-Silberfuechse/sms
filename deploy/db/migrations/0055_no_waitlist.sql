-- No waiting list and no maximum number of participants (issue #163): everybody who registers is registered.
-- The enum value stays (an enum value can't be dropped), but a check keeps it from being used.

select set_config('app.skip_activity', 'on', true);
update public.event_registrations set status = 'registered' where status = 'waitlist';
select set_config('app.skip_activity', '', true);

alter table public.event_registrations add constraint event_registrations_no_waitlist check (status <> 'waitlist');
alter table public.events drop column registration_limit;
