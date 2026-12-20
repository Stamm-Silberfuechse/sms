# 06 Fahrtenbericht (trip report) on events

## Goal

An event can have a short report ("Fahrtenbericht"): formatted text written after (or during) the
event, with an author. Shown on the event page, on the Chronik entry (gallery page, plan 05d) and,
if the gallery is published and the report is marked public, on the public gallery page.

## Data (migration `0020_event_report.sql`)

```sql
alter table public.events
  add column report_html text not null default '',          -- from the rich text editor, sanitized when shown
  add column report_author_person_id uuid,                   -- who wrote it (a member), shown as "Bericht: Anna B."
  add column report_author_name text not null default '',   -- or a free name
  add column report_public boolean not null default false,  -- also on the public gallery page
  add column report_updated_at timestamptz,
  add foreign key (organization_id, report_author_person_id) references public.persons (organization_id, id) on delete set null (report_author_person_id);

-- who writes reports: event editors and the leaders of the event's groups (like registrations);
-- leaders may change only the report columns, so a narrow RPC instead of a broad update policy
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
  if length(html) > 200000 then
    raise exception 'Der Bericht ist zu lang' using errcode = '22001';
  end if;
  update public.events set report_html = coalesce(html, ''), report_author_person_id = author_person,
    report_author_name = coalesce(author_name, ''), report_public = coalesce(is_public, false), report_updated_at = now()
  where id = event;
end $$;
revoke execute on function public.save_event_report(uuid, text, uuid, text, boolean) from anon, public;
grant execute on function public.save_event_report(uuid, text, uuid, text, boolean) to authenticated;
```

(Change history of plan 04 logs the update with the caller as `by`, since `auth.uid()` is the
caller inside security definer functions.)

## Sanitizing HTML for display

The app shows the report with `v-html`, so it must be sanitized in the browser. Add **DOMPurify**
(pinned version ≥ 2 weeks old) and a helper `src/utils/html.ts`:

```ts
import DOMPurify from 'dompurify'
const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'blockquote', 'hr']
export function safeHtml (html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href', 'target', 'rel'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i })
}
```
(Same tags as the newsletter editor, see `richTextToHtml` in `deploy/api/src/mail.js`.) Add a
DOMPurify hook that sets `target="_blank" rel="noopener"` on links. Vitest: scripts, event
handlers, `javascript:` links and images are removed. Render inside a `div.report` with the same
typography as newsletters (paragraph spacing 16 px, h2 20 px, lists indented).

The public API (`deploy/api/src/routes/public.js`) returns `report` only when `report_public` is
true, sanitized server-side with the existing `richTextToHtml()` (move it to a shared
`deploy/api/src/html.js` if it's needed in two places), plus `report_author` (first name + last
initial, or the free name).

## UI

- **`components/calendar/EventReport.vue`** (card), props `event`, `canWrite`:
  - **with a report:** title "Fahrtenbericht", subtitle "von Anna B. · aktualisiert 31.07.2026";
    the rendered HTML (`safeHtml`); for writers a pencil in the header and a small chip
    "öffentlich" when `report_public`;
  - **without a report and canWrite:** the card shows a short text "Noch kein Fahrtenbericht." and
    a button "Bericht schreiben";
  - **without a report and not canWrite:** the card is hidden.
- **Editor dialog** (`FormDialog`, `max-width 860`, fullscreen on phones, title "Fahrtenbericht"):
  - the existing `RichTextEditor` (`v-model` html, label "Bericht");
  - "Geschrieben von": member autocomplete (default: the writer's own person) with a switch for a
    free name;
  - switch "Auf der öffentlichen Fotoseite zeigen" (hint: "nur wenn die Galerie veröffentlicht
    ist; keine Namen von Kindern ohne Fotoerlaubnis nennen");
  - saves through `rpc('save_event_report', …)`;
  - a draft is kept in `localStorage` (`sms-report-draft-<eventId>`) while typing (debounced
    1 s) and removed after saving, so a long text isn't lost when a phone reloads; when opening the
    editor and a newer draft exists, ask "Entwurf wiederherstellen?".
- **canWrite:** `session.can('events.write') || event.groups.some(g => session.ledGroups.has(g))`.
- **Placement:**
  - event page (`pages/calendar/Event.vue`): below the main card, before registrations, for past
    and running events (`starts_at <= now`); for future events only if a report exists;
  - Chronik entry (gallery page, plan 05d): below the header;
  - public gallery page (`pages/public/Gallery.vue`): under the title and date when the API
    returns `report`;
  - Chronik list: the `mdi-text-box-outline` icon (plan 05c).

## Tests

- pgTAP (`deploy/db/tests/report.test.sql`): an `events.write` user and a leader of the event's
  group can save; a parent can't; a leader of another group can't; the leader can't change the
  event title through a plain update (RLS still blocks).
- Vitest `src/utils/html.test.ts` (safeHtml).
- e2e (in `12-chronik.mjs` or a new `13-report.mjs`): the stafue writes a report with a heading
  and a list on a past event, marks it public, publishes the gallery; the event page shows it;
  the public gallery page shows it; a `<script>` typed into the editor never executes (the editor
  escapes it anyway; additionally check the rendered HTML has no `<script>`).

## Acceptance

- Report with author and update date on event page, Chronik entry and (optionally) public page.
- Only event editors and the event's group leaders write; HTML is sanitized everywhere it's shown.
- Drafts survive a reload.
