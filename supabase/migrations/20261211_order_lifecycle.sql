-- Order lifecycle: supplier fulfilment status, tracking, shipments, status history, cancellation requests.
-- Additive and backward compatible: only adds nullable/defaulted columns, new tables, one trigger and
-- one lease helper. Existing orders, RLS, request ids, payload hashes and terms columns are untouched.
-- `status` stays the SUBMISSION state; `fulfillment_status` is the supplier-side state.
-- Child tables take whatever type public.orders.id already has. Apply BEFORE deploying the backend and
-- frontend that read these columns. Safe to re-run.
begin;

alter table public.orders
  add column if not exists tracking_number text,
  add column if not exists courier_name text,
  add column if not exists fulfillment_status text,
  add column if not exists supplier_status_text text,
  add column if not exists supplier_shipment_status_text text,
  add column if not exists last_synced_at timestamptz,
  add column if not exists next_sync_at timestamptz,
  add column if not exists sync_attempts integer not null default 0,
  add column if not exists cancellation_status text,
  add column if not exists cancellation_reason text,
  add column if not exists cancellation_requested_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_fulfillment_status_check') then
    alter table public.orders add constraint orders_fulfillment_status_check
      check (fulfillment_status is null or fulfillment_status in
        ('placed','verification_pending','confirmed','processing','shipped','out_for_delivery','delivered','cancelled','returned')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_cancellation_status_check') then
    alter table public.orders add constraint orders_cancellation_status_check
      check (cancellation_status is null or cancellation_status in ('requested','rejected','completed')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_cancellation_reason_len') then
    alter table public.orders add constraint orders_cancellation_reason_len
      check (cancellation_reason is null or char_length(cancellation_reason) <= 500) not valid;
  end if;
end $$;

create index if not exists orders_active_sync_idx
  on public.orders (next_sync_at)
  where hhc_order_id is not null and (fulfillment_status is null or fulfillment_status not in ('delivered','cancelled','returned'));

-- Customers must never write supplier/tracking/cancellation fields. The backend (service role) and
-- direct SQL are allowed; any signed-in customer session is rejected.
create or replace function public.orders_protect_lifecycle()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      if new.fulfillment_status is not null or new.tracking_number is not null or new.courier_name is not null
         or new.cancellation_status is not null or new.supplier_status_text is not null then
        raise exception 'lifecycle fields are read-only';
      end if;
    elsif (new.fulfillment_status, new.tracking_number, new.courier_name, new.supplier_status_text,
           new.supplier_shipment_status_text, new.last_synced_at, new.next_sync_at, new.sync_attempts,
           new.cancellation_status, new.cancellation_reason, new.cancellation_requested_at)
          is distinct from
          (old.fulfillment_status, old.tracking_number, old.courier_name, old.supplier_status_text,
           old.supplier_shipment_status_text, old.last_synced_at, old.next_sync_at, old.sync_attempts,
           old.cancellation_status, old.cancellation_reason, old.cancellation_requested_at) then
      raise exception 'lifecycle fields are read-only';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists orders_protect_lifecycle_trg on public.orders;
create trigger orders_protect_lifecycle_trg
  before insert or update on public.orders
  for each row execute function public.orders_protect_lifecycle();

-- History and shipments: order_id copies the real type of orders.id (uuid or bigint).
do $$
declare idtype text;
begin
  select format_type(a.atttypid, a.atttypmod) into idtype
  from pg_attribute a where a.attrelid = 'public.orders'::regclass and a.attname = 'id';

  execute format($f$create table if not exists public.order_status_history (
    id uuid primary key default gen_random_uuid(),
    order_id %s not null references public.orders(id) on delete cascade,
    source text not null check (source in ('system','customer','supplier_sync')),
    from_status text,
    to_status text not null,
    supplier_status_text text,
    note text,
    created_at timestamptz not null default now()
  )$f$, idtype);

  execute format($f$create table if not exists public.order_shipments (
    id uuid primary key default gen_random_uuid(),
    order_id %s not null references public.orders(id) on delete cascade,
    courier_name text,
    tracking_number text,
    tracking_url text,
    status_text text,
    updated_at timestamptz not null default now()
  )$f$, idtype);
end $$;

create index if not exists order_status_history_order_idx on public.order_status_history (order_id, created_at);
create index if not exists order_shipments_order_idx on public.order_shipments (order_id);

alter table public.order_status_history enable row level security;
alter table public.order_shipments enable row level security;

drop policy if exists order_status_history_select_own on public.order_status_history;
create policy order_status_history_select_own on public.order_status_history for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

drop policy if exists order_shipments_select_own on public.order_shipments;
create policy order_shipments_select_own on public.order_shipments for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

revoke all on public.order_status_history, public.order_shipments from anon, authenticated, public;
grant select on public.order_status_history, public.order_shipments to authenticated;

-- Single-flight lease so two backend processes never run the sync job at once.
create table if not exists public.job_leases (name text primary key, locked_until timestamptz not null);
alter table public.job_leases enable row level security;
revoke all on public.job_leases from anon, authenticated, public;

create or replace function public.acquire_job_lease(p_name text, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  insert into public.job_leases (name, locked_until) values (p_name, now() + make_interval(secs => p_seconds))
  on conflict (name) do update set locked_until = excluded.locked_until
    where public.job_leases.locked_until < now();
  get diagnostics v = row_count;
  return v > 0;
end $$;

create or replace function public.release_job_lease(p_name text)
returns void language sql security definer set search_path = '' as $$
  update public.job_leases set locked_until = now() where name = p_name;
$$;

revoke all on function public.acquire_job_lease(text, integer), public.release_job_lease(text) from public, anon, authenticated;
grant execute on function public.acquire_job_lease(text, integer), public.release_job_lease(text) to service_role;

commit;
