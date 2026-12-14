# Marketplace release checklist

No production migration, worker setup, provider test, invitation or marketplace activation is authorized by this document alone. Review the concrete SQL and source revision first.

## Database order (all before the full marketplace application release)

1. PR 0: admin_profile_authorization (production history may use 20261212121350).
2. PR 1: 20261212121609_supplier_booking_privacy.sql. Archives legacy raw request rows, cancels legacy requests, clears old notes/payments, forces marketplace_enabled OFF.
3. 20261212125835_shared_departures.sql.
4. 20261212125956_supplier_accounts.sql.
5. 20261212130146_supplier_publication.sql.
6. 20261212130341_supplier_fulfilment.sql.
7. 20261212131059_supplier_admin_workflows.sql.
8. 20261212131849_supplier_worker_and_uploads.sql.
9. 20261212142224_supplier_admin_support.sql.

Before applying: compare exact repository migrations with production history; verify existing requests to be cancelled by count (never export guest details); confirm active owner access. Review default document types and supplier terms. Do not change production rows outside the approved migrations.

After applying: verify new tables have RLS, no anon write grants, no public access to NET/revisions/documents/invite hashes, and execute rights are limited to the stated roles. Verify marketplace_enabled is the JSON boolean false and marketplace_runtime_ready() returns true. Confirm owner login and non-admin denial. Keep the flag OFF through deploy verification.

## Worker/provider setup

The existing once-daily Vercel cron is insufficient for this feature. The final migration schedules a five-minute pg_cron job only when pg_cron is available. It runs deadlines directly and calls the dedicated worker only when the encrypted Vault secret is configured. It exits while the marketplace is OFF. No paid plan change is included.

- Verify pg_cron, pg_net and Vault availability and cron execution permissions on the intended Supabase project.
- Production builds configure the existing application CRON_SECRET in Vault through the service-only marketplace_configure_worker RPC, within Vercel’s production environment. Non-production builds skip this step; configuration failure prevents release. Owners can also use Configure secure notification worker at /admin/marketplace while the flag is OFF. No value is downloaded, displayed, committed, placed in a URL/terminal argument, or logged. The owner explicitly approved this Vercel-to-Supabase Vault transfer on 12 December 2026.
- Verify the five-minute job exists and its latest run succeeds. Verify the authenticated worker endpoint and denied anonymous access.
- Supplier WhatsApp uses approved Twilio Content templates TWILIO_SUPPLIER_TEMPLATE_EN / TWILIO_SUPPLIER_TEMPLATE_AR with variable 1 = short safe notice and portal URL. Email fallback uses the configured sender with no BCC. Template/provider setup and receipt require separate verification.
- Public Supabase sign-up OFF, email confirmation ON, secure email changes ON, no unused OAuth providers.

## Admin onboarding links and support access

The admin marketplace dashboard creates recipient-bound onboarding links and can send the existing link directly by email, or copy/share it through email/WhatsApp. Direct sending rechecks the live approval permission, invitation hash, expiry/revocation/redemption and stored recipient; it uses no BCC. The UI distinguishes provider acceptance from confirmed delivery. No real onboarding email has been sent during implementation.

Owners and managers with marketplace_approve can open a selected supplier's business setup or bookings with a required support reason. This issues a 30-minute, HttpOnly, SameSite=Strict capability bound to their existing authenticated admin identity and one supplier. No supplier password, Auth session or permanent membership is created. The SQL allowlist rechecks the active admin role/permission, account status, scope and expiry on every action. Reads and mutations are audited under the real admin ID; the support banner provides an explicit end/return action. Expiry, permission removal, suspension, revocation or switching to a new support session denies subsequent access.

Admin assistance can save business details, upload verified private documents/photos, edit trip drafts, manage approved capacity/departures and answer booking requests. It cannot attest supplier terms acceptance, change team identities or verify a supplier phone. The supplier completes those identity/consent steps through their own onboarding link. The admin assistance path never approves/publishes its own drafts or bypasses account/document/capacity review; costs remain snapshotted.

Pilot checks: create/send/copy a link; verify named-recipient redemption and actual receipt; open account assistance; save a profile and private document; inspect masked bookings and respond; end support and retain admin login. Verify A/B isolation, lower-role denial, expiry, suspension, revoked permission, API origin/CSRF protection and EN/AR at 320/390px. Support session hashes and private upload paths must not enter public logs or PR text.

## Application and pilot

- Confirm exact Git SHA, remote push, terminal Vercel production READY and production alias.
- With flag OFF: supplier pages/APIs return 404, no supplier events/messages run, existing bookings remain usable and old supplier links remain invalid.
- Authenticated admin marketplace screen is available at /admin/marketplace; it reports disabled until the pilot is enabled.
- One supplier pilot only after explicit approval: invite -> verified join -> onboarding -> document review -> approved resource/capacity -> revision -> finance price approval -> publication -> synthetic guest booking -> supplier acceptance -> masked manifest, in EN and AR.
- Verify supplier A/B, staff/guide, pending/suspended, wrong/expired/reused/revoked invites, CSRF and old links.
- Check 320/375/390px with LTR/RTL, 44px controls, Western numerals and Cairo time. Test an iPhone as well as desktop Chrome.
- Verify actual supplier email/WhatsApp and office alert receipts; provider acceptance is distinct from delivery. Verify decline, timeout, two-hour escalation, closure and document expiry. Guest bookings stay awaiting ops resolution until explicitly handled.
- Only after all gates pass, approve enabling marketplace_enabled. Rollback: switch OFF, retain privacy migration and archives; do not restore raw legacy sharing.

## Privacy and retention copy to approve

Provider disclosure: "To arrange your booked service, we share your first name and last initial, participant counts, pickup hotel and time, service details and necessary structured assistance requirements with the assigned provider. We do not share your phone, email, payment details, passport details or private booking notes through the supplier portal."

Proposed supplier-document retention: retain verification documents while the supplier relationship is active, then for 90 days after closure unless a specific legal or dispute hold requires longer. This is a proposed business policy for owner approval; automatic deletion of existing documents is not included. Raw legacy supplier snapshots are restricted to active owners and erased with the corresponding request.

## Read-only production preflight (12 December 2026)

The intended project has PR 0 admin_profile_authorization recorded as 20261212121350. The privacy/archive migration and marketplace tables are absent. The rollout setting is absent, which the application treats as OFF. One active owner exists. There are two legacy supplier requests, both open; the approved privacy migration will archive and cancel those two requests. No row contents were exported and no production data was changed.

## Local validation and limits

The integration uses the exact lockfile dependencies, including Next.js 16.4.6. Unit/database tests replay all migrations in synthetic PostgreSQL (PGlite). Browser tests run the actual built Next.js routes and UI in Chrome, backed by the real migration SQL and synthetic Auth/Storage/email transports. This exercises contracts without real provider traffic or production writes; it does not prove live Supabase Auth/Storage behavior, cross-session PostgreSQL contention, Twilio template approval, email/WhatsApp receipt or iPhone compatibility. Those remain pilot gates.

Public PR 30 has been updated and marked ready only with the owner's explicit approval. Its source is unchanged. The remaining implementation is isolated from the shared checkout. New public publication and production release require their own concrete review/approval.

Final local gates: 154 unit/database test files and 1,295 tests pass. Production build and TypeScript pass. ESLint has zero errors and four existing navigation warnings. Both EN/AR synthetic browser flows pass, including document direction, no horizontal overflow at 320/375/390px and visible controls at least 44px. Screenshots are in output/playwright/marketplace-*-375.png and marketplace-onboarding-*-375.png. A changed-file credential-pattern scan found no hard-coded credentials.

Admin assistance browser verification also passes: dashboard link creation and synthetic direct email, business profile assistance without supplier terms acceptance, verified private document upload, EN/AR at 320/390px, and explicit exit back to the still-authenticated admin dashboard. Evidence: output/playwright/marketplace-admin-support-{en,ar}-390.png. Security regression tests cover cross-supplier replies, immutable costs, short-lived/session-owner binding, role and permission removal, suspension, OFF behavior, blocked non-allowlisted/team actions, CSRF-protected privacy-stripped exit, and named-recipient/no-BCC email delivery.

## Owner-approved activation and public partner applications

On 12 December 2026 the owner explicitly requested activation on their behalf and a Become a partner footer entry. Public signup was disabled through a narrow Auth configuration update; email confirmations and secure email changes were already enabled. Only email sign-in is enabled. The public application page collects business contact details, not credentials or identity documents. Submitting it creates only a private pending application, with shared spam limits and no automatic user, invitation, approval or notification.

Apply partner_applications before deploying its UI. The admin marketplace includes a private application review queue for marketplace reviewers, even while access is OFF. Approval is idempotent and creates a pending business account; the admin then creates and explicitly shares/sends the recipient-bound onboarding link. No public self-registration, automatic supplier approval or price publication is added.

Apply marketplace_activation only after verifying the live Auth restrictions, private schema and configured five-minute worker. This migration enables invitation-only supplier access; it does not create users, inventory or notifications. The first real supplier still completes verified onboarding and document/business review before selling. Actual provider receipt and iPhone validation remain operational pilot checks. Rollback disables the flag and retains private applications and privacy archives.

## Supplier self-signup

On 13 December 2026 the owner asked for suppliers to create accounts simply but safely. This replaces the application queue and the invitation-only rule for owners; Supabase public signup stays disabled.

- /become-a-partner collects business details and terms, then emails a six-digit code (15 minutes, five attempts, hashed, rate limited). No Auth user or supplier exists until the code is proven.
- The new business is pending and its suppliers row inactive. Bookings, departures, guest data and publication stay behind marketplace_private.approved(). Database triggers also refuse booking assignments and dispatch requests until an admin approves.
- Staff and suspended addresses cannot register. A returning owner is signed in, and an invited or previously approved applicant joins the prepared business, so no duplicates are created.
- Operations is emailed when an account is created and when every required document is uploaded. Suppliers are emailed on approval or when changes are needed.

Apply supplier_self_signup before deploying this code. Rollback: set marketplace_enabled to false; signup then reports that it is unavailable.

## Self-signup release review (14 December 2026)

The release candidate includes phone-format duplicate checks after email proof, reuse of a uniquely matched existing business under the verified email, duplicate warnings for authorized reviewers, and protection against inviting an owner email into a second business. Supplier signup completion takes its shared advisory lock before locking signup rows, so concurrent completions cannot form an inverted row/advisory-lock cycle. Existing production supplier accounts are preserved; `self_registered` defaults to false for them.

Apply `20261213093000_supplier_self_signup.sql` before deploying the self-signup UI. Verify the signup table has RLS and no anon/authenticated access, and all signup completion/proof functions are service-role-only. Public Supabase signup stays disabled. Validate both EN/AR footer -> email proof -> pending setup -> private documents -> admin review workflows with synthetic providers; actual inbox receipt is verified separately for a named supplier. No test signup is sent to a real inbox during release checks.
