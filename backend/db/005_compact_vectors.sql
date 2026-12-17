-- Store photo embeddings at half precision (768 × 2 bytes instead of 4), next to the rest of the row.
-- Why: at 43,000 photos the full-size vectors no longer fit in the free plan's memory, so a scan's six searches took
-- 2-12 s and some were cancelled. The numbers lose a little precision, which hardly changes the order of results.
-- Run once in the Supabase SQL editor, after 003_fashion_model.sql. Nothing has to be uploaded again, and the backend
-- needs no new code. Searches wait while it runs. If anything fails, nothing is changed.

begin;
set local statement_timeout = '10min';

alter table product_photos
  alter column embedding type halfvec(768) using embedding::halfvec(768),
  alter column embedding set storage plain;

drop function match_products(vector, text[], int);

-- Same search as in 003, with the smaller vectors.
create function match_products(query halfvec(768), types text[], k int)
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

commit;

analyze product_photos;
notify pgrst, 'reload schema';

select pg_size_pretty(pg_database_size(current_database())) as database_size,
       pg_size_pretty(pg_total_relation_size('product_photos')) as photos_size;
