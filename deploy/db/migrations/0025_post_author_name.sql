-- The name shown on a feed post is kept on the post: readers (the families) may not read the author's person.
alter table public.event_posts add column author_name text not null default '';

create or replace function app.guard_post_author() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  nm text;
begin
  select p.first_name || ' ' || left(p.last_name, 1) || '.' into nm
  from public.persons p
  where p.account_id = auth.uid() and p.organization_id = new.organization_id
  order by (p.id = new.author_person_id) desc limit 1;
  if new.author_person_id is not null and not exists (
       select 1 from public.persons p where p.id = new.author_person_id and p.account_id = auth.uid()) then
    new.author_person_id := null;
  end if;
  new.author_name := coalesce(nm, (select nullif(a.name, '') from public.accounts a where a.id = auth.uid()), '');
  return new;
end $$;
