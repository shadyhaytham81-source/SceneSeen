-- Scan crops, Yes / Mid / No ratings and /label answers, shared by the whole team (were in data/feedback/ on one computer).
-- Run once in the Supabase SQL editor, after 003_fashion_model.sql. Then move your own existing ones up:
--     python -m backend.upload_feedback
-- The crops are frames from TV shows: they go in a PRIVATE bucket that only the backend's secret key can read.

create table feedback_items (
  id text primary key,                                 -- the detected garment's id (32 letters and digits)
  scan_id text not null,
  item jsonb not null,                                 -- what was detected: label, box, colour
  shown jsonb not null,                                -- the products suggested: [{product_id, rank, similarity}]
  contributor text not null default '',                -- who scanned it (SCENESEEN_NAME in their .env)
  created_at timestamptz not null default now()
);
create index on feedback_items (created_at desc);

-- Yes / Mid / No on one suggested product. Each person keeps one answer per suggestion; changing it replaces it.
create table feedback_ratings (
  item_id text not null references feedback_items on delete cascade,
  product_id text not null,
  contributor text not null default '',
  verdict text check (verdict in ('yes', 'mid', 'no')),   -- null: the answer was taken back
  at timestamptz not null default now(),
  primary key (item_id, product_id, contributor)
);

-- What a crop really is, from the /label page. One answer per person, so two people's answers can be compared.
create table feedback_truth (
  item_id text not null references feedback_items on delete cascade,
  contributor text not null default '',
  type text,
  colour text,
  skip boolean not null default false,                 -- not clothing, or cannot tell
  at timestamptz not null default now(),
  primary key (item_id, contributor)
);

alter table feedback_items enable row level security;
alter table feedback_ratings enable row level security;
alter table feedback_truth enable row level security;
revoke all on feedback_items, feedback_ratings, feedback_truth from anon, authenticated;
grant select, insert, update, delete on feedback_items, feedback_ratings, feedback_truth to service_role;

-- The crop pictures: <item id>.jpg. Private, at most 1 MB each, JPEG only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scan-crops', 'scan-crops', false, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

-- How much of the free 1 GB the crops use, for the Scores page.
create function feedback_storage_bytes() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata ->> 'size')::bigint), 0)::bigint from storage.objects where bucket_id = 'scan-crops'
$$;
revoke all on function feedback_storage_bytes from public, anon, authenticated;
grant execute on function feedback_storage_bytes to service_role;

notify pgrst, 'reload schema';
