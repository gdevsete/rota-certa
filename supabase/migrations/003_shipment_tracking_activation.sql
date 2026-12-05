alter table public.shipments
  add column if not exists tracking_active boolean not null default true;
