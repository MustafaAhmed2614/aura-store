-- MANUAL, run by you in the Supabase SQL editor. Nothing authorizes an admin automatically.
-- 1) Find your user id (Dashboard > Authentication > Users, or):
--      select id, email from auth.users where email = 'YOUR-LOGIN-EMAIL';
-- 2) Authorize exactly that uuid:
insert into public.admin_users (user_id, role, created_by)
values ('00000000-0000-0000-0000-000000000000', 'owner', 'manual sql')   -- <- replace the uuid
on conflict (user_id) do update set role = excluded.role, disabled = false;

-- Revoke / disable later:
--   update public.admin_users set disabled = true where user_id = '<uuid>';
--   delete from public.admin_users where user_id = '<uuid>';
