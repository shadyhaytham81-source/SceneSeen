-- Switch Supabase to the fashion embedding model (Marqo-FashionSigLIP, 768 numbers per image; was ViT-B-32, 512).
-- Run once in the Supabase SQL editor, after 002_product_photos.sql. Then refill the photos:
--     python -m backend.upload_catalogue
-- Vectors from the two models cannot be compared, so the old ones are removed, not converted:
--   product_photos   emptied; the upload fills it again
--   scans            old frame vectors cleared (scene suggestions start learning again); the scans themselves stay
--   products         image_embedding is not used yet; resized for consistency
-- Until the upload finishes, matching in the app finds nothing.

begin;

truncate product_photos;
alter table product_photos alter column embedding type vector(768);

alter table scans alter column frame_embedding type vector(768) using null;
alter table products alter column image_embedding type vector(768) using null;

drop function match_products(vector, text[], int);

-- The k products of these types that look most like `query`. A product scores as the mean of its two closest photos.
-- Same as in 002, with the new vector size.
create function match_products(query vector(768), types text[], k int)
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

notify pgrst, 'reload schema';
