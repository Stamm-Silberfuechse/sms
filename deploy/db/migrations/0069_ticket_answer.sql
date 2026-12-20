-- Tickets beantworten (issue #271): die Antwort an die Melderin oder den Melder (anders als die Notiz, die nur die Entwicklung sieht),
-- wann beantwortet und wann per Push benachrichtigt wurde. Die Melderin liest ihr Ticket samt Antwort in Mein Konto.
alter table public.tickets
  add column answer text not null default '' check (length(answer) <= 4000),
  add column answered_at timestamptz,
  add column notified_at timestamptz;
