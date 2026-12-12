-- PR 0: bootstrap the designated existing owner only when missing, then remove
-- email/JWT-role authorization. Existing profiles and permission mappings stay intact.
-- Apply before deploying the application. No Auth user is created here.
begin;

insert into public.admin_profiles (id, email, role, active)
select u.id, lower(u.email), 'owner', true
from auth.users u
where lower(u.email) = 'info@dailyredsea.com'
on conflict do nothing;

-- Preserve existing rows, but never remove the fallback with no recoverable owner.
do $$
begin
  if exists (
    select 1 from auth.users where lower(email) = 'info@dailyredsea.com'
  ) and not exists (
    select 1 from public.admin_profiles where active and role = 'owner'
  ) then
    raise exception 'An active owner profile is required before removing legacy authorization';
  end if;
end;
$$;

create or replace function public.is_daily_red_sea_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_profiles p
    where p.id = auth.uid() and p.active
  );
$$;

create or replace function public.admin_has_permission(permission_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_profiles p
    where p.id = auth.uid() and p.active
      and (
        p.role = 'owner'
        or exists (
          select 1 from public.admin_role_permissions rp
          where rp.role = p.role and rp.allowed
            and rp.permission = case permission_name
              when 'bookings' then 'edit_bookings'
              when 'reports' then 'view_reports'
              when 'finance' then 'edit_expenses'
              when 'suppliers' then 'edit_suppliers'
              when 'operations' then 'manage_operations'
              when 'content' then 'manage_content'
              when 'settings' then 'manage_settings'
              when 'staff' then 'manage_users'
              else permission_name
            end
        )
      )
  );
$$;

revoke all on function public.is_daily_red_sea_admin() from public, anon;
revoke all on function public.admin_has_permission(text) from public, anon;
grant execute on function public.is_daily_red_sea_admin() to authenticated;
grant execute on function public.admin_has_permission(text) to authenticated;

-- Ownership now comes exclusively from profiles. Staff must not self-promote
-- through direct REST writes, even when legacy authenticated grants exist.
drop policy if exists "Owner manages admin profiles" on public.admin_profiles;
revoke insert, update, delete, truncate, references, trigger
  on public.admin_profiles from public, anon, authenticated;
grant select on public.admin_profiles to authenticated;

drop policy if exists "Owner manages role permissions" on public.admin_role_permissions;
create policy "Owner manages role permissions" on public.admin_role_permissions
  for all to authenticated
  using (exists (
    select 1 from public.admin_profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner'
  ))
  with check (exists (
    select 1 from public.admin_profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner'
  ));

commit;
