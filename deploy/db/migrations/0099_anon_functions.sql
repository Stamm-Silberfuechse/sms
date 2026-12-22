-- Anonyme Besucher rufen keine Funktion der API auf (#11, Meta-Test meta.test.sql). Diese fünf liefen zwar mit den Rechten des
-- Aufrufers (ohne Tabellenrechte bekam anon nichts), waren über /rest/v1/rpc aber für jeden mit dem öffentlichen Schlüssel aufrufbar.
revoke execute on function public.chronik(uuid, integer), public.chronik_years(uuid), public.my_feeds(), public.person_photos(uuid),
  public.shift_photo_times(uuid[], integer) from anon, public;
grant execute on function public.chronik(uuid, integer), public.chronik_years(uuid), public.my_feeds(), public.person_photos(uuid),
  public.shift_photo_times(uuid[], integer) to authenticated;
