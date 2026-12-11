-- READ-ONLY pre-flight for 20261212_admin_dashboard.sql. ONE query, ONE result (a single JSON cell).
-- Run in the PRODUCTION SQL editor before the migration. It only reads catalog tables.
select jsonb_pretty(jsonb_build_object(
  -- Types the migration relies on (id uuid|bigint; hhc_order_id text|bigint|integer; total_amount numeric|integer)
  'orders_columns_used', (select coalesce(jsonb_object_agg(column_name, data_type), '{}'::jsonb)
     from information_schema.columns where table_schema = 'public' and table_name = 'orders'
       and column_name in ('id','user_id','status','hhc_order_id','total_amount','payload_hash','request_id')),
  -- Expect [] (anything listed already exists with that name)
  'new_orders_columns_already_present', (select coalesce(jsonb_agg(column_name), '[]'::jsonb)
     from information_schema.columns where table_schema = 'public' and table_name = 'orders'
       and column_name in ('is_test','cost_snapshot','supplier_charge_total','cost_snapshot_at',
                           'cancellation_admin_note','cod_settled_amount','cod_settled_at')),
  -- Expect []
  'new_tables_already_present', (select coalesce(jsonb_agg(table_name), '[]'::jsonb)
     from information_schema.tables where table_schema = 'public'
       and table_name in ('admin_users','admin_audit_logs','product_overrides','admin_notifications',
                          'admin_notification_reads','admin_settings')),
  -- Review: existing triggers on orders
  'orders_triggers', (select coalesce(jsonb_agg(tgname), '[]'::jsonb)
     from pg_trigger where tgrelid = 'public.orders'::regclass and not tgisinternal),
  -- Review: customer write policies the new trigger could interact with
  'orders_policies', (select coalesce(jsonb_agg(jsonb_build_object('name', policyname, 'cmd', cmd, 'roles', roles)), '[]'::jsonb)
     from pg_policies where schemaname = 'public' and tablename = 'orders'),
  -- Expect one constraint mentioning supplier_sync (null if order_status_history is missing)
  'history_source_constraint', (select coalesce(jsonb_agg(pg_get_constraintdef(oid)), '[]'::jsonb)
     from pg_constraint where conrelid = to_regclass('public.order_status_history') and contype = 'c'),
  'order_lifecycle_tables_present', jsonb_build_object(
     'order_status_history', to_regclass('public.order_status_history') is not null,
     'order_shipments', to_regclass('public.order_shipments') is not null,
     'job_leases', to_regclass('public.job_leases') is not null),
  -- Expect true
  'service_role_can_write_orders', has_table_privilege('service_role', 'public.orders', 'INSERT,UPDATE')
)) as preflight;
