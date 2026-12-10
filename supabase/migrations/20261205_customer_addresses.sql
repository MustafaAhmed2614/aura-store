-- Saved delivery addresses for registered customers.
-- Run manually in the Supabase SQL Editor. Touches only the new table and
-- functions; it does not alter orders, auth tables or any existing data.

begin;

create table if not exists public.customer_addresses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid()
              references auth.users (id) on delete cascade,
  label       text not null default 'Home'
              check (label in ('Home', 'Office', 'Other')),
  full_name   text not null check (char_length(btrim(full_name)) between 1 and 120),
  phone       text not null check (char_length(btrim(phone)) between 5 and 30),
  city_id     text not null check (char_length(btrim(city_id)) between 1 and 50), -- exact HHC destination city id
  city_name   text not null check (char_length(btrim(city_name)) between 1 and 120),
  address     text not null check (char_length(btrim(address)) between 1 and 500),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists customer_addresses_user_created_idx
  on public.customer_addresses (user_id, created_at desc);

-- At most one default address per customer.
create unique index if not exists customer_addresses_one_default_idx
  on public.customer_addresses (user_id) where is_default;

-- Keep updated_at fresh and make ownership immutable.
create or replace function public.customer_addresses_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists customer_addresses_guard_trg on public.customer_addresses;
create trigger customer_addresses_guard_trg
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_guard();

-- Invariant, checked at commit: a customer with any saved address has exactly
-- one default (the unique index above already forbids more than one).
create or replace function public.customer_addresses_check_default()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
begin
  if exists (select 1 from public.customer_addresses where user_id = v_user)
     and not exists (select 1 from public.customer_addresses where user_id = v_user and is_default) then
    raise exception 'A customer with saved addresses must have a default address';
  end if;
  return null;
end;
$$;

drop trigger if exists customer_addresses_default_trg on public.customer_addresses;
create constraint trigger customer_addresses_default_trg
  after insert or update or delete on public.customer_addresses
  deferrable initially deferred
  for each row execute function public.customer_addresses_check_default();

-- Row Level Security: customers can only ever see their own rows.
alter table public.customer_addresses enable row level security;

drop policy if exists "addresses_select_own" on public.customer_addresses;
drop policy if exists "addresses_insert_own" on public.customer_addresses;
drop policy if exists "addresses_update_own" on public.customer_addresses;
drop policy if exists "addresses_delete_own" on public.customer_addresses;

create policy "addresses_select_own" on public.customer_addresses
  for select to authenticated using (user_id = auth.uid());
-- Defence in depth only: customers hold no INSERT/UPDATE/DELETE privilege.
create policy "addresses_insert_own" on public.customer_addresses
  for insert to authenticated with check (user_id = auth.uid());
create policy "addresses_update_own" on public.customer_addresses
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "addresses_delete_own" on public.customer_addresses
  for delete to authenticated using (user_id = auth.uid());

-- Reads are direct; every write must go through the functions below so the
-- default-address rules cannot be bypassed.
revoke all on public.customer_addresses from anon, authenticated, public;
grant select on public.customer_addresses to authenticated;

-- Write functions: SECURITY DEFINER with an empty search_path (everything is
-- schema-qualified), explicit auth.uid() ownership checks, and a per-user
-- advisory transaction lock so concurrent calls for one customer serialize.

create or replace function public.save_customer_address(
  p_id uuid,
  p_label text,
  p_full_name text,
  p_phone text,
  p_city_id text,
  p_city_name text,
  p_address text,
  p_make_default boolean default false
)
returns public.customer_addresses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.customer_addresses;
  v_make_default boolean := coalesce(p_make_default, false);
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('customer_addresses:' || v_uid::text, 0));

  if p_id is null then
    if not exists (select 1 from public.customer_addresses where user_id = v_uid) then
      v_make_default := true;
    end if;
    if v_make_default then
      update public.customer_addresses set is_default = false
       where user_id = v_uid and is_default;
    end if;
    insert into public.customer_addresses
      (user_id, label, full_name, phone, city_id, city_name, address, is_default)
    values
      (v_uid, p_label, btrim(p_full_name), btrim(p_phone), btrim(p_city_id),
       btrim(p_city_name), btrim(p_address), v_make_default)
    returning * into v_row;
  else
    if not exists (select 1 from public.customer_addresses where id = p_id and user_id = v_uid) then
      raise exception 'Address not found';
    end if;
    if v_make_default then
      update public.customer_addresses set is_default = false
       where user_id = v_uid and is_default and id <> p_id;
    end if;
    update public.customer_addresses
       set label = p_label,
           full_name = btrim(p_full_name),
           phone = btrim(p_phone),
           city_id = btrim(p_city_id),
           city_name = btrim(p_city_name),
           address = btrim(p_address),
           is_default = case when v_make_default then true else is_default end
     where id = p_id and user_id = v_uid
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.set_default_customer_address(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('customer_addresses:' || v_uid::text, 0));

  if not exists (select 1 from public.customer_addresses where id = p_id and user_id = v_uid) then
    raise exception 'Address not found';
  end if;
  update public.customer_addresses set is_default = false
   where user_id = v_uid and is_default and id <> p_id;
  update public.customer_addresses set is_default = true
   where id = p_id and user_id = v_uid;
end;
$$;

-- Deleting the default promotes the most recent remaining address.
create or replace function public.delete_customer_address(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_was_default boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('customer_addresses:' || v_uid::text, 0));

  delete from public.customer_addresses
   where id = p_id and user_id = v_uid
  returning is_default into v_was_default;
  if not found then
    raise exception 'Address not found';
  end if;

  if v_was_default then
    update public.customer_addresses set is_default = true
     where id = (select id from public.customer_addresses
                  where user_id = v_uid order by created_at desc, id desc limit 1);
  end if;
end;
$$;

revoke all on function public.save_customer_address(uuid, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.set_default_customer_address(uuid) from public, anon;
revoke all on function public.delete_customer_address(uuid) from public, anon;
grant execute on function public.save_customer_address(uuid, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.set_default_customer_address(uuid) to authenticated;
grant execute on function public.delete_customer_address(uuid) to authenticated;

commit;
