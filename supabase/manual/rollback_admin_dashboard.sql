-- ROLLBACK for 20261212_admin_dashboard.sql. Run only if you need to undo it. One transaction.
-- WARNING (data loss): this drops the admin tables and the new orders columns, i.e. admin audit logs,
-- notifications, product overrides, order cost snapshots, test flags and recorded COD settlements.
-- Export those first if you want to keep them. Existing orders, customer RLS, request ids, payload
-- hashes, terms and lifecycle columns/triggers are NOT touched.
-- Lighter alternative that keeps all data and just disables the admin API: take the backend/frontend
-- back to the previous deploy. The new database objects are inert without the new code.
begin;
set local lock_timeout = '5s';

drop trigger if exists orders_protect_admin_fields_trg on public.orders;
drop function if exists public.orders_protect_admin_fields();

alter table public.orders
  drop constraint if exists orders_admin_note_len,
  drop column if exists is_test,
  drop column if exists cost_snapshot,
  drop column if exists supplier_charge_total,
  drop column if exists cost_snapshot_at,
  drop column if exists cancellation_admin_note,
  drop column if exists cod_settled_amount,
  drop column if exists cod_settled_at;

drop index if exists public.orders_created_at_idx;
drop index if exists public.orders_hhc_order_id_idx;

-- Restore the original history source rule (rows written by admins are relabelled first).
update public.order_status_history set source = 'system' where source = 'admin';
alter table public.order_status_history drop constraint if exists order_status_history_source_check;
alter table public.order_status_history add constraint order_status_history_source_check
  check (source in ('system', 'customer', 'supplier_sync'));

drop table if exists public.admin_notification_reads;
drop table if exists public.admin_notifications;
drop table if exists public.admin_audit_logs;
drop table if exists public.admin_settings;
drop table if exists public.product_overrides;
drop table if exists public.admin_users;

notify pgrst, 'reload schema';

do $$ begin
  if to_regclass('public.admin_users') is not null or exists (
    select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='is_test')
  then raise exception 'rollback validation failed'; end if;
  if not exists (select 1 from pg_trigger where tgrelid='public.orders'::regclass and tgname='orders_protect_lifecycle_trg')
  then raise exception 'rollback validation: lifecycle trigger missing'; end if;
end $$;
commit;
