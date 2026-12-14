-- Sales & Promotions: one additive table. Existing orders, product_overrides, customer RLS, request ids,
-- payload hashes, lifecycle sync and admin tables are untouched. Apply AFTER 20261212_admin_dashboard.sql
-- and BEFORE deploying the backend that reads it (the backend also tolerates the table being absent).
-- Promotions never write to product_overrides: a future automatic pricing engine may change regular
-- prices there, and an active promotion keeps resolving independently (percent/fixed discounts are
-- taken from the then-current regular price; a custom sale price is absolute).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  scope_type text not null check (scope_type in ('products', 'category')),
  product_ids bigint[] not null default '{}',
  categories text[] not null default '{}',
  discount_type text not null check (discount_type in ('percent', 'fixed', 'price')),
  discount_value numeric(12,2) not null check (discount_value > 0 and discount_value < 10000000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promotions_dates_check check (ends_at is null or ends_at > starts_at),
  constraint promotions_percent_check check (discount_type <> 'percent' or discount_value < 100),
  constraint promotions_scope_check check (
    (scope_type = 'products' and cardinality(product_ids) between 1 and 500)
    or (scope_type = 'category' and cardinality(categories) between 1 and 20))
);
create index if not exists promotions_status_ends_idx on public.promotions (status, ends_at);

-- Backend (service role) only: RLS on, no policies, no customer grants. The storefront reads promotions
-- through the backend, which resolves prices server-side and never returns supplier cost.
alter table public.promotions enable row level security;
revoke all on public.promotions from anon, authenticated, public;
grant all on public.promotions to service_role;

notify pgrst, 'reload schema';

do $$
begin
  if to_regclass('public.promotions') is null then raise exception 'validation: promotions table missing'; end if;
  if not exists (select 1 from pg_class where oid = 'public.promotions'::regclass and relrowsecurity)
    then raise exception 'validation: RLS not enabled on promotions'; end if;
  if exists (select 1 from information_schema.role_table_grants
             where table_schema = 'public' and table_name = 'promotions' and grantee in ('anon', 'authenticated', 'PUBLIC'))
    then raise exception 'validation: customer roles must have no access to promotions'; end if;
  if not has_table_privilege('service_role', 'public.promotions', 'SELECT,INSERT,UPDATE,DELETE')
    then raise exception 'validation: service_role cannot use promotions'; end if;
  if to_regclass('public.admin_users') is null then raise exception 'validation: apply 20261212_admin_dashboard.sql first'; end if;
end $$;

commit;
