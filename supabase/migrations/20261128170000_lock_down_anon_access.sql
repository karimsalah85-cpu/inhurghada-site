-- Security hardening: the public (anon) API role must not write to any table.
--
-- 1. The baseline "Visitors can create bookings" policy let anyone holding the
--    publishable key (it ships in every page's JavaScript) insert rows straight
--    into public.bookings through /rest/v1/bookings with any amount, status,
--    payment_status, referral or commission fields, skipping the server's price
--    calculation, validation and rate limits. Real bookings are created only by
--    /api/bookings through the service role (reserve_booking_with_referral), so
--    the policy is unused and is dropped.
--
-- 2. Defence in depth: anon keeps Supabase's default table grants, which RLS alone
--    currently neutralises. Revoke them so a future table created without RLS, or a
--    policy mistake, cannot expose data or accept writes from the public. The only
--    public reads the site relies on are the three published-media tables, which
--    keep SELECT (their RLS policies still limit rows to publishable assets).

drop policy if exists "Visitors can create bookings" on public.bookings;

do $$
declare
  rel record;
begin
  for rel in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f')
  loop
    if rel.relname in ('media_assets', 'media_asset_localizations', 'media_usages') then
      execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from anon', rel.relname);
    else
      execute format('revoke all on table public.%I from anon', rel.relname);
    end if;
  end loop;
end $$;

-- anon never calls a sequence directly either.
revoke all on all sequences in schema public from anon;
