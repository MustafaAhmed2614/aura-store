-- Records which policy version a customer accepted at checkout and when (server time).
-- Additive and non-destructive: only adds nullable columns to public.orders. Existing rows,
-- policies, triggers and the checkout payload hash are untouched; old orders keep NULLs.
-- Apply BEFORE deploying the backend that writes these columns. Safe to re-run.
begin;

alter table public.orders
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz;

comment on column public.orders.terms_version is 'Policy version accepted at checkout (written by the backend).';
comment on column public.orders.terms_accepted_at is 'Server-generated UTC time of acceptance (written by the backend).';

commit;
