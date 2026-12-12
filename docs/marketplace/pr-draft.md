# Supplier marketplace implementation (integrated review candidate)

Supplier operations now use shared departures, invite-only accounts, private onboarding/document uploads, reviewed seven-language trip revisions and per-provider booking acceptance. Provider and finance costs stay tied to the booking snapshot; confirmation waits for all required providers. Declines/timeouts remain awaiting operations with durable alerts and automatic release at departure.

The supplier portal uses authenticated, strict masked RPC payloads, EN/AR guided setup, owner/staff/guide permissions, shared seat counts and closures. Legacy capability-only supplier links and sends are retired by the full implementation. Public signup and the marketplace remain OFF until an approved pilot.

Review and release sequence: keep the standalone privacy hotfix PR 30 first, then deliver the remaining work in the originally agreed order. This integration branch is the complete local candidate for those deliveries. The concrete SQL order, preflight impact, worker/provider setup, rollback, proposed privacy/retention text, validation and remaining pilot gates are in docs/marketplace/release-checklist.md. Apply reviewed migrations before deploying dependent application changes. No production migration has been applied for this candidate.

Local validation: 151 files / 1,281 unit and database tests pass; production build and TypeScript pass; ESLint reports zero errors (four existing warnings). Actual Next routes/UI pass both EN and AR browser workflows with synthetic Auth/Storage/email transports and real migration SQL. Mobile checks cover 320/375/390px and 44px visible controls.

Screenshots: output/playwright/marketplace-en-375.png, marketplace-ar-375.png, marketplace-onboarding-en-375.png and marketplace-onboarding-ar-375.png. All fixtures and screenshots are synthetic. Real provider receipts, live Auth/Storage, cross-session PostgreSQL contention and iPhone behavior remain pilot checks.
