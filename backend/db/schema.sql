-- SceneSeen Supabase schema. Run once in the Supabase SQL editor of an empty project.
-- Mirrors backend/schemas.py and the SRS class diagram (3.9). Only the backend reads and writes these tables (see the end).
create extension if not exists vector with schema extensions;

create type user_role as enum ('viewer', 'brand_partner', 'stylist', 'admin');
create type tag_source as enum ('user', 'suggested', 'none');
create type verified_status as enum ('pending', 'approved');

create table brands (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  name text not null,
  price_tier text
);

-- profile row per Supabase Auth user (auth.users holds email and password hash)
create table users (
  id uuid primary key references auth.users on delete cascade,
  name text,
  role user_role not null default 'viewer',
  brand_id text references brands,            -- brand partners only
  preferences jsonb not null default '{}',
  instagram text                               -- stylists only
);

create table shows (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  title text not null,
  type text not null default 'series'
);

create table episodes (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  show_id text not null references shows on delete cascade,
  season int not null,
  number int not null,
  unique (show_id, season, number)
);

create table stylist_shows (
  stylist_id uuid references users on delete cascade,
  show_id text references shows on delete cascade,
  primary key (stylist_id, show_id)
);

create table products (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  brand_id text not null references brands on delete cascade,
  title text not null,
  category text not null,
  price numeric(10, 2),                        -- EGP
  product_url text not null,
  image_url text,
  colour text,
  image_embedding vector(512)
);
create index on products (category);
create index on products using hnsw (image_embedding vector_cosine_ops);

create table scans (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid references users on delete set null,   -- scanning needs no account
  input_kind text not null,                            -- camera | screenshot | video
  episode_id text references episodes,
  tag_source tag_source not null default 'none',
  flagged boolean not null default false,
  frame_embedding vector(512),
  processing_ms int,
  created_at timestamptz not null default now()
);
create index on scans using hnsw (frame_embedding vector_cosine_ops);

create table detected_items (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  scan_id text not null references scans on delete cascade,
  position int not null,                               -- its number on the photo, from 0
  category text not null,
  label text,
  colour text,
  confidence real not null,
  box jsonb not null
);

create table match_results (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  detected_item_id text not null references detected_items on delete cascade,
  product_id text not null references products on delete cascade,
  rank int not null,
  similarity real not null,
  label text not null check (label in ('Exact', 'Similar'))
);

create table verified_items (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  episode_id text not null references episodes on delete cascade,
  product_id text not null references products on delete cascade,
  character text,
  scene_time text,
  confirmed_by uuid not null references users,
  approved_by uuid references users,
  status verified_status not null default 'pending'
);

create table clicks (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  match_id text references match_results on delete set null,
  product_id text not null references products on delete cascade,
  user_id uuid references users on delete set null,
  utm_source text not null default 'sceneseen',
  clicked_at timestamptz not null default now()
);

create table saved_items (
  user_id uuid references users on delete cascade,
  product_id text references products on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create index on detected_items (scan_id);
create index on match_results (detected_item_id);

-- Every new account gets a profile. Change `role` in the table editor to make somebody an admin, stylist or brand partner.
create function handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, name) values (new.id, new.raw_user_meta_data ->> 'name') on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- The app ships with a public key, so that key must not open any table. Row level security without policies blocks it;
-- the backend's secret key is not affected.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
