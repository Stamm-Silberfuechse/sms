-- Fahrtenbericht: a report on an event, written after (or during) it. Event editors and the leaders of the
-- event's groups write it through save_event_report(), so leaders need no general right to change events.
alter table public.events
  add column report_html text not null default '',
  add column report_author_person_id uuid,
  add column report_author_name text not null default '',
  add column report_public boolean not null default false,  -- also on the public gallery page
  add column report_updated_at timestamptz,
  add foreign key (organization_id, report_author_person_id) references public.persons (organization_id, id)
    on delete set null (report_author_person_id);

create function public.save_event_report(event uuid, html text, author_person uuid, author_name text, is_public boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  select organization_id into org from public.events where id = event;
  if org is null or not (app.can(org, 'events.write')
      or exists (select 1 from public.event_groups eg where eg.event_id = event and eg.group_id in (select app.led_group_ids()))) then
    raise exception 'Den Bericht schreiben die Verantwortlichen des Termins' using errcode = '42501';
  end if;
  if length(coalesce(html, '')) > 200000 then
    raise exception 'Der Bericht ist zu lang' using errcode = '22001';
  end if;
  update public.events set report_html = coalesce(html, ''), report_author_person_id = author_person,
    report_author_name = coalesce(author_name, ''), report_public = coalesce(is_public, false), report_updated_at = now()
  where id = event;
end $$;
revoke execute on function public.save_event_report(uuid, text, uuid, text, boolean) from anon, public;
grant execute on function public.save_event_report(uuid, text, uuid, text, boolean) to authenticated;
