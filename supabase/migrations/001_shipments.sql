create extension if not exists pgcrypto;

create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique,
  cpf_hash text not null,
  customer_name text not null,
  origin_name text not null,
  origin_coordinates double precision[] not null,
  destination_name text not null,
  destination_coordinates double precision[] not null,
  driver_name text not null,
  vehicle_label text not null default 'Caminhão Rota Certa',
  route_geojson jsonb not null,
  stops jsonb not null default '[]'::jsonb,
  distance_km numeric not null,
  duration_hours numeric not null,
  started_at timestamptz not null default now(),
  status text not null default 'in_transit' check (status in ('in_transit', 'delivered', 'paused')),
  created_at timestamptz not null default now()
);
create index if not exists shipments_cpf_hash_idx on public.shipments (cpf_hash);
create index if not exists shipments_started_at_idx on public.shipments (started_at desc);
alter table public.shipments enable row level security;
-- No public policies: the browser calls the Next.js API. Keep the service role key server-side.
