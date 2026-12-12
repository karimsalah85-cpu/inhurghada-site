Legacy supplier links, manifests and templates exposed guest contact and payment details. This standalone hotfix routes sharing through one SQL masking projection and a strict SupplierBookingView, replaces permanent supplier links with hashed revocable tokens capped at 72 hours, and archives original snapshots for owners only.

The source inventory, release order and rollback procedure are in docs/security/supplier-privacy-pr1.md. Anonymous tickets and waivers are masked. External supplier finance exports and sends are paused server-side; internal finance records remain available.

Before deployment, approve and apply 20261212121609_supplier_booking_privacy.sql after the PR 0 admin-authorization migration. It archives original rows, cancels old requests, masks snapshots, clears old payment/note fields and forces marketplace_enabled OFF. Operations must handle outstanding requests manually. Keep the flag OFF and retain the privacy migration on rollback.

Frozen head 4d1a80d3 passed 1,269 tests, lint, TypeScript and the production build in the prior review session. GitHub Quality gates run 48976070058 succeeded. Its Vercel preview reached READY. Claude's final focused review approved this exact SHA after Chrome checks against a production build and synthetic database, including cookie handoff, CSRF rejection, Arabic replies and mixed manifests.

Production migration, real notification delivery and iPhone/Safari behavior remain unverified. No production migration has been applied for this PR.

Synthetic English/Arabic screenshots are in output/playwright/supplier-privacy-en-375.png and supplier-privacy-ar-375.png. The full marketplace is being prepared separately.
