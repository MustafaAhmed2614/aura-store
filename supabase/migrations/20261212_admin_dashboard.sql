-- Admin dashboard: admin membership, product overrides, notifications, audit log, settings and
-- immutable order-time cost snapshots. Additive and backward compatible: only new tables, nullable /
-- defaulted columns and one extra protective trigger. Existing orders, customer RLS, request ids,
-- payload hashes, terms columns and lifecycle sync are untouched.
-- Apply BEFORE deploying the backend/frontend that use it. Safe to re-run. NOT applied automatically.
-- It authorizes NOBODY: run supabase/manual/authorize_admin.sql yourself for your own user id.
begin;
-- Fail fast instead of queueing behind (and blocking) live checkout traffic; retry if it trips.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
-- Row-count guard for the validation block below.
create temp table _admin_pre on commit drop as select count(*)::bigint as n from public.orders;

-- ---------------------------------------------------------------- admin membership (default deny)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  disabled boolean not null default false,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by text
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);

-- hhc_product_id is the supplier's product id. NULL columns mean "inherit the default".
create table if not exists public.product_overrides (
  hhc_product_id bigint primary key,
  hidden boolean,
  custom_price numeric(12,2) check (custom_price is null or (custom_price > 0 and custom_price < 10000000)),
  custom_category text check (custom_category is null or char_length(custom_category) between 1 and 80),
  source text not null default 'admin' check (source in ('admin', 'legacy')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('new_order', 'cancellation_request', 'uncertain_submission', 'supplier_status')),
  dedupe_key text not null unique,
  title text not null,
  body text,
  order_id text,
  created_at timestamptz not null default now()
);
create index if not exists admin_notifications_created_idx on public.admin_notifications (created_at desc);

create table if not exists public.admin_notification_reads (
  admin_id uuid not null,
  notification_id uuid not null references public.admin_notifications(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (admin_id, notification_id)
);

create table if not exists public.admin_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Seed the overrides that used to be hard-coded in the storefront and backend. Same values, so
-- behaviour does not change. `source = legacy` rows can be edited or reset like any other.
insert into public.product_overrides (hhc_product_id, hidden, custom_price, custom_category, source) values
  (3771851, true, null, null, 'legacy'),
  (3771885, true, null, null, 'legacy'),
  (3771871, true, null, null, 'legacy'),
  (3771721, true, null, null, 'legacy'),
  (186, null, 1450, 'Health & Personal Care', 'legacy'),
  (996, null, 1890, 'Electronics & Gadgets', 'legacy')
on conflict (hhc_product_id) do nothing;

-- ---------------------------------------------------------------- orders: additive columns
alter table public.orders
  add column if not exists is_test boolean not null default false,
  add column if not exists cost_snapshot jsonb,
  add column if not exists supplier_charge_total numeric(12,2),
  add column if not exists cost_snapshot_at timestamptz,
  add column if not exists cancellation_admin_note text,
  add column if not exists cod_settled_amount numeric(12,2),
  add column if not exists cod_settled_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_admin_note_len') then
    alter table public.orders add constraint orders_admin_note_len
      check (cancellation_admin_note is null or char_length(cancellation_admin_note) <= 1000) not valid;
  end if;
end $$;

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_hhc_order_id_idx on public.orders (hhc_order_id) where hhc_order_id is not null;

-- The admin history needs its own source value. Replace the check constraint only if it exists.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.order_status_history'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%supplier_sync%' loop
    execute format('alter table public.order_status_history drop constraint %I', c);
  end loop;
  alter table public.order_status_history add constraint order_status_history_source_check
    check (source in ('system', 'customer', 'supplier_sync', 'admin'));
end $$;

-- Customers (any signed-in session) can never write financial, supplier, admin or test fields.
-- The backend (service role) and direct SQL are unaffected.
create or replace function public.orders_protect_admin_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      if new.is_test or new.cost_snapshot is not null or new.supplier_charge_total is not null
         or new.cancellation_admin_note is not null or new.cod_settled_amount is not null
         or new.cod_settled_at is not null or new.hhc_order_id is not null or new.total_amount is not null then
        raise exception 'protected order fields are read-only';
      end if;
    elsif (new.is_test, new.cost_snapshot, new.supplier_charge_total, new.cost_snapshot_at,
           new.cancellation_admin_note, new.cod_settled_amount, new.cod_settled_at,
           new.hhc_order_id, new.total_amount, new.status, new.payload_hash)
          is distinct from
          (old.is_test, old.cost_snapshot, old.supplier_charge_total, old.cost_snapshot_at,
           old.cancellation_admin_note, old.cod_settled_amount, old.cod_settled_at,
           old.hhc_order_id, old.total_amount, old.status, old.payload_hash) then
      raise exception 'protected order fields are read-only';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists orders_protect_admin_fields_trg on public.orders;
create trigger orders_protect_admin_fields_trg
  before insert or update on public.orders
  for each row execute function public.orders_protect_admin_fields();

-- ---------------------------------------------------------------- lock everything down
-- RLS on with NO policies and no grants: only the backend's service role can touch these tables.
alter table public.admin_users enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.product_overrides enable row level security;
alter table public.admin_notifications enable row level security;
alter table public.admin_notification_reads enable row level security;
alter table public.admin_settings enable row level security;

revoke all on public.admin_users, public.admin_audit_logs, public.product_overrides,
  public.admin_notifications, public.admin_notification_reads, public.admin_settings
  from anon, authenticated, public;

-- Newer Supabase projects no longer auto-grant new tables to service_role, so grant explicitly
-- (the backend is the only intended reader/writer). Idempotent and harmless on older projects.
grant all on public.admin_users, public.admin_audit_logs, public.product_overrides,
  public.admin_notifications, public.admin_notification_reads, public.admin_settings to service_role;

-- PostgREST caches the schema; make it pick up the new tables and columns immediately.
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- validate BEFORE commit
-- Any failure raises, and the whole migration rolls back (nothing is left half-applied).
do $$
declare bad text; pre bigint; post bigint;
  new_tables text[] := array['admin_users','admin_audit_logs','product_overrides','admin_notifications','admin_notification_reads','admin_settings'];
begin
  select n into pre from _admin_pre;
  select count(*) into post from public.orders;
  if pre <> post then raise exception 'validation: orders row count changed (% -> %)', pre, post; end if;

  select string_agg(t, ', ') into bad from unnest(new_tables) t where to_regclass('public.' || t) is null;
  if bad is not null then raise exception 'validation: missing tables %', bad; end if;

  select string_agg(c, ', ') into bad
    from unnest(array['is_test','cost_snapshot','supplier_charge_total','cost_snapshot_at','cancellation_admin_note','cod_settled_amount','cod_settled_at']) c
    where not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name=c);
  if bad is not null then raise exception 'validation: missing orders columns %', bad; end if;

  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname = any(new_tables) and not relrowsecurity)
    then raise exception 'validation: RLS not enabled on every new table'; end if;

  if exists (select 1 from information_schema.role_table_grants
             where table_schema='public' and table_name = any(new_tables) and grantee in ('anon','authenticated','PUBLIC'))
    then raise exception 'validation: customer roles must have no access to admin tables'; end if;

  if not has_table_privilege('service_role', 'public.admin_users', 'SELECT,INSERT,UPDATE')
    then raise exception 'validation: service_role cannot use admin tables'; end if;

  if not exists (select 1 from pg_trigger where tgrelid='public.orders'::regclass and tgname='orders_protect_admin_fields_trg')
    then raise exception 'validation: protective trigger missing'; end if;

  if not exists (select 1 from pg_trigger where tgrelid='public.orders'::regclass and tgname='orders_protect_lifecycle_trg')
    then raise exception 'validation: existing lifecycle trigger was lost'; end if;

  if (select count(*) from public.product_overrides where hhc_product_id in (3771851,3771885,3771871,3771721,186,996)) < 6
    then raise exception 'validation: legacy overrides not seeded'; end if;

  if not exists (select 1 from pg_constraint where conrelid='public.order_status_history'::regclass and conname='order_status_history_source_check')
    then raise exception 'validation: history source constraint missing'; end if;
end $$;

commit;
