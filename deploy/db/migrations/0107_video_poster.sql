-- Migration 0107: the cover of a video (#70). Whoever may edit a video picks its cover on the timeline; sms-api cuts that frame
-- with ffmpeg and writes the two poster copies (<id>-md.jpg, <id>-thumb.jpg). poster_at keeps where it was taken (seconds),
-- null = the frame at about half a second chosen at upload.
alter table public.gallery_photos add column poster_at real check (poster_at is null or poster_at >= 0);
alter table public.gallery_photos add constraint gallery_photos_poster_at check (kind = 'video' or poster_at is null);
comment on column public.gallery_photos.poster_at is 'where in the video its cover was taken (seconds); null = at upload';
