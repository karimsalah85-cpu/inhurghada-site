-- Owner requested activation on 12 December 2026. Apply only after public
-- Auth signup is disabled, email confirmations/secure changes are enabled,
-- the private schema is verified, and the five-minute worker is configured.
-- This enables invitation-only onboarding. No provider is approved and no
-- inventory, user, guest booking or notification is created by activation.
begin;
update public.site_settings set value='true'::jsonb,public=false where key='marketplace_enabled';
commit;
