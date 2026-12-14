-- Smart Pricing Engine: additive tables only. orders, product_overrides, promotions and customer RLS are untouched.
-- Apply AFTER 20261212_admin_dashboard.sql and 20261214_sales_promotions.sql. Backend (service role) access only.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Per-product pricing state: lock, latest recommendation, optimistic-concurrency version.
create table if not exists public.smart_pricing (
  hhc_product_id bigint primary key,
  price_locked boolean not null default false,
  lock_reason text,
  watch boolean not null default false,
  classification text check (classification in ('overpriced','underpriced','competitive','insufficient_data','no_match','cost_based')),
  recommended_price numeric(12,2),
  floor_price numeric(12,2),
  confidence numeric(4,2),
  flags text[] not null default '{}',
  market jsonb not null default '{}'::jsonb,
  cost_at_scan numeric(12,2),
  regular_at_scan numeric(12,2),
  provider text,
  is_mock boolean not null default false,
  rec_source text check (rec_source in ('market','manual','cost')),   -- where recommended_price came from
  rec_at timestamptz,                  -- when a manual/cost-based recommendation was computed
  last_scan_at timestamptz,
  scan_error text,
  version integer not null default 0,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index if not exists smart_pricing_class_idx on public.smart_pricing (classification);

-- Verified competitor listings from the last scan (replaced on rescan). Never contains supplier cost.
create table if not exists public.market_listings (
  id uuid primary key default gen_random_uuid(),
  hhc_product_id bigint not null,
  provider text not null,
  is_mock boolean not null default false,
  store text,
  title text,
  url text,
  price numeric(12,2),
  shipping numeric(12,2),
  delivered numeric(12,2),
  in_stock boolean,
  confidence numeric(4,2),
  accepted boolean not null default false,
  reject_reason text,
  match_reasons text[] not null default '{}',
  price_source text,                  -- e.g. 'product page (json-ld)'; snippet prices are never stored as prices
  fetched_at timestamptz not null default now()
);
create index if not exists market_listings_product_idx on public.market_listings (hhc_product_id);

create table if not exists public.price_history (
  id uuid primary key default gen_random_uuid(),
  hhc_product_id bigint not null,
  old_price numeric(12,2),            -- previous custom_price (null = default pricing)
  new_price numeric(12,2),
  source text not null check (source in ('approval','auto','rollback')),
  details jsonb not null default '{}'::jsonb,
  actor uuid,
  created_at timestamptz not null default now(),
  rolled_back_at timestamptz,
  rolled_back_by uuid
);
create index if not exists price_history_product_idx on public.price_history (hhc_product_id, created_at desc);

create table if not exists public.pricing_jobs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'queued' check (status in ('queued','running','done','failed','cancelled','stopped_budget')),
  kind text not null default 'manual' check (kind in ('manual','scheduled')),
  product_ids bigint[] not null default '{}',
  total integer not null default 0,
  done integer not null default 0,
  failed integer not null default 0,
  requests integer not null default 0,
  est_cost_usd numeric(10,4) not null default 0,
  message text,
  created_by uuid,
  created_at timestamptz not null default now(),
  heartbeat_at timestamptz,
  finished_at timestamptz
);
-- At most one active job at any time: no duplicate or overlapping scans, even across restarts.
create unique index if not exists pricing_jobs_one_active on public.pricing_jobs ((true)) where status in ('queued','running');

create table if not exists public.pricing_usage (
  day date not null,
  provider text not null,
  requests integer not null default 0,
  spend_usd numeric(10,4) not null default 0,
  credits integer not null default 0,   -- provider credits actually charged (read from API responses)
  primary key (day, provider)
);

-- Cost-based pricing rules: global default < category < product override.
create table if not exists public.pricing_rules (
  scope text not null check (scope in ('global','category','product')),
  scope_key text not null default '',          -- '' for global; lower-cased category; product id
  method text not null check (method in ('fixed_profit','markup_percent','target_margin')),
  value numeric(12,2) not null check (value >= 0),
  ending text not null default 'none' check (ending in ('none','99','49','999')),
  enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (scope, scope_key)
);

-- Manually entered competitor prices (always shown as MANUAL, never as automatically verified).
create table if not exists public.manual_competitors (
  id uuid primary key default gen_random_uuid(),
  hhc_product_id bigint not null,
  retailer text not null,
  url text not null,
  price numeric(12,2) not null check (price > 0),
  shipping numeric(12,2) check (shipping >= 0),   -- null = unknown
  variant text,
  verified_on date not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists manual_competitors_product_idx on public.manual_competitors (hhc_product_id);

alter table public.pricing_rules enable row level security;
alter table public.manual_competitors enable row level security;
revoke all on public.pricing_rules, public.manual_competitors from anon, authenticated, public;
grant all on public.pricing_rules, public.manual_competitors to service_role;

alter table public.smart_pricing enable row level security;
alter table public.market_listings enable row level security;
alter table public.price_history enable row level security;
alter table public.pricing_jobs enable row level security;
alter table public.pricing_usage enable row level security;
revoke all on public.smart_pricing, public.market_listings, public.price_history, public.pricing_jobs, public.pricing_usage from anon, authenticated, public;
grant all on public.smart_pricing, public.market_listings, public.price_history, public.pricing_jobs, public.pricing_usage to service_role;

notify pgrst, 'reload schema';

do $$
declare t text;
begin
  if to_regclass('public.admin_users') is null or to_regclass('public.product_overrides') is null
    then raise exception 'validation: apply the admin dashboard migration first'; end if;
  foreach t in array array['smart_pricing','market_listings','price_history','pricing_jobs','pricing_usage','pricing_rules','manual_competitors'] loop
    if to_regclass('public.' || t) is null then raise exception 'validation: % missing', t; end if;
    if not exists (select 1 from pg_class where oid = ('public.' || t)::regclass and relrowsecurity) then raise exception 'validation: RLS off on %', t; end if;
    if exists (select 1 from information_schema.role_table_grants where table_schema='public' and table_name=t and grantee in ('anon','authenticated','PUBLIC'))
      then raise exception 'validation: customer roles must not access %', t; end if;
    if not has_table_privilege('service_role', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'validation: service_role cannot use %', t; end if;
  end loop;
end $$;

commit;
