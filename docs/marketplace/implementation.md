# Supplier marketplace implementation

Baseline: privacy hotfix 4d1a80d3 (PR 30). Work is isolated on feature/supplier-marketplace. Production and marketplace_enabled remain unchanged.

Implementation order:
1. PR 2: capacity_resources, departures, listing/resource mapping, one transactional reservation synchronizer triggered for all booking inserts/updates/deletes. Resource locks in UUID order serialize shared listings and prevent whole-day/time conflicts. Existing non-marketplace bookings retain their current process; mapped marketplace listings have no implicit capacity. Tests cover shared last seat, rollback, retries, manual writes, cancellation, reinstatement, pax and date changes.
2. PR 3–6: invite-only supplier membership, recipient verification, onboarding, private documents, reviews, revision publication and explicit permissions. Supplier reads use session RPCs and masked booking contracts. Draft media and NET costs remain private.
3. PR 7–9: atomic per-leg requests/NET snapshots, versioned acceptance, ops resolution and durable notification outbox with retries and Cairo scheduling.
4. PR 10: local synthetic EN/AR end-to-end, cross-supplier/security tests and mobile checks, full tests/lint/build, draft PRs and exact release checklist.

Files planned: supabase/migrations/*supplier*.sql and *shared_departures.sql; lib/supplier-data/*; lib/marketplace-*; app/supplier/{login,join,portal}/**; app/api/supplier/**; app/api/admin/marketplace/**; app/admin/marketplace/**; components/supplier/*; components/admin/Marketplace*; eslint.config.mjs; proxy.ts; lib/admin-{auth,nav}.ts; app/api/cron/admin-automation/route.ts; tests/marketplace-*.

Production gates: review exact migrations before applying; marketplace stays OFF until an approved one-supplier pilot. No live test booking, recipient notification, account invitation or activation without the owner's authorization. Auth settings and provider templates require live verification; code alone does not prove delivery.

Implemented contracts:
- All booking writes synchronize shared departures in the booking transaction. Direct authenticated counter/configuration writes are denied. Unmapped bookings retain operations confirmation.
- Supplier and team access comes only from live supplier_users membership. Invite links exchange to HttpOnly cookies and clean URLs, require recipient verification and are revocable/single use. Legacy capability-only links and sends are retired in the full portal.
- Owners use an EN/AR setup wizard. Signed private uploads enforce server paths, 10 MB, quotas and server content verification. Staff can handle bookings and closures; guides see accepted bookings for today only.
- Seven-language revisions and NET prices remain private until review. Publication uses approved selling prices and updates content, prices and trip configuration. Main and extra provider request/finance costs stay tied to their booking snapshots.
- Each required provider has a separate versioned request and private note. Confirmation waits for every required leg. Declines/timeouts keep the guest awaiting operations, with alerts, escalation and released holds at departure.
- Durable queue, post-commit delivery, email fallback, verified phone changes, Cairo-aware next-day manifests and a gated five-minute database worker are implemented. Provider credentials, templates, worker configuration and actual receipts require release verification.

The complete implementation is an integrated validation candidate. The original ordered PR/review workflow and production migration approval remain separate delivery gates. No marketplace or privacy migration has been applied to production in this worktree.

## Admin assistance

The dashboard includes onboarding-link creation, direct email sending and copy/email/WhatsApp sharing, plus timed support access to one supplier account or portal. Admin identity remains intact; supplier RPCs are delegated only through an explicit, scoped SQL allowlist. Access is rechecked live and actions are audited. Supplier terms, team access and phone verification remain supplier-controlled. The additive supplier_admin_support migration must be applied after the earlier marketplace migrations.
