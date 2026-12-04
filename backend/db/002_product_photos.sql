-- One embedding per product photo, and the search that matches a detected garment to products.
-- Run once in the Supabase SQL editor, after schema.sql. Filled by: python -m backend.upload_catalogue
create table product_photos (
  id text primary key,                                 -- brand folder / photo file
  product_id text not null references products on delete cascade,
  image_url text not null,                             -- on the brand's own website
  colours text[] not null default '{}',
  colour_from_photo boolean not null default false,    -- false: the colours come from the product's name
  embedding vector(512) not null
);
create index on product_photos (product_id);

alter table product_photos enable row level security;
revoke all on product_photos from anon, authenticated;
grant select, insert, update, delete on product_photos to service_role;

-- The k products of these types that look most like `query`. A product scores as the mean of its two closest photos.
-- This compares every photo of the type, which is exact and fast up to about 100,000 photos; add an hnsw index after that.
create function match_products(query vector(512), types text[], k int)
returns table (product_id text, image_url text, colours text[], colour_from_photo boolean, similarity float8, score float8)
language sql stable set search_path = public, extensions as $$
  with photos as (
    select f.product_id, f.image_url, f.colours, f.colour_from_photo, -(f.embedding <#> query) as similarity
    from product_photos f join products p on p.id = f.product_id
    where p.category = any (types)
  ), ranked as (
    select photos.*, row_number() over (partition by photos.product_id order by photos.similarity desc) as n from photos
  ), scored as (
    select ranked.*, avg(ranked.similarity) filter (where ranked.n <= 2) over (partition by ranked.product_id) as score
    from ranked
  )
  select s.product_id, s.image_url, s.colours, s.colour_from_photo, s.similarity, s.score
  from scored s where s.n = 1 order by s.score desc limit k
$$;
revoke all on function match_products from public, anon, authenticated;
grant execute on function match_products to service_role;

notify pgrst, 'reload schema';
