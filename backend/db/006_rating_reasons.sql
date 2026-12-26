-- Ratings with reasons, from the /label/rate page. The old Yes / Mid / No taps in feedback_ratings are not changed.
-- Run once in the Supabase SQL editor, after 004_shared_feedback.sql.

create table feedback_checks (
  item_id text not null references feedback_items on delete cascade,
  product_id text not null,
  contributor text not null default '',                   -- one answer per person, so two people can be compared
  reasons text[] not null default '{}',                   -- what is off: backend/services/rating_rules.py; empty: nothing
  verdict text check (verdict in ('yes', 'mid', 'no')),   -- worked out from the reasons; null: cannot tell
  at timestamptz not null default now(),
  primary key (item_id, product_id, contributor)
);

alter table feedback_checks enable row level security;
revoke all on feedback_checks from anon, authenticated;
grant select, insert, update, delete on feedback_checks to service_role;

notify pgrst, 'reload schema';
