# Legacy supplier sharing inventory

Baseline: `e1b135500aedc75987e96a956cb8f70fa7236497` (PR 0). Line numbers below refer to that baseline, including paths removed by this hotfix.

| Legacy path | Baseline source | Resolution |
| --- | --- | --- |
| Raw booking loader, WhatsApp text, email HTML/text, payment/admin-note inclusion | `lib/supplier-dispatch.ts:60`, `:98`, `:217`, `:281`, `:311`; `lib/supplier-dispatch-server.ts:33`, `:45`, `:60`, `:71`, `:93` | Only strict `SupplierBookingView` from the SQL projection. No raw notes, contact, price or payment; no office BCC. |
| Admin share-link/message presentation, manual WhatsApp link/copy controls | `lib/supplier-dispatch-admin.ts:54`, `:69`; `components/admin/SupplierDispatch.tsx:150`, `:205` | Masked messages; new links only on explicit create/resend, hashed tokens, 72-hour maximum, cancellation revokes. |
| Request creation/list, resend/update/payment notifications | `app/api/admin/bookings/[id]/supplier-requests/route.ts:19`, `:79`; `app/api/admin/supplier-requests/[id]/route.ts:52`, `:85`, `:95` | Default-off flag, operations-only supplier note, masked projection and internal-only costs. |
| Permanent deterministic HMAC share page and response endpoint | `lib/supplier-request-token.ts:18`; `app/supplier/[token]/page.tsx:69`, `:122`, `:165`; `app/api/supplier-requests/[token]/route.ts:30` | Old tokens/endpoint return 404. Random hashed expiring/revocable tokens exchange into an httpOnly cookie and redirect to a clean URL. |
| Operations manifest copy, WhatsApp text, print | `app/admin/operations/manifest/page.tsx:16`; `lib/pickup-manifest.ts:93`, `:126`; `components/admin/PickupManifest.tsx:18`, `:28`, `:39`, `:42` | Mask before component props; all share/print text uses the same projection; cash/contact/free-text removed. Missing projection blocks output. |
| Forwardable guest ticket / guide view | `app/ticket/[token]/page.tsx:69`, `:104`, `:119`; `lib/ticket-token.ts:27`; `lib/guide-checkin.ts:13`, `:45` | Anonymous masked name; hotel/payment omitted; guide phone omitted. Staff authorization and QR check-in retained. Guest ticket tokens are a separate customer/check-in capability, not supplier share tokens. |
| Guest ticket generation/invoices | `app/api/bookings/route.ts:258`, `:268`, `:281`, `:299`; `lib/finance/invoice-service.ts:220`, `:340` | Continue generating customer tickets; the destination page now masks anonymous output. |
| Guest-only PDF attachments and download controls | `lib/finance/invoice-service.ts:288`, `:546`; `app/api/admin/bookings/[id]/status-pdf/route.ts:19`; `components/admin/AdminDashboard.tsx:1641`, `:1819` | Authorized guest documents retained and labelled guest-only / do not forward to suppliers. Supplier dispatch never attaches these PDFs. |
| Forwardable waiver signer list | `app/waiver/[token]/page.tsx:82`; `app/api/admin/bookings/[id]/waivers/route.ts:34`; `components/admin/BookingGuestNeeds.tsx:75`, `:119` | Show signed participant count, never names. |
| Generic queued customer messages to arbitrary recipient | `app/api/admin/control-center/route.ts:130`; `lib/admin-automation.ts:165` | Sending fails closed unless destination matches the booking's customer email/phone. |
| Supplier statement CSV/PDF with free-text ledger notes | `app/api/admin/finance/suppliers/[id]/statement/route.ts:28`; `lib/finance/supplier-ledger.ts:182`; `lib/finance/statement-pdf.ts:43` | External exports paused server-side (410); internal ledger retained. Statements are outside marketplace scope. |
| Supplier commission PDF/email preview/send containing selling prices and notes | `app/api/admin/finance/suppliers/[id]/invoices/route.ts:40`; `app/api/admin/finance/suppliers/[id]/invoices/[invoiceId]/route.ts:25`, `:53`, `:95`; `lib/finance/commission-invoice-pdf.ts:53`, `:69`; `lib/finance/commission-invoice-email.ts:13`, `:37` | Preview/PDF/send paused server-side (410); internal invoice editing retained. No exception to the supplier price prohibition. |
| Analytics token URLs | `components/analytics/AnalyticsProvider.tsx:37`, `:49`, `:67` | No analytics/pixels/attribution on supplier, ticket or waiver pages. |

No dedicated supplier server action was found. Direct guest contact controls (`BookingDetailPanel.tsx:44`, `AdminDashboard.tsx:2774`, `:2783`, quote/email/waiver customer endpoints) remain staff-authorized customer workflows. General finance reports/exports/P&L are staff-only, not supplier sharing channels.

## Migration and release

1. PR 0 migration `20261212115655_admin_profile_authorization.sql` must already be applied (production recorded it as `20261212121350`).
2. After explicit approval, apply `20261212121609_supplier_booking_privacy.sql` **immediately before** deploying PR 1. Do not apply any later marketplace migration.
3. Verify `marketplace_enabled` remains boolean false. This hotfix forces OFF even if a previous value was true. No production migration or flag change is part of the PR preview.
4. Verify old supplier URLs and APIs return 404; verify owner archive access, token expiry/revocation, and anonymous guest ticket masking.

The migration archives complete old request rows and their raw details in an owner-readable table, rewrites the active details to the safe shape, cancels all old requests and clears old note/payment columns. Recovery is an explicit owner database operation from that archive; never copy raw data back into a supplier-visible field. Deleting the request cascades archive deletion for erasure. Already-delivered emails/WhatsApp messages and old BCC copies cannot be recalled.

With the switch OFF, supplier sharing and replies stop. Operations must handle outstanding requests manually. Multi-trip requests are blocked by slug and multiple snapshot legs until PR 7 implements leg scoping; missing canonical pickup data is omitted. Transfer flight, luggage and vehicle details must be arranged by operations separately; they are not copied into the supplier note automatically.

Rollback: keep the switch OFF and retain the privacy migration. Do not restore old application code or raw request columns; old deterministic tokens must remain invalid.

## Validation

Synthetic-only database and route tests exercise masking, old-token 404s, flag defaults, archive restrictions, snapshot replies, token expiry/revocation and strict payload parsing. EN/AR 375px screenshots under `output/playwright/supplier-privacy-*-375.png` are generated from the actual server component with synthetic mocked boundary data; they are not production booking screenshots. Checked 320/375/390px: no horizontal overflow and buttons at least 44px high. Preview keeps the marketplace OFF; live happy-path provider delivery is intentionally not exercised.

Supplier reply forms keep `Referrer-Policy: no-referrer`. Native Chrome forms may use `Origin: null`; those require `Sec-Fetch-Site: same-origin` plus a separate 256-bit HttpOnly double-submit CSRF cookie. All replies require constant-time CSRF equality. SameSite=Lax permits the initial redirect after a webmail link click. Office reply notifications include reference/action/supplier reply only. Mixed manifests omit unsupported multi-trip stops with a staff warning, while database errors block all sharing.
