alter table public.shipments
  add column if not exists driver_photo_url text;

update public.shipments s
set stops = coalesce((
  select jsonb_agg(
    jsonb_set(stop, '{dwell_minutes}', to_jsonb((floor(random() * 4)::integer + 1) * 60))
    order by ordinal
  )
  from jsonb_array_elements(s.stops) with ordinality as item(stop, ordinal)
), '[]'::jsonb)
where jsonb_typeof(s.stops) = 'array'
  and jsonb_array_length(s.stops) > 0;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-photos', 'driver-photos', true, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
